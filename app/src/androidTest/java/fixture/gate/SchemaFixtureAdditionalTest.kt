package fixture.gate

import android.content.Context
import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.neuroboost.testutil.HistoricalRoomSchemaFixture
import fixture.androidprobe.ProbeDatabase
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class SchemaFixtureAdditionalTest {
    private fun schema(): JSONObject = JSONObject().put("database", JSONObject()
        .put("version", 1)
        .put("entities", JSONArray().put(JSONObject()
            .put("tableName", "fixture_stage")
            .put("createSql", "CREATE TABLE \${TABLE_NAME} (id INTEGER PRIMARY KEY)")))
        .put("views", JSONArray().put(JSONObject()
            .put("viewName", "fixture_stage_view")
            .put("createSql", "CREATE VIEW \${VIEW_NAME} AS SELECT id FROM fixture_stage")))
        .put("setupQueries", JSONArray()))

    private fun database() = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<Context>(), ProbeDatabase::class.java).build()

    @Test fun independentExportCreatesViewWithResolvedPlaceholder() {
        val db = database()
        try {
            val sqlite = db.openHelper.writableDatabase
            HistoricalRoomSchemaFixture.create(sqlite, schema(), 1)
            sqlite.execSQL("INSERT INTO fixture_stage (id) VALUES (7)")
            sqlite.query("SELECT id FROM fixture_stage_view").use {
                assertTrue(it.moveToFirst())
                assertEquals(7,it.getInt(0))
            }
        } finally { db.close() }
    }

    @Test fun callerTransactionRollsBackDdlAfterInvalidSetup() {
        val db = database()
        try {
            val sqlite = db.openHelper.writableDatabase
            val invalid = schema()
            invalid.getJSONObject("database").getJSONArray("setupQueries").put("INVALID SQL")
            sqlite.beginTransaction()
            try {
                assertTrue(runCatching { HistoricalRoomSchemaFixture.create(sqlite, invalid, 1) }.isFailure)
            } finally { sqlite.endTransaction() }
            sqlite.query("SELECT COUNT(*) FROM sqlite_master WHERE name IN ('fixture_stage','fixture_stage_view')").use {
                assertTrue(it.moveToFirst())
                assertEquals(0,it.getInt(0))
            }
        } finally { db.close() }
    }
}
