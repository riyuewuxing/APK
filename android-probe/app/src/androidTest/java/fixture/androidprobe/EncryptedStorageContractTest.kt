package fixture.androidprobe

import android.content.Context
import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Transaction
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

// Synthetic-only tables; no production schema or real user records.
@Entity(tableName = "ProbeRow")
data class ProbeRowV2(
    @PrimaryKey val id: Long,
    val value: Int,
    @ColumnInfo(defaultValue = "0") val added: Int = 0
)

@Dao
interface ProbeDaoV2 {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(row: ProbeRowV2)
    @Query("SELECT * FROM ProbeRow WHERE id = :id")
    suspend fun byId(id: Long): ProbeRowV2?
    @Query("SELECT COUNT(*) FROM ProbeRow")
    suspend fun count(): Int
    @Transaction
    suspend fun insertPair(first: ProbeRowV2, second: ProbeRowV2) {
        insert(first)
        insert(second)
    }
}

@Database(entities = [ProbeRowV2::class], version = 2, exportSchema = false)
abstract class ProbeDatabaseV2 : RoomDatabase() {
    abstract fun rows(): ProbeDaoV2
}

@RunWith(AndroidJUnit4::class)
class EncryptedStorageContractTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private val migration = object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            db.execSQL("ALTER TABLE ProbeRow ADD COLUMN added INTEGER NOT NULL DEFAULT 0")
        }
    }

    // Disposable fixture material only, never printed, never shared with a real app.
    private fun fixtureKey() = ByteArray(32) { (it + 1).toByte() }

    private fun v1(name: String, key: ByteArray) =
        Room.databaseBuilder(context, ProbeDatabase::class.java, name)
            .openHelperFactory(SupportOpenHelperFactory(key))
            .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING)
            .build()

    private fun v2(name: String, key: ByteArray) =
        Room.databaseBuilder(context, ProbeDatabaseV2::class.java, name)
            .openHelperFactory(SupportOpenHelperFactory(key))
            .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING)
            .addMigrations(migration)
            .build()

    @Test
    fun encryptedMigrationPreservesRowsAndWalTransactionsAreAtomic() {
        System.loadLibrary("sqlcipher")
        val name = "fixture-encrypted-migration.db"
        context.deleteDatabase(name)
        val key = fixtureKey()
        try {
            val old = v1(name, key)
            try {
                runBlocking { old.probeDao().insert(ProbeRow(1, 17)) }
            } finally { old.close() }
            val upgraded = v2(name, key)
            try {
                runBlocking {
                    val dao = upgraded.rows()
                    assertEquals(ProbeRowV2(1, 17, 0), dao.byId(1))
                    upgraded.openHelper.writableDatabase.query("PRAGMA journal_mode").use {
                        assertTrue(it.moveToFirst())
                        assertEquals("wal", it.getString(0).lowercase())
                    }
                    assertEquals(2, upgraded.openHelper.writableDatabase.version)
                    val failed = runCatching {
                        dao.insertPair(ProbeRowV2(2, 21), ProbeRowV2(2, 99))
                    }
                    assertTrue("duplicate primary key must roll back the transaction", failed.isFailure)
                    assertEquals(1, dao.count())
                    assertNull(dao.byId(2))
                    dao.insertPair(ProbeRowV2(2, 21), ProbeRowV2(3, 22))
                    assertEquals(3, dao.count())
                    assertEquals(ProbeRowV2(1, 17, 0), dao.byId(1))
                    assertEquals(ProbeRowV2(3, 22, 0), dao.byId(3))
                }
            } finally { upgraded.close() }
            val reopened = v2(name, key)
            try {
                runBlocking { assertEquals(3, reopened.rows().count()) }
            } finally { reopened.close() }
        } finally {
            key.fill(0)
            context.deleteDatabase(name)
        }
    }

    @Test
    fun wrongFixtureKeyDoesNotDestroyExistingDatabase() {
        System.loadLibrary("sqlcipher")
        val name = "fixture-encrypted-wrong-key.db"
        context.deleteDatabase(name)
        val key = fixtureKey()
        val wrong = ByteArray(32) { 0x5A.toByte() }
        try {
            val old = v1(name, key)
            try {
                runBlocking { old.probeDao().insert(ProbeRow(1, 19)) }
            } finally { old.close() }
            val invalid = v1(name, wrong)
            try {
                assertTrue(runCatching {
                    runBlocking { invalid.probeDao().count() }
                }.isFailure)
            } finally { invalid.close() }
            assertTrue(context.getDatabasePath(name).isFile)
            val recovered = v2(name, key)
            try {
                runBlocking { assertEquals(ProbeRowV2(1, 19, 0), recovered.rows().byId(1)) }
            } finally { recovered.close() }
        } finally {
            key.fill(0)
            wrong.fill(0)
            context.deleteDatabase(name)
        }
    }
}
