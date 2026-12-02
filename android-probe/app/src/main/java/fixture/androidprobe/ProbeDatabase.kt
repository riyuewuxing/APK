package fixture.androidprobe

import android.content.Context
import androidx.room.*
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory

// Entirely synthetic schema. Does not model any application records.
@Entity
data class ProbeRow(@PrimaryKey val id: Long, val value: Int)

@Dao
interface ProbeDao {
    @Insert(onConflict = OnConflictStrategy.ABORT)
    suspend fun insert(row: ProbeRow)
    @Query("SELECT COUNT(*) FROM ProbeRow")
    suspend fun count(): Int
    @Transaction
    suspend fun insertPair(first: ProbeRow, second: ProbeRow) {
        insert(first)
        insert(second)
    }
}

@Database(entities = [ProbeRow::class], version = 1, exportSchema = false)
abstract class ProbeDatabase : RoomDatabase() {
    abstract fun probeDao(): ProbeDao
    companion object {
        fun openFixture(context: Context, disposableKey: ByteArray): ProbeDatabase {
            System.loadLibrary("sqlcipher")
            return Room.databaseBuilder(context, ProbeDatabase::class.java, "synthetic-probe.db")
                .openHelperFactory(SupportOpenHelperFactory(disposableKey))
                .build()
        }
    }
}
