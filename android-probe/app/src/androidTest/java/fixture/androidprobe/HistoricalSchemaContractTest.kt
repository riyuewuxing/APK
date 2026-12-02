package fixture.androidprobe

import android.content.Context
import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.neuroboost.testutil.HistoricalRoomSchemaFixture
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@Entity(tableName = "fixture_items", indices = [Index(value = ["label"], unique = true)])
data class HistoricalItem(
    @PrimaryKey val id: Long,
    val label: String,
    @ColumnInfo(defaultValue = "0") val revision: Int = 0
)

@Dao interface HistoricalDao {
    @Query("SELECT * FROM fixture_items ORDER BY id") fun items(): List<HistoricalItem>
}

@Database(entities = [HistoricalItem::class], version = 2, exportSchema = false)
abstract class HistoricalFixtureDb : RoomDatabase() {
    abstract fun itemsDao(): HistoricalDao
}

@RunWith(AndroidJUnit4::class)
class HistoricalSchemaContractTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val tablePlaceholder = "\${TABLE_NAME}"
    private fun schema(): JSONObject = JSONObject().put("database", JSONObject()
        .put("version", 1)
        .put("entities", JSONArray().put(JSONObject()
            .put("tableName", "fixture_items")
            .put("createSql", "CREATE TABLE IF NOT EXISTS `$tablePlaceholder` (`id` INTEGER NOT NULL, `label` TEXT NOT NULL, PRIMARY KEY(`id`))")
            .put("indices", JSONArray().put(JSONObject()
                .put("createSql", "CREATE UNIQUE INDEX IF NOT EXISTS `index_fixture_items_label` ON `$tablePlaceholder` (`label`)")))))
        .put("setupQueries", JSONArray()
            .put("CREATE TABLE IF NOT EXISTS room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
            .put("INSERT OR REPLACE INTO room_master_table (id,identity_hash) VALUES(42, 'synthetic-version-one')")))

    private fun makeLegacy(name: String, key: ByteArray) {
        System.loadLibrary("sqlcipher")
        val helper = SupportOpenHelperFactory(key).create(
            SupportSQLiteOpenHelper.Configuration.builder(context).name(name)
                .callback(object : SupportSQLiteOpenHelper.Callback(1) {
                    override fun onCreate(db: SupportSQLiteDatabase) {
                        HistoricalRoomSchemaFixture.create(db, schema(), 1)
                        db.execSQL("INSERT INTO fixture_items (id,label) VALUES (1,'old')")
                    }
                    override fun onUpgrade(db: SupportSQLiteDatabase, oldVersion: Int, newVersion: Int) =
                        error("fixture should be created at version one")
                }).build()
        )
        try {
            val sqlite = helper.writableDatabase
            assertEquals(1, sqlite.version)
            sqlite.query("SELECT label FROM fixture_items").use {
                assertTrue(it.moveToFirst()); assertEquals("old", it.getString(0))
            }
        } finally { helper.close() }
    }

    @Test fun independentEncryptedExportMigratesAndRetainsRowsAndIndex() {
        val name = "synthetic-export-${UUID.randomUUID()}.db"
        val key = "only-synthetic-fixture".toByteArray()
        try {
            makeLegacy(name, key)
            val db = Room.databaseBuilder(context, HistoricalFixtureDb::class.java, name)
                .openHelperFactory(SupportOpenHelperFactory(key))
                .addMigrations(object : Migration(1,2) {
                    override fun migrate(db: SupportSQLiteDatabase) {
                        db.execSQL("ALTER TABLE fixture_items ADD COLUMN revision INTEGER NOT NULL DEFAULT 0")
                    }
                }).build()
            try {
                assertEquals(listOf(HistoricalItem(1,"old",0)), db.itemsDao().items())
                val sqlite = db.openHelper.writableDatabase
                assertEquals(2, sqlite.version)
                assertTrue(runCatching { sqlite.execSQL("INSERT INTO fixture_items (id,label,revision) VALUES (2,'old',0)") }.isFailure)
                sqlite.query("PRAGMA integrity_check").use {
                    assertTrue(it.moveToFirst()); assertEquals("ok",it.getString(0))
                }
            } finally { db.close() }
        } finally { key.fill(0); context.deleteDatabase(name) }
    }

    @Test fun malformedSnapshotIsRejectedBeforeExecutingStatements() {
        val db = Room.inMemoryDatabaseBuilder(context, HistoricalFixtureDb::class.java).build()
        try {
            val sqlite = db.openHelper.writableDatabase
            val export = schema()
            val payload = export.getJSONObject("database")
            payload.getJSONArray("entities").put(JSONObject().put("tableName","duplicate_placeholder")
                .put("createSql","CREATE TABLE `$tablePlaceholder` (id INTEGER)"))
            payload.getJSONArray("entities").put(JSONObject().put("tableName","duplicate_placeholder")
                .put("createSql","CREATE TABLE `$tablePlaceholder` (id INTEGER)"))
            assertTrue(runCatching { HistoricalRoomSchemaFixture.create(sqlite, export, 1) }.isFailure)
            sqlite.query("SELECT COUNT(*) FROM sqlite_master WHERE name='duplicate_placeholder'").use {
                assertTrue(it.moveToFirst()); assertEquals(0,it.getInt(0))
            }
            assertTrue(runCatching { HistoricalRoomSchemaFixture.create(sqlite, schema(), 2) }.isFailure)
        } finally { db.close() }
    }

    @Test fun unresolvedPlaceholderIsRejectedBeforeWrites() {
        val db = Room.inMemoryDatabaseBuilder(context, HistoricalFixtureDb::class.java).build()
        try {
            val sqlite = db.openHelper.writableDatabase
            val export = schema()
            export.getJSONObject("database").getJSONArray("setupQueries")
                .put("CREATE TABLE `$tablePlaceholder` (id INTEGER)")
            assertTrue(runCatching { HistoricalRoomSchemaFixture.create(sqlite, export, 1) }.isFailure)
            assertTrue(db.itemsDao().items().isEmpty())
        } finally { db.close() }
    }
}
