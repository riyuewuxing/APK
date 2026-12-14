package fixture.androidprobe

import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Debug
import android.os.SystemClock
import android.util.Log
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.neuroboost.ui.components.decodeMnemonicBitmap
import com.neuroboost.ui.components.importMnemonicImage
import com.neuroboost.ui.components.deleteMnemonicImage
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

/** Public synthetic WebP set. Generated locally in the fixture; no external files. */
@RunWith(AndroidJUnit4::class)
class GeneratedImagePressureTest {
    @Suppress("DEPRECATION")
    @Test fun enumerateDecodeSwitchRejectAndEvict() {
        val c = InstrumentationRegistry.getInstrumentation().targetContext
        assertEquals("fixture.androidprobe", c.packageName)
        val n = 1452
        val dir = File(c.cacheDir, "generated")
        val ps = c.getSharedPreferences("generatedPrefs", 0)
        check(dir.deleteRecursively() && dir.mkdirs())
        val initial = Debug.getPss()
        var peak = initial
        val start = SystemClock.elapsedRealtime()
        fun sample() { peak = maxOf(peak, Debug.getPss()) }
        try {
            val b = Bitmap.createBitmap(272, 192, Bitmap.Config.ARGB_8888)
            repeat(n) { i ->
                b.eraseColor(Color.rgb((i / 64)*10, (i % 64) * 4, i % 256))
                File(dir, "s-${i.toString().padStart(4, '0')}.webp").outputStream().use {
                    check(b.compress(Bitmap.CompressFormat.WEBP, 91, it))
                }
                if (i % 64 == 0) sample()
            }
            b.recycle()
            val idx = dir.listFiles()!!.sortedBy { it.name }
            assertEquals(n, idx.size)
            var count = 0
            var maxElapsed = 0L
            for (stride in listOf(1, 137)) repeat(n) { t ->
                val i = t * stride % n
                val f = idx[i]
                val tick = SystemClock.elapsedRealtime()
                val image = checkNotNull(decodeMnemonicBitmap(f.absolutePath, 128, 128))
                maxElapsed = maxOf(maxElapsed, SystemClock.elapsedRealtime() - tick)
                try {
                    assertTrue(image.width in 1..128 && image.height in 1..128)
                    val color = image.getPixel(image.width / 2, image.height / 2)
                    assertEquals((i / 64) * 10.0, Color.red(color).toDouble(), 10.0)
                    assertEquals((i % 64) * 4.0, Color.green(color).toDouble(), 10.0)
                    assertEquals((i % 256).toDouble(), Color.blue(color).toDouble(), 10.0)
                    count++
                } finally { image.recycle() }
                if (t % 32 == 0) sample()
            }
            val bad = File(dir, "bad.webp").apply { writeBytes(byteArrayOf(0, 3, 5, 7)) }
            val out = "syntheticCopies"
            runBlocking {
                var previous = ""
                repeat(32) { t ->
                    val f = idx[(t * 137) % n]
                    val path = importMnemonicImage(c, Uri.fromFile(f), out, "generatedPrefs", "item")
                    if (previous.isNotEmpty()) assertFalse(File(previous).exists())
                    assertTrue(File(path).readBytes().contentEquals(f.readBytes()))
                    assertTrue(runCatching { importMnemonicImage(c, Uri.fromFile(bad), out, "generatedPrefs", "item") }.isFailure)
                    assertEquals(path, ps.getString("item", null))
                    assertEquals(1, File(c.filesDir, out).listFiles()!!.size)
                    previous = path
                }
                deleteMnemonicImage(c, out, previous)
                assertEquals(0, File(c.filesDir, out).listFiles()!!.size)
            }
            sample()
            assertEquals(2*n, count)
            Log.i("SyntheticPressure", "indexed=$n decoded=$count switched=32 rejected=32 initialPssKiB=$initial sampledPeakKiB=$peak lastKiB=${Debug.getPss()} maxDecodeMs=$maxElapsed elapsedMs=${SystemClock.elapsedRealtime()-start}")
        } finally {
            ps.edit().clear().commit()
            check(dir.deleteRecursively())
            check(File(c.filesDir,"syntheticCopies").deleteRecursively())
        }
    }
}
