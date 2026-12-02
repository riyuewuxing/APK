package fixture.androidprobe

import android.content.Context
import androidx.room.*
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@Entity(tableName = "fixture_envelope")
data class FixtureEnvelope(@PrimaryKey(autoGenerate = true) val id: Long = 0, val label: String)

@Entity(tableName = "fixture_part",
    foreignKeys = [ForeignKey(entity = FixtureEnvelope::class, parentColumns = ["id"],
        childColumns = ["envelopeId"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("envelopeId")])
data class FixturePart(@PrimaryKey(autoGenerate = true) val id: Long = 0, val envelopeId: Long, val value: String)

@Entity(tableName = "fixture_receipt")
data class FixtureReceipt(@PrimaryKey val envelopeId: Long)

@Entity(tableName = "fixture_flag")
data class FixtureFlag(@PrimaryKey val key: String, val done: Boolean)

@Entity(tableName = "fixture_counter")
data class FixtureCounter(@PrimaryKey val key: String, val count: Int)

@Dao
interface FixtureEnvelopeDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertEnvelope(value: FixtureEnvelope): Long
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertParts(parts: List<FixturePart>)
    @Query("SELECT * FROM fixture_envelope ORDER BY id")
    suspend fun envelopes(): List<FixtureEnvelope>
    @Query("SELECT * FROM fixture_part ORDER BY id")
    suspend fun parts(): List<FixturePart>
}

@Dao
interface FixtureReceiptDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertReceipt(receipt: FixtureReceipt)
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertFlag(flag: FixtureFlag)
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insertCounter(counter: FixtureCounter)
    @Query("UPDATE fixture_flag SET done = 1 WHERE `key` = :key")
    suspend fun mark(key: String): Int
    @Query("SELECT * FROM fixture_flag WHERE `key` = :key")
    suspend fun flag(key: String): FixtureFlag?
    @Query("SELECT * FROM fixture_receipt")
    suspend fun receipts(): List<FixtureReceipt>
    @Query("SELECT * FROM fixture_counter")
    suspend fun counters(): List<FixtureCounter>
    @Transaction
    suspend fun receiptAndFlag(envelopeId: Long, key: String) {
        insertReceipt(FixtureReceipt(envelopeId))
        check(mark(key) == 1)
    }
}

@Database(entities = [FixtureEnvelope::class, FixturePart::class, FixtureReceipt::class,
    FixtureFlag::class, FixtureCounter::class], version = 1, exportSchema = false)
abstract class FixtureOuterDatabase : RoomDatabase() {
    abstract fun envelopeDao(): FixtureEnvelopeDao
    abstract fun receiptDao(): FixtureReceiptDao
}

@RunWith(AndroidJUnit4::class)
class SyntheticOuterTransactionContractTest {
    private val context: Context = ApplicationProvider.getApplicationContext()

    private fun open(name: String): FixtureOuterDatabase {
        System.loadLibrary("sqlcipher")
        return Room.databaseBuilder(context, FixtureOuterDatabase::class.java, name)
            .openHelperFactory(SupportOpenHelperFactory(ByteArray(32) { (it + 17).toByte() }))
            .setJournalMode(RoomDatabase.JournalMode.WRITE_AHEAD_LOGGING).build()
    }

    private suspend fun persist(db: FixtureOuterDatabase, label: String, flag: String, counter: String): Long =
        withContext(NonCancellable) {
            db.withTransaction {
                val id = db.envelopeDao().insertEnvelope(FixtureEnvelope(label = label))
                db.envelopeDao().insertParts(listOf(
                    FixturePart(envelopeId = id, value = "one"),
                    FixturePart(envelopeId = id, value = "two")
                ))
                db.receiptDao().receiptAndFlag(id, flag)
                db.receiptDao().insertCounter(FixtureCounter(counter, 1))
                id
            }
        }

    @Test
    fun failedOuterWriteRollsBackNestedDaoAndRetryCommits() {
        val name = "fixture-outer-rollback.db"
        context.deleteDatabase(name)
        val db = open(name)
        try {
            runBlocking {
                val r = db.receiptDao()
                r.insertFlag(FixtureFlag("first", false))
                r.insertCounter(FixtureCounter("reserved", 7))
                assertTrue(runCatching { persist(db, "rejected", "first", "reserved") }.isFailure)
                assertTrue(db.envelopeDao().envelopes().isEmpty())
                assertTrue(db.envelopeDao().parts().isEmpty())
                assertTrue(r.receipts().isEmpty())
                assertEquals(false, r.flag("first")!!.done)
                assertEquals(listOf(FixtureCounter("reserved", 7)), r.counters())
                val id = persist(db, "retry", "first", "new")
                assertEquals(id, db.envelopeDao().envelopes().single().id)
                assertEquals(listOf(id, id), db.envelopeDao().parts().map { it.envelopeId })
                assertEquals(listOf(FixtureReceipt(id)), r.receipts())
                assertEquals(true, r.flag("first")!!.done)
                assertEquals(2, r.counters().size)
            }
        } finally { db.close(); context.deleteDatabase(name) }
    }

    @Test
    fun secondFailedTransactionCannotErasePreviouslyCommittedEnvelope() {
        val name = "fixture-outer-preserve.db"
        context.deleteDatabase(name)
        val db = open(name)
        try {
            runBlocking {
                val r = db.receiptDao()
                r.insertFlag(FixtureFlag("first", false))
                r.insertFlag(FixtureFlag("second", false))
                val id = persist(db, "keep", "first", "counter")
                assertTrue(runCatching { persist(db, "drop", "second", "counter") }.isFailure)
                assertEquals(listOf("keep"), db.envelopeDao().envelopes().map { it.label })
                assertEquals(listOf(id, id), db.envelopeDao().parts().map { it.envelopeId })
                assertEquals(listOf(FixtureReceipt(id)), r.receipts())
                assertTrue(r.flag("first")!!.done)
                assertFalse(r.flag("second")!!.done)
            }
        } finally { db.close(); context.deleteDatabase(name) }
    }
}
