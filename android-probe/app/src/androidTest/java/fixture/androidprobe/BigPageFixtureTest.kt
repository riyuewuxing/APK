package fixture.androidprobe

import android.os.Build
import android.system.Os
import android.system.OsConstants
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Disposable, public two-column Room fixture only. No product data or package. */
@RunWith(AndroidJUnit4::class)
class BigPageFixtureTest {
    @Test fun encryptedReopenAndRollback() {
        val c = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("fixture.androidprobe", c.packageName)
        assertTrue(Build.VERSION.SDK_INT >= 35)
        assertEquals(16384L, Os.sysconf(OsConstants._SC_PAGESIZE))
        c.deleteDatabase("synthetic-probe.db")
        fun open() = ProbeDatabase.openFixture(c, ByteArray(32) { ((it + 1) * 3).toByte() })
        try {
            val db = open()
            try {
                runBlocking {
                    val dao = db.probeDao()
                    dao.insert(ProbeRow(1L, 71))
                    val insert = runCatching { dao.insertPair(ProbeRow(2L, 72), ProbeRow(1L, 73)) }
                    assertTrue(insert.isFailure)
                    assertEquals(1, dao.count())
                    dao.insertPair(ProbeRow(3L, 74), ProbeRow(4L, 75))
                }
            } finally { db.close() }
            val restored = open()
            try { runBlocking { assertEquals(3, restored.probeDao().count()) } }
            finally { restored.close() }
        } finally {
            c.deleteDatabase("synthetic-probe.db")
        }
    }
}
