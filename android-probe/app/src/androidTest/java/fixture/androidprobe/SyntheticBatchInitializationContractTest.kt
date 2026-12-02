package fixture.androidprobe

import android.content.Context
import androidx.room.*
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.*
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@Entity(tableName = "FixtureBatchRow")
data class FixtureBatchRow(@PrimaryKey val key: String, val groupKey: String, val payload: String, val completedAt: Long = 0L)
@Dao
interface FixtureBatchDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(rows: List<FixtureBatchRow>)
    @Query("SELECT * FROM FixtureBatchRow WHERE groupKey = :groupKey ORDER BY `key`")
    suspend fun rows(groupKey: String): List<FixtureBatchRow>
    @Query("UPDATE FixtureBatchRow SET completedAt = :at WHERE `key` = :key AND completedAt = 0")
    suspend fun complete(key: String, at: Long): Int
    @Transaction
    suspend fun initializeIfAbsent(groupKey: String, proposed: List<FixtureBatchRow>): List<FixtureBatchRow> {
        val existing = rows(groupKey)
        if (existing.isNotEmpty()) return existing
        require(proposed.all { it.groupKey == groupKey && it.completedAt == 0L })
        insert(proposed)
        return rows(groupKey)
    }
}
@Database(entities = [FixtureBatchRow::class], version = 1, exportSchema = false)
abstract class FixtureBatchDatabase : RoomDatabase() {
    abstract fun batchDao(): FixtureBatchDao
}
@RunWith(AndroidJUnit4::class)
class SyntheticBatchInitializationContractTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private fun open(name: String) = Room.databaseBuilder(context, FixtureBatchDatabase::class.java, name)
        .openHelperFactory(SupportOpenHelperFactory(ByteArray(32) { (it + 9).toByte() }))
        .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING).build()

    @Test
    fun concurrentInitializationPreservesFirstBatchAndCompletion() {
        System.loadLibrary("sqlcipher")
        val name = "synthetic-batch-concurrent.db"
        context.deleteDatabase(name)
        val db = open(name)
        try {
            runBlocking {
                val dao = db.batchDao()
                val a = listOf(FixtureBatchRow("a", "g", "one"), FixtureBatchRow("b", "g", "two"))
                val b = listOf(FixtureBatchRow("a", "g", "three"), FixtureBatchRow("b", "g", "four"))
                val winner = coroutineScope {
                    val first = async(Dispatchers.Default) { dao.initializeIfAbsent("g", a) }
                    val second = async(Dispatchers.Default) { dao.initializeIfAbsent("g", b) }
                    first.await().also { assertEquals(it, second.await()) }
                }
                assertTrue(winner == a || winner == b)
                assertEquals(1, dao.complete("a", 123L))
                assertEquals(0, dao.complete("a", 456L))
                assertEquals(winner.first().copy(completedAt = 123L), dao.initializeIfAbsent("g", b).first())
                assertEquals(2, dao.rows("g").size)
            }
        } finally { db.close(); context.deleteDatabase(name) }
    }

    @Test
    fun conflictingBatchRollsBackAllRows() {
        System.loadLibrary("sqlcipher")
        val name = "synthetic-batch-conflict.db"
        context.deleteDatabase(name)
        val db = open(name)
        try {
            runBlocking {
                val dao = db.batchDao()
                val original = FixtureBatchRow("taken", "other", "keep")
                dao.insert(listOf(original))
                assertTrue(runCatching { dao.initializeIfAbsent("g", listOf(
                    FixtureBatchRow("fresh", "g", "new"), FixtureBatchRow("taken", "g", "conflict")
                )) }.isFailure)
                assertTrue(dao.rows("g").isEmpty())
                assertEquals(listOf(original), dao.rows("other"))
                assertEquals(1, dao.initializeIfAbsent("g", listOf(FixtureBatchRow("fresh", "g", "ok"))).size)
            }
        } finally { db.close(); context.deleteDatabase(name) }
    }
}
