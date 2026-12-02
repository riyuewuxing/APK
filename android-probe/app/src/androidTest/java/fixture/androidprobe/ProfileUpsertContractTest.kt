package fixture.androidprobe

import android.content.Context
import androidx.room.*
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Test

@Entity(tableName = "fixture_parent")
data class ProfileParent(val label: String, @PrimaryKey val id: Int = 0)

@Entity(
    tableName = "fixture_progress",
    foreignKeys = [ForeignKey(entity = ProfileParent::class, parentColumns = ["id"], childColumns = ["owner"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("owner")]
)
data class ProfileProgress(@PrimaryKey val id: Int, val owner: Int, val xp: Double)

@Entity(
    tableName = "fixture_analytics",
    foreignKeys = [ForeignKey(entity = ProfileParent::class, parentColumns = ["id"], childColumns = ["owner"], onDelete = ForeignKey.CASCADE)],
    indices = [Index("owner")]
)
data class ProfileAnalytics(@PrimaryKey val id: Int, val owner: Int, val value: Double)

@Dao
interface ProfileUpsertFixtureDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun replaceParent(parent: ProfileParent)
    @Upsert
    suspend fun upsertParent(parent: ProfileParent)
    @Insert
    suspend fun insertProgress(child: ProfileProgress)
    @Insert
    suspend fun insertAnalytics(child: ProfileAnalytics)
    @Query("SELECT * FROM fixture_parent WHERE id = 0")
    suspend fun parent(): ProfileParent?
    @Query("SELECT * FROM fixture_progress ORDER BY id")
    suspend fun progress(): List<ProfileProgress>
    @Query("SELECT * FROM fixture_analytics ORDER BY id")
    suspend fun analytics(): List<ProfileAnalytics>
    @Query("DELETE FROM fixture_parent WHERE id = 0")
    suspend fun deleteParent()
}

@Database(entities = [ProfileParent::class, ProfileProgress::class, ProfileAnalytics::class], version = 1, exportSchema = false)
abstract class ProfileUpsertFixtureDatabase : RoomDatabase() {
    abstract fun dao(): ProfileUpsertFixtureDao
}

class ProfileUpsertContractTest {
    private fun open() = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(),
        ProfileUpsertFixtureDatabase::class.java
    ).build()

    private suspend fun seed(dao: ProfileUpsertFixtureDao) {
        dao.upsertParent(ProfileParent("initial"))
        dao.insertProgress(ProfileProgress(1, 0, 123.5))
        dao.insertAnalytics(ProfileAnalytics(1, 0, 61.0))
    }

    @Test fun legacyReplaceReallyDeletesBothDependentRows() = runBlocking {
        val db = open()
        try {
            val dao = db.dao()
            seed(dao)
            assertEquals(1, dao.progress().size)
            assertEquals(1, dao.analytics().size)
            dao.replaceParent(ProfileParent("edited"))
            assertEquals(ProfileParent("edited"), dao.parent())
            assertEquals(emptyList<ProfileProgress>(), dao.progress())
            assertEquals(emptyList<ProfileAnalytics>(), dao.analytics())
        } finally { db.close() }
    }

    @Test fun upsertPreservesBothDependentsAndExplicitDeleteStillCascades() = runBlocking {
        val db = open()
        try {
            val dao = db.dao()
            seed(dao)
            val progress = dao.progress()
            val analytics = dao.analytics()
            dao.upsertParent(ProfileParent("edited"))
            dao.upsertParent(ProfileParent("imported"))
            assertEquals(ProfileParent("imported"), dao.parent())
            assertEquals(progress, dao.progress())
            assertEquals(analytics, dao.analytics())
            dao.deleteParent()
            assertEquals(null, dao.parent())
            assertEquals(emptyList<ProfileProgress>(), dao.progress())
            assertEquals(emptyList<ProfileAnalytics>(), dao.analytics())
        } finally { db.close() }
    }
}
