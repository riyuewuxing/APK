package org.studyworkbench.app.content

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.gson.JsonObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class ContentStoreInstrumentedTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val name = "fixture-" + UUID.randomUUID().toString() + ".db"
    private lateinit var store: ContentStore

    @Before fun open() { store = ContentStore(context,name) }
    @After fun cleanup() { store.close(); context.deleteDatabase(name) }

    private fun envelope(number:Int, revision:Int=1, body:String="Fictional sample", collection:String="sample"): ByteArray {
        val doc=JsonObject().apply {
            addProperty("id","doc-a"); addProperty("revision",revision); addProperty("title","Sample")
            addProperty("section","Example"); addProperty("statusLabel","Current"); addProperty("body",body)
            addProperty("source","Synthetic fixture"); add("relatedDocuments",com.google.gson.JsonArray())
        }
        val payload=JsonObject().apply {
            addProperty("collectionId",collection); addProperty("releaseNumber",number); addProperty("curriculumVersion","v1")
            addProperty("title","Sample library"); add("documents",com.google.gson.JsonArray().apply { add(doc) })
            add("exercises",com.google.gson.JsonArray())
        }.toString()
        return JsonObject().apply {
            addProperty("schemaVersion",1); addProperty("payloadSha256",PackageCodec.digest(payload.toByteArray()))
            addProperty("payload",payload)
        }.toString().toByteArray()
    }
    private fun reopen() { store.close(); store=ContentStore(context,name) }

    @Test fun atomicHistoryAndReopen() {
        assertNull(store.active())
        val first=envelope(1)
        assertEquals(InstallStatus.INSTALLED,store.install(first))
        assertEquals(InstallStatus.ALREADY_ACTIVE,store.install(first))
        assertEquals(InstallStatus.INSTALLED,store.install(envelope(2,2,"Updated sample")))
        reopen()
        assertEquals(2,store.active()!!.releaseNumber)
        assertEquals("Updated sample",store.active()!!.documents.single().body)
        assertEquals("Fictional sample",store.archived(1)!!.documents.single().body)
        assertEquals(InstallStatus.ALREADY_ARCHIVED,store.install(first))
        assertEquals(2,store.active()!!.releaseNumber)
    }
    @Test fun failedImportsDoNotChangeCurrent() {
        store.install(envelope(1))
        assertThrows(ContentRejected::class.java) { store.install("not JSON".toByteArray()) }
        assertThrows(StoreRejected::class.java) { store.install(envelope(2,1,"Unversioned change")) }
        assertThrows(StoreRejected::class.java) { store.install(envelope(1,2,"Conflict")) }
        assertThrows(StoreRejected::class.java) { store.install(envelope(2,collection="other")) }
        reopen()
        assertEquals(1,store.active()!!.releaseNumber)
        assertNull(store.archived(2))
        assertEquals("Fictional sample",store.active()!!.documents.single().body)
    }
    @Test fun chunkedUnicodeRoundTrip() {
        val body="示例".repeat(90_000)
        store.install(envelope(1,body=body))
        reopen()
        assertEquals(body,store.active()!!.documents.single().body)
    }
    @Test fun rollbackAfterPartialWrite() {
        store.install(envelope(1))
        // Force failure after the new release and chunks have been written, before activation.
        store.writableDatabase.execSQL("CREATE TRIGGER fixture_fail BEFORE INSERT ON active_release WHEN NEW.release_number=2 BEGIN SELECT RAISE(ABORT,'fixture failure'); END")
        assertThrows(android.database.sqlite.SQLiteException::class.java) { store.install(envelope(2,2,"New content")) }
        reopen()
        assertEquals(1,store.active()!!.releaseNumber)
        assertNull(store.archived(2))
        assertEquals("Fictional sample",store.active()!!.documents.single().body)
        store.writableDatabase.execSQL("DROP TRIGGER fixture_fail")
        assertEquals(InstallStatus.INSTALLED,store.install(envelope(2,2,"New content")))
    }
    @Test fun historicalRevisionCannotRegress() {
        store.install(envelope(1,2,"Newer revision"))
        assertThrows(StoreRejected::class.java) { store.install(envelope(2,1,"Earlier revision")) }
        assertEquals(1,store.active()!!.releaseNumber)
    }
}
