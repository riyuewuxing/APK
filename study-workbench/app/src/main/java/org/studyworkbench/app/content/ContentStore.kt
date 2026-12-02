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
    SQLiteOpenHelper(context.applicationContext, name, null, 3) {
    companion object { private const val CHUNK_SIZE = 128 * 1024 }

    override fun onConfigure(db: SQLiteDatabase) {
        db.setForeignKeyConstraintsEnabled(true)
    }

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE release_index (release_number INTEGER PRIMARY KEY, collection_id TEXT NOT NULL, digest TEXT NOT NULL, byte_count INTEGER NOT NULL CHECK(byte_count > 0))")
        db.execSQL("CREATE TABLE release_chunk (release_number INTEGER NOT NULL REFERENCES release_index(release_number), chunk_index INTEGER NOT NULL CHECK(chunk_index >= 0), bytes BLOB NOT NULL, PRIMARY KEY(release_number, chunk_index))")
        db.execSQL("CREATE TABLE active_release (singleton INTEGER PRIMARY KEY CHECK(singleton = 1), release_number INTEGER NOT NULL REFERENCES release_index(release_number))")
        createAttempts(db)
        createReviews(db)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (newVersion != 3 || oldVersion !in 1..2) throw StoreRejected(StoreIssue.DAMAGED_STORE)
        if (oldVersion == 1) createAttempts(db)
        createReviews(db)
    }

    private fun createAttempts(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE practice_attempt (release_number INTEGER NOT NULL REFERENCES release_index(release_number), exercise_id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0), initial_answer TEXT NOT NULL, submitted_at INTEGER NOT NULL, hints_seen INTEGER NOT NULL DEFAULT 0 CHECK(hints_seen >= 0), solution_seen INTEGER NOT NULL DEFAULT 0 CHECK(solution_seen IN (0,1)), PRIMARY KEY(release_number, exercise_id))")
    }

    private fun createReviews(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE practice_review (release_number INTEGER NOT NULL, exercise_id TEXT NOT NULL, outcome TEXT NOT NULL CHECK(outcome IN ('COMPLETE','PARTIAL','UNRESOLVED')), revised_answer TEXT NOT NULL, reflection TEXT NOT NULL, saved_at INTEGER NOT NULL, PRIMARY KEY(release_number,exercise_id), FOREIGN KEY(release_number,exercise_id) REFERENCES practice_attempt(release_number,exercise_id))")
    }

    fun saveReview(key: PracticeKey, outcome: ReviewOutcome, revised: String, reflection: String): PracticeAttempt {
        if (revised.length > PracticeAttempt.MAX_ANSWER_CHARS || reflection.length > PracticeReview.MAX_REFLECTION_CHARS ||
            reflection.isBlank() || revised.indexOf(0.toChar()) >= 0 || reflection.indexOf(0.toChar()) >= 0)
            throw PracticeRejected(PracticeIssue.INVALID_REVIEW)
        val db = writableDatabase
        db.beginTransaction()
        try {
            val exercise = requireExercise(db, key)
            val attempt = readAttempt(db, key, exercise) ?: throw PracticeRejected(PracticeIssue.INITIAL_REQUIRED)
            if (!attempt.solutionSeen) throw PracticeRejected(PracticeIssue.SOLUTION_REQUIRED)
            val old = attempt.review
            if (old != null) {
                if (old.outcome != outcome || old.revisedAnswer != revised || old.reflection != reflection)
                    throw PracticeRejected(PracticeIssue.REVIEW_ALREADY_SAVED)
                db.setTransactionSuccessful()
                return attempt
            }
            db.insertOrThrow("practice_review", null, ContentValues().apply {
                put("release_number", key.releaseNumber)
                put("exercise_id", key.exerciseId)
                put("outcome", outcome.name)
                put("revised_answer", revised)
                put("reflection", reflection)
                put("saved_at", System.currentTimeMillis())
            })
            val result = readAttempt(db, key, exercise) ?: throw StoreRejected(StoreIssue.DAMAGED_STORE)
            if (result.review == null) throw StoreRejected(StoreIssue.DAMAGED_STORE)
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    private fun readReview(db: SQLiteDatabase, key: PracticeKey): PracticeReview? =
        db.rawQuery("SELECT outcome,revised_answer,reflection,saved_at FROM practice_review WHERE release_number=? AND exercise_id=?",
            arrayOf(key.releaseNumber.toString(), key.exerciseId)).use { c ->
            if (!c.moveToFirst()) null else {
                val outcome = try { ReviewOutcome.valueOf(c.getString(0)) }
                    catch (_: IllegalArgumentException) { throw StoreRejected(StoreIssue.DAMAGED_STORE) }
                val revised = c.getString(1)
                val reflection = c.getString(2)
                if (revised.length > PracticeAttempt.MAX_ANSWER_CHARS || reflection.isBlank() ||
                    reflection.length > PracticeReview.MAX_REFLECTION_CHARS)
                    throw StoreRejected(StoreIssue.DAMAGED_STORE)
                PracticeReview(outcome, revised, reflection, c.getLong(3))
            }
        }

    fun attempt(key: PracticeKey): PracticeAttempt? {
        val db = readableDatabase
        db.beginTransaction()
        try {
            val exercise = requireExercise(db, key)
            val result = readAttempt(db, key, exercise)
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    fun submit(key: PracticeKey, answer: String): PracticeAttempt {
        if (answer.isBlank() || answer.length > PracticeAttempt.MAX_ANSWER_CHARS || answer.indexOf(0.toChar()) >= 0)
            throw PracticeRejected(PracticeIssue.INVALID_ANSWER)
        val db = writableDatabase
        db.beginTransaction()
        try {
            val exercise = requireExercise(db, key)
            val existing = readAttempt(db, key, exercise)
            if (existing != null) {
                // Identical retries after recreation are safe; an initial answer cannot be rewritten.
                if (existing.initialAnswer != answer) throw PracticeRejected(PracticeIssue.ALREADY_SUBMITTED)
                db.setTransactionSuccessful()
                return existing
            }
            if (activeNumber(db) != key.releaseNumber) throw PracticeRejected(PracticeIssue.ARCHIVED)
            db.insertOrThrow("practice_attempt", null, ContentValues().apply {
                put("release_number", key.releaseNumber)
                put("exercise_id", key.exerciseId)
                put("revision", key.revision)
                put("initial_answer", answer)
                put("submitted_at", System.currentTimeMillis())
            })
            val result = readAttempt(db, key, exercise) ?: throw StoreRejected(StoreIssue.DAMAGED_STORE)
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    fun revealHint(key: PracticeKey): PracticeAttempt = updateExposure(key, false)
    fun revealSolution(key: PracticeKey): PracticeAttempt = updateExposure(key, true)

    private fun updateExposure(key: PracticeKey, solution: Boolean): PracticeAttempt {
        val db = writableDatabase
        db.beginTransaction()
        try {
            val exercise = requireExercise(db, key)
            val old = readAttempt(db, key, exercise) ?: throw PracticeRejected(PracticeIssue.INITIAL_REQUIRED)
            if (!solution && old.solutionSeen) {
                db.setTransactionSuccessful()
                return old
            }
            val next = if (solution) old.copy(solutionSeen = true)
                else old.copy(hintsSeen = minOf(old.hintsSeen + 1, exercise.hints.size))
            val count = db.update("practice_attempt", ContentValues().apply {
                put("hints_seen", next.hintsSeen)
                put("solution_seen", if (next.solutionSeen) 1 else 0)
            }, "release_number=? AND exercise_id=? AND revision=?",
                arrayOf(key.releaseNumber.toString(), key.exerciseId, key.revision.toString()))
            if (count != 1) throw StoreRejected(StoreIssue.DAMAGED_STORE)
            db.setTransactionSuccessful()
            return next
        } finally { db.endTransaction() }
    }

    fun practiceHistory(): List<PracticeAttempt> {
        val db = readableDatabase
        db.beginTransaction()
        try {
            val keys = db.rawQuery("SELECT release_number, exercise_id, revision FROM practice_attempt ORDER BY submitted_at DESC, release_number DESC, exercise_id", null).use { c ->
                buildList { while (c.moveToNext()) add(Triple(c.getInt(0), c.getString(1), c.getInt(2))) }
            }
            // Decode each release once, not once per attempt.
            val releases = indexes(db).associateBy { it.number }
            val cache = mutableMapOf<Int, ContentPackage>()
            val result = keys.map { (number, id, revision) ->
                val pkg = cache.getOrPut(number) {
                    read(db, releases[number] ?: throw StoreRejected(StoreIssue.DAMAGED_STORE))
                }
                val key = PracticeKey(pkg.collectionId, number, id, revision)
                val exercise = pkg.exercises.singleOrNull { it.id == id && it.revision == revision && it.partition == "practice" }
                    ?: throw StoreRejected(StoreIssue.DAMAGED_STORE)
                readAttempt(db, key, exercise) ?: throw StoreRejected(StoreIssue.DAMAGED_STORE)
            }
            db.setTransactionSuccessful()
            return result
        } finally { db.endTransaction() }
    }

    private fun requireExercise(db: SQLiteDatabase, key: PracticeKey): Exercise {
        val index = indexes(db).singleOrNull { it.number == key.releaseNumber && it.collectionId == key.collectionId }
            ?: throw PracticeRejected(PracticeIssue.INVALID_REFERENCE)
        val exercise = read(db, index).exercises.singleOrNull { it.id == key.exerciseId && it.revision == key.revision }
            ?: throw PracticeRejected(PracticeIssue.INVALID_REFERENCE)
        if (exercise.partition != "practice") throw PracticeRejected(PracticeIssue.ASSESSMENT_LOCKED)
        return exercise
    }

    private fun readAttempt(db: SQLiteDatabase, key: PracticeKey, exercise: Exercise): PracticeAttempt? =
        db.rawQuery("SELECT revision,initial_answer,submitted_at,hints_seen,solution_seen FROM practice_attempt WHERE release_number=? AND exercise_id=?",
            arrayOf(key.releaseNumber.toString(), key.exerciseId)).use { c ->
            if (!c.moveToFirst()) null
            else {
                val answer = c.getString(1)
                val hints = c.getInt(3)
                val solution = c.getInt(4)
                if (c.getInt(0) != key.revision || answer.isBlank() || answer.length > PracticeAttempt.MAX_ANSWER_CHARS ||
                    hints !in 0..exercise.hints.size || solution !in 0..1)
                    throw StoreRejected(StoreIssue.DAMAGED_STORE)
                val review = readReview(db, key)
                if (review != null && solution != 1) throw StoreRejected(StoreIssue.DAMAGED_STORE)
                PracticeAttempt(key, exercise.title, answer, c.getLong(2), hints, solution == 1, review)
            }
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
