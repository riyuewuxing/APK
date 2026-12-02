package fixture.androidprobe

import android.content.Context
import androidx.room.*
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

// New, synthetic-only example, no production schema or user records.
@Entity(tableName = "FixtureParent", indices = [Index(value = ["externalKey"], unique = true)])
data class FixtureParent(@PrimaryKey(autoGenerate = true) val localId: Long = 0L, val externalKey: String, val label: String)

@Entity(tableName = "FixtureChild",
    foreignKeys = [ForeignKey(entity = FixtureParent::class, parentColumns = ["localId"],
        childColumns = ["parentId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index(value = ["parentId", "position"], unique = true)])
data class FixtureChild(@PrimaryKey(autoGenerate = true) val localId: Long = 0L,
    val parentId: Long, val position: Int, val observed: Long?)

data class PortableFixture(val externalKey: String, val label: String, val values: List<Long?>)

@Dao
interface FixtureReplayDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertParent(parent: FixtureParent): Long
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertChildren(children: List<FixtureChild>)
    @Query("SELECT * FROM FixtureParent WHERE externalKey = :key LIMIT 1")
    suspend fun parent(key: String): FixtureParent?
    @Query("SELECT * FROM FixtureChild WHERE parentId = :id ORDER BY position")
    suspend fun children(id: Long): List<FixtureChild>
    @Query("SELECT COUNT(*) FROM FixtureParent")
    suspend fun parentCount(): Int
    @Query("SELECT COUNT(*) FROM FixtureChild")
    suspend fun childCount(): Int

    @Transaction
    suspend fun replay(batch: List<PortableFixture>) {
        require(batch.map { it.externalKey }.distinct().size == batch.size)
        for (entry in batch) {
            val existing = parent(entry.externalKey)
            if (existing == null) {
                val local = insertParent(FixtureParent(externalKey = entry.externalKey, label = entry.label))
                insertChildren(entry.values.mapIndexed { index, value ->
                    FixtureChild(parentId = local, position = index, observed = value)
                })
            } else {
                require(existing.label == entry.label)
                require(children(existing.localId).map { it.observed } == entry.values)
            }
        }
    }
}

@Database(entities = [FixtureParent::class, FixtureChild::class], version = 1, exportSchema = false)
abstract class FixtureReplayDatabase : RoomDatabase() {
    abstract fun replayDao(): FixtureReplayDao
}

@RunWith(AndroidJUnit4::class)
class EncryptedReplayContractTest {
    private val context: Context = ApplicationProvider.getApplicationContext()
    private fun open(name: String) = Room.databaseBuilder(context, FixtureReplayDatabase::class.java, name)
        .openHelperFactory(SupportOpenHelperFactory(ByteArray(32) { (it + 3).toByte() }))
        .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING)
        .build()

    @Test
    fun replayRemapsLocalIdentityAndIsIdempotentAfterReopen() {
        System.loadLibrary("sqlcipher")
        val name = "synthetic-replay-remap.db"
        context.deleteDatabase(name)
        val source = PortableFixture("external-A", "synthetic-A", listOf(Long.MIN_VALUE, null, Long.MAX_VALUE))
        try {
            val database = open(name)
            var restoredLocalId = 0L
            try {
                runBlocking {
                    val dao = database.replayDao()
                    val unrelated = dao.insertParent(FixtureParent(localId = 1L, externalKey = "other", label = "keep"))
                    dao.insertChildren(listOf(FixtureChild(parentId = unrelated, position = 0, observed = 8L)))
                    dao.replay(listOf(source))
                    restoredLocalId = requireNotNull(dao.parent(source.externalKey)).localId
                    assertTrue(restoredLocalId != unrelated)
                    assertEquals(source.values, dao.children(restoredLocalId).map { it.observed })
                    assertEquals(listOf(8L), dao.children(unrelated).map { it.observed })
                    dao.replay(listOf(source))
                    assertEquals(2, dao.parentCount())
                    assertEquals(4, dao.childCount())
                }
            } finally { database.close() }
            val reopened = open(name)
            try {
                runBlocking {
                    val dao = reopened.replayDao()
                    dao.replay(listOf(source))
                    assertEquals(restoredLocalId, requireNotNull(dao.parent(source.externalKey)).localId)
                    assertEquals(source.values, dao.children(restoredLocalId).map { it.observed })
                    assertEquals(2, dao.parentCount())
                    assertEquals(4, dao.childCount())
                }
            } finally { reopened.close() }
        } finally { context.deleteDatabase(name) }
    }

    @Test
    fun conflictingReplayRollsBackEarlierNewParentAndChildren() {
        System.loadLibrary("sqlcipher")
        val name = "synthetic-replay-conflict.db"
        context.deleteDatabase(name)
        val database = open(name)
        try {
            runBlocking {
                val dao = database.replayDao()
                val original = PortableFixture("fixed", "unchanged", listOf(1L, null))
                val prefix = PortableFixture("new-prefix", "new", listOf(3L, 4L))
                dao.replay(listOf(original))
                assertTrue(runCatching {
                    dao.replay(listOf(prefix, original.copy(values = listOf(2L, null))))
                }.isFailure)
                assertNull(dao.parent(prefix.externalKey))
                assertEquals(1, dao.parentCount())
                assertEquals(2, dao.childCount())
                assertEquals(original.values, dao.children(requireNotNull(dao.parent("fixed")).localId).map { it.observed })
                dao.replay(listOf(prefix, original))
                assertEquals(2, dao.parentCount())
                assertEquals(4, dao.childCount())
            }
        } finally {
            database.close()
            context.deleteDatabase(name)
        }
    }
}
