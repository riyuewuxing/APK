package org.example.readerfigureprobe

import android.content.ContentValues
import android.provider.MediaStore
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.view.View
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.physicsmap.app.presentation.ui.components.NativeSvgCanvasView
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import java.util.concurrent.atomic.AtomicReference

/** Neutral original paths only: no production content or private glyph data. */
@RunWith(AndroidJUnit4::class)
class StrokeWidthProbeTest {
    @Test fun pairedStrokeWidthNeutralShapes() {
        val inst = InstrumentationRegistry.getInstrumentation()
        val ctx = inst.targetContext
        val dir = File(requireNotNull(ctx.getExternalFilesDir(null)), "stroke_probe")
        check(dir.exists() || dir.mkdirs())
        val shapes = linkedMapOf(
            "box" to """<path d="M24 23H156V67H24Z"/>""",
            "thin" to """<path d="M24 31H156V33H24ZM87 18H90V72H87Z"/>""",
            "curve" to """<path d="M25 58C45 9 109 9 155 58L146 64C105 24 52 24 34 64Z"/>""",
            "hole" to """<path fill-rule="evenodd" d="M31 19H149V71H31Z M44 30H136V60H44Z"/>"""
        )
        val styles = linkedMapOf(
            "zero" to """stroke="currentColor" stroke-width="0" """,
            "none" to """stroke="none" stroke-width="0" """,
            "fill" to "",
            "positive" to """stroke="currentColor" stroke-width="2" """
        )
        for ((shape, paths) in shapes) for (width in listOf(216,360))
            for (theme in listOf("light","dark")) for ((variant, style) in styles) {
                val height = width / 2
                val ink = if (theme == "light") "#000000" else "#FFFFFF"
                val background = if (theme == "light") Color.WHITE else Color.BLACK
                val stem = "${shape}_${width}_${theme}_${variant}"
                val svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 90"><g fill="currentColor" $style>$paths</g></svg>"""
                File(dir, "$stem.svg").writeText(svg)
                val result = AtomicReference<Bitmap?>()
                val error = AtomicReference<Throwable?>()
                inst.runOnMainSync {
                    var image: Bitmap? = null
                    try {
                        val v = NativeSvgCanvasView(ctx)
                        v.measure(View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
                            View.MeasureSpec.makeMeasureSpec(height, View.MeasureSpec.EXACTLY))
                        v.layout(0,0,width,height)
                        v.setDocument(svg, ink)
                        assertTrue("parse: $stem", v.documentReady)
                        image = Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888)
                        val canvas = Canvas(image)
                        canvas.drawColor(background)
                        v.draw(canvas)
                        assertTrue("draw: $stem", v.documentReady)
                        result.set(image)
                    } catch (t: Throwable) {
                        image?.recycle()
                        error.set(t)
                    }
                }
                error.get()?.let { throw AssertionError(stem, it) }
                val image = checkNotNull(result.get())
                try {
                    File(dir,"$stem.png").outputStream().use { assertTrue(image.compress(Bitmap.CompressFormat.PNG,100,it)) }
                } finally { image.recycle() }
            }
        assertTrue(dir.listFiles()?.count { it.extension == "png" } == 64)
        assertTrue(dir.listFiles()?.count { it.extension == "svg" } == 64)
        // Gradle removes the installed app and its app-specific external files.
        // Publish a single neutral evidence ZIP through Downloads before returning.
        val files = requireNotNull(dir.listFiles()).sortedBy { it.name }
        check(files.size == 128 && files.all { it.isFile })
        val archive = File(ctx.cacheDir, "neutral-stroke-evidence.zip")
        ZipOutputStream(archive.outputStream()).use { zip ->
            files.forEach { file ->
                zip.putNextEntry(ZipEntry(file.name))
                file.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "neutral-stroke-evidence.zip")
            put(MediaStore.MediaColumns.MIME_TYPE, "application/zip")
            put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/reader_figure_probe")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val resolver = ctx.contentResolver
        val uri = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
        try {
            resolver.openOutputStream(uri, "w").use { out ->
                checkNotNull(out)
                archive.inputStream().use { input -> check(input.copyTo(out) == archive.length()) }
            }
            val published = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            check(resolver.update(uri, published, null, null) == 1)
            resolver.openInputStream(uri).use { input ->
                checkNotNull(input)
                check(input.readBytes().contentEquals(archive.readBytes()))
            }
        } catch (t: Throwable) {
            resolver.delete(uri, null, null)
            throw t
        }
        android.util.Log.i("NeutralStrokeProbe", "published 128 exact neutral files; ZIP bytes=${archive.length()}")

    }
}
