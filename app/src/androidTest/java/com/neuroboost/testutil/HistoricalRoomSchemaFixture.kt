package com.neuroboost.testutil

import androidx.sqlite.db.SupportSQLiteDatabase
import org.json.JSONObject

/**
 * Reconstruct a trusted, packaged Room export for instrumentation fixtures only.
 * Do not invoke production migrations to construct a historical snapshot.
 */
internal object HistoricalRoomSchemaFixture {
    fun create(db: SupportSQLiteDatabase, export: JSONObject, expectedVersion: Int) {
        val schema = export.getJSONObject("database")
        require(schema.getInt("version") == expectedVersion)
        val entities = schema.getJSONArray("entities")
        require(entities.length() > 0)
        val tables = mutableSetOf<String>()
        val statements = mutableListOf<String>()
        val placeholder = "\${TABLE_NAME}"
        for (i in 0 until entities.length()) {
            val entity = entities.getJSONObject(i)
            val table = entity.getString("tableName")
            require(table.isNotBlank() && tables.add(table))
            statements += entity.getString("createSql").replace(placeholder, table)
            val indices = entity.optJSONArray("indices")
            if (indices != null) {
                for (j in 0 until indices.length()) {
                    statements += indices.getJSONObject(j).getString("createSql").replace(placeholder, table)
                }
            }
        }
        val views = schema.optJSONArray("views")
        if (views != null) {
            for (i in 0 until views.length()) {
                val view = views.getJSONObject(i)
                statements += view.getString("createSql").replace("\${VIEW_NAME}", view.getString("viewName"))
            }
        }
        val setup = schema.getJSONArray("setupQueries")
        for (i in 0 until setup.length()) statements += setup.getString(i)
        // Parse the complete snapshot first. The caller owns the onCreate transaction.
        require(statements.all { it.isNotBlank() && !it.contains(placeholder) && !it.contains("\${VIEW_NAME}") })
        statements.forEach(db::execSQL)
    }
}
