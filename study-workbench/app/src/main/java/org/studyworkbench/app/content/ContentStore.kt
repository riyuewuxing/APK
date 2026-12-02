package org.studyworkbench.app.content

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.io.ByteArrayOutputStream

/**
 * Transactional local content history. Large envelopes are split into bounded rows to avoid
 * Android CursorWindow limits. No external paths, networking, or automatic backup.
 */
class ContentStore(context: Context, name: String = "offline-content.db") :
    SQLiteOpenHelper(context.applicationContext, name, null, 1) {
    companion object { private const val CHUNK_SIZE = 128 * 1024 }

    override fun onConfigure(db: SQLiteDatabase) {
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE release_index (release_number INTEGER PRIMARY KEY, collection_id TEXT NOT NULL, digest TEXT NOT NULL, byte_count INTEGER NOT NULL CHECK(byte_count > 0))")
        db.execSQL("CREATE TABLE release_chunk (release_number INTEGER NOT NULL REFERENCES release_index(release_number), chunk_index INTEGER NOT NULL CHECK(chunk_index >= 0), bytes BLOB NOT NULL, PRIMARY KEY(release_number, chunk_index))")
        db.execSQL("CREATE TABLE active_release (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), release_number INTEGER NOT NULL REFERENCES release_index(release_number))")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Never discard local content when a schema migration is missing.
        throw StoreRejected(StoreIssue.DAMAGED_STORE)
    }

    fun install(input: ByteArray): InstallStatus {
        val bytes = input.copyOf()
        val incoming = PackageCodec.decode(bytes)
        val db = writableDatabase
        db.beginTransaction()
        try {
            val history = indexes(db)
            val active = activeNumber(db)
            val outcome = ReleasePolicy.decide(incoming, history, active)
            if (outcome != InstallStatus.INSTALLED) {
                // A matching index alone does not establish that the retained bytes are intact.
                read(db, history.single { it.number == incoming.releaseNumber })
                if (active != incoming.releaseNumber && active != null)
                    read(db, history.single { it.number == active })
                db.setTransactionSuccessful()
                return outcome
            }
            for (index in history) {
                ReleasePolicy.validateAgainst(incoming, read(db, index))
            }
            db.insertOrThrow("release_index", null, ContentValues().apply {
                put("release_number", incoming.releaseNumber)
                put("collection_id", incoming.collectionId)
                put("digest", incoming.payloadSha256)
                put("byte_count", bytes.size)
            })
            var offset = 0
            var sequence = 0
            while (offset < bytes.size) {
                val end = minOf(offset + CHUNK_SIZE, bytes.size)
                db.insertOrThrow("release_chunk", null, ContentValues().apply {
                    put("release_number", incoming.releaseNumber)
                    put("chunk_index", sequence)
                    put("bytes", bytes.copyOfRange(offset, end))
                })
                offset = end
                sequence++
            }
            val persisted = read(db, ReleaseIndex(incoming.collectionId, incoming.releaseNumber, incoming.payloadSha256, bytes.size))
            if (persisted != incoming) throw StoreRejected(StoreIssue.DAMAGED_STORE)
            db.insertWithOnConflict("active_release", null, ContentValues().apply {
                put("singleton", 1)
                put("release_number", incoming.releaseNumber)
            }, SQLiteDatabase.CONFLICT_REPLACE).also {
                if (it == -1L) throw StoreRejected(StoreIssue.DAMAGED_STORE)
            }
            db.setTransactionSuccessful()
            return InstallStatus.INSTALLED
        } finally {
            db.endTransaction()
        }
    }

    fun active(): ContentPackage? {
        val db = readableDatabase
        db.beginTransaction()
        try {
            val history = indexes(db)
            val number = activeNumber(db)
            if (history.isEmpty() && number == null) {
                db.setTransactionSuccessful()
                return null
            }
            if (number == null || number != history.maxOfOrNull { it.number } ||
                history.map { it.collectionId }.toSet().size != 1)
                throw StoreRejected(StoreIssue.DAMAGED_STORE)
            val result = read(db, history.single { it.number == number })
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    fun archived(number: Int): ContentPackage? {
        val db = readableDatabase
        db.beginTransaction()
        try {
            val index = indexes(db).firstOrNull { it.number == number }
            val result = index?.let { read(db, it) }
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    private fun indexes(db: SQLiteDatabase): List<ReleaseIndex> =
        db.rawQuery("SELECT collection_id, release_number, digest, byte_count FROM release_index ORDER BY release_number", null).use { c ->
            buildList {
                while (c.moveToNext()) {
                    add(ReleaseIndex(c.getString(0), c.getInt(1), c.getString(2), c.getInt(3)))
                }
            }
        }

    private fun activeNumber(db: SQLiteDatabase): Int? =
        db.rawQuery("SELECT release_number FROM active_release WHERE singleton=1", null).use { c ->
            if (c.moveToFirst()) c.getInt(0) else null
        }

    private fun read(db: SQLiteDatabase, index: ReleaseIndex): ContentPackage {
        if (index.size !in 1..PackageCodec.MAX_FILE_BYTES) throw StoreRejected(StoreIssue.DAMAGED_STORE)
        val buffer = ByteArrayOutputStream(index.size)
        var expected = 0
        db.rawQuery("SELECT chunk_index, bytes FROM release_chunk WHERE release_number=? ORDER BY chunk_index",
            arrayOf(index.number.toString())).use { c ->
            while (c.moveToNext()) {
                val bytes = c.getBlob(1)
                val remaining = index.size - buffer.size()
                if (c.getInt(0) != expected || remaining <= 0 || bytes.size != minOf(CHUNK_SIZE, remaining))
                    throw StoreRejected(StoreIssue.DAMAGED_STORE)
                buffer.write(bytes)
                expected++
            }
        }
        if (buffer.size() != index.size) throw StoreRejected(StoreIssue.DAMAGED_STORE)
        val decoded = try { PackageCodec.decode(buffer.toByteArray()) }
        catch (_: ContentRejected) { throw StoreRejected(StoreIssue.DAMAGED_STORE) }
        if (decoded.collectionId != index.collectionId || decoded.releaseNumber != index.number ||
            decoded.payloadSha256 != index.digest) throw StoreRejected(StoreIssue.DAMAGED_STORE)
        return decoded
    }
}
