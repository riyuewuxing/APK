package org.example.readerfigureprobe

import android.graphics.Bitmap
import android.content.ContentValues
import android.provider.MediaStore
import android.graphics.Color
import android.view.View
import android.view.PixelCopy
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import android.view.ViewGroup
import android.webkit.WebView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.physicsmap.app.data.content.ReaderBlockDecoder
import com.physicsmap.app.data.content.SharedFigureReference
import com.physicsmap.app.data.content.SharedFigureReferenceIndex
import com.physicsmap.app.presentation.ui.components.SharedFigureReferenceCard
import com.physicsmap.app.domain.model.KnowledgeContentBlock
import com.physicsmap.app.domain.model.ReaderBlock
import com.physicsmap.app.presentation.ui.appearance.KnowledgeVisualTokens
import com.physicsmap.app.presentation.ui.appearance.LocalKnowledgeTokens
import com.physicsmap.app.presentation.ui.appearance.ThemePreset
import com.physicsmap.app.presentation.ui.components.FigureRenderer
import com.physicsmap.app.presentation.ui.components.NativeSvgCanvasView
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

@RunWith(AndroidJUnit4::class)
class ReaderFigureDeviceTest {
    @get:Rule val rule = createAndroidComposeRule<ProbeActivity>()

    private fun decoded(svg: String, caption: String = "Synthetic figure caption"): ReaderBlock {
        val payload = buildJsonObject {
            put("svg", svg)
            put("title", "Synthetic test")
            put("caption", caption)
            put("alt_text", "Synthetic inline SVG")
            put("aspect_ratio", 16.0 / 9.0)
        }.toString()
        return ReaderBlockDecoder.decode(listOf(KnowledgeContentBlock(
            "fixture/figure-0", "fixture", "FIGURE", 0, payload, 1
        ))).single()
    }

    private fun svg(color: String) = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect x="160" y="90" width="320" height="180" fill="$color"/><path d="M 20 20 H 620" stroke="currentColor" stroke-width="4"/></svg>"""

    @Test fun actualDecoderRejectsBadPayload() {
        assertTrue(decoded(svg("#D42636")) is ReaderBlock.Figure)
        assertTrue(decoded("""<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>""") is ReaderBlock.Unknown)
        assertTrue(decoded(svg("#D42636"), "") is ReaderBlock.Unknown)
    }

    @Test fun rawWebViewSoftwareAndHtmlControl() {
        // Isolate Chromium compositor vs inline SVG policy, without changing production source.
        val html = mutableStateOf(false)
        val software = mutableStateOf(false)
        rule.setContent {
            androidx.compose.runtime.key(html.value, software.value) {
                androidx.compose.ui.viewinterop.AndroidView(
                    factory = { context ->
                        WebView(context).apply {
                            if (software.value) setLayerType(View.LAYER_TYPE_SOFTWARE, null)
                            setBackgroundColor(Color.WHITE)
                            settings.javaScriptEnabled = false
                            settings.allowFileAccess = false
                            settings.allowContentAccess = false
                            settings.blockNetworkLoads = true
                            val content = if (html.value) "<html><body style='margin:0;background:#D42636'></body></html>" else
                                "<html><body style='margin:0'><svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 640 360' style='width:100%;height:100vh'><rect x='0' y='0' width='640' height='360' fill='#D42636'/></svg></body></html>"
                            loadData(android.util.Base64.encodeToString(content.toByteArray(Charsets.UTF_8), android.util.Base64.NO_WRAP), "text/html", "base64")
                        }
                    },
                    modifier = Modifier.fillMaxSize()
                )
            }
        }
        val outcomes = linkedMapOf<String, Boolean>()
        for (sw in listOf(false, true)) for (plain in listOf(false, true)) {
            val name = "control-" + (if (sw) "software" else "hardware") + "-" + (if (plain) "html" else "svg")
            rule.runOnIdle { software.value = sw; html.value = plain }
            outcomes[name] = runCatching { verifyPaint(name, Color.rgb(212, 38, 54), native = false) }.isSuccess
            Log.i("ReaderProbe", "$name = ${outcomes[name]}")
        }
        assertTrue("No raw WebView control painted: $outcomes", outcomes.values.any { it })
    }

    @Test fun actualRendererDisplaysAndSurvivesThemeAndDocumentChange() {
        val theme = mutableStateOf(ThemePreset.EDITORIAL_PAPER)
        val block = mutableStateOf(decoded(svg("#D42636")) as ReaderBlock.Figure)
        rule.setContent {
            val tokens = KnowledgeVisualTokens.forPreset(theme.value)
            MaterialTheme {
                CompositionLocalProvider(LocalKnowledgeTokens provides tokens) {
                    Column(Modifier.fillMaxSize().background(tokens.bgBase)) {
                        FigureRenderer(block.value)
                    }
                }
            }
        }
        rule.onNodeWithText("Synthetic figure caption").assertIsDisplayed()
        verifyPaint("reader-light", Color.rgb(212, 38, 54))
        assertPlaceholderCleared()
        rule.runOnIdle { theme.value = ThemePreset.COSMIC_VOID }
        verifyPaint("reader-dark", Color.rgb(212, 38, 54))
        assertPlaceholderCleared()
        rule.runOnIdle { block.value = decoded(svg("#168C4C"), "Changed figure caption") as ReaderBlock.Figure }
        rule.onNodeWithText("Changed figure caption").assertIsDisplayed()
        verifyPaint("reader-changed", Color.rgb(22, 140, 76))
        assertPlaceholderCleared()
    }

    private fun assertPlaceholderCleared() {
        rule.waitUntil(15_000) {
            rule.onAllNodesWithText("矢量图加载中").fetchSemanticsNodes().isEmpty()
        }
    }

    private fun findFigureView(v: View, native: Boolean): View? {
        if ((native && v is NativeSvgCanvasView) || (!native && v is WebView)) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) {
            findFigureView(v.getChildAt(i), native)?.let { return it }
        }
        return null
    }

    private fun windowShot(): Bitmap? {
        val window = rule.activity.window
        val decor = window.decorView
        if (decor.width <= 0 || decor.height <= 0) return null
        val result = Bitmap.createBitmap(decor.width, decor.height, Bitmap.Config.ARGB_8888)
        val latch = CountDownLatch(1)
        var code = PixelCopy.ERROR_UNKNOWN
        PixelCopy.request(window, result, { status -> code = status; latch.countDown() }, Handler(Looper.getMainLooper()))
        if (!latch.await(3, TimeUnit.SECONDS) || code != PixelCopy.SUCCESS) {
            result.recycle()
            Log.w("ReaderProbe", "PixelCopy failed: $code")
            return null
        }
        return result
    }

    // Gradle removes the test application after connected tests; public Downloads is retained.
    private fun saveEvidence(name: String, bitmap: Bitmap) {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, "$name.png")
            put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
            put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/reader_figure_probe")
        }
        val uri = checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
        resolver.openOutputStream(uri).use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, checkNotNull(it))) }
    }

    private fun verifyPaint(name: String, expected: Int, native: Boolean = true) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val out = checkNotNull(instrumentation.targetContext.getExternalFilesDir(null))
        check(out.exists() || out.mkdirs())
        val file = File(out, "$name.png")
        val diagnostic = File(out, "$name-diagnostic.png")
        var lastPixel = 0
        var attempts = 0
        var lastState = "not located"
        try {
            rule.waitUntil(25_000) {
                var bounds: IntArray? = null
                rule.runOnIdle {
                    val v = findFigureView(rule.activity.window.decorView, native)
                    if (v != null) {
                        val xy = IntArray(2)
                        v.getLocationInWindow(xy)
                        lastState = "view=${v.width}x${v.height} at ${xy.toList()} visible=${v.isShown} ready=${(v as? NativeSvgCanvasView)?.documentReady}"
                        if (v.width > 0 && v.height > 0 && (!native || (v as NativeSvgCanvasView).documentReady)) bounds = intArrayOf(xy[0], xy[1], v.width, v.height)
                    } else lastState = "figure view not in decor"
                }
                val box = bounds ?: return@waitUntil false
                val shot = windowShot() ?: return@waitUntil false
                try {
                    attempts++
                    val points = listOf(-1, 0, 1).flatMap { dx ->
                        listOf(-1, 0, 1).map { dy ->
                            Pair(box[0] + box[2] / 2 + dx * box[2] / 10,
                                box[1] + box[3] / 2 + dy * box[3] / 10)
                        }
                    }
                    val colors = points.mapNotNull { (x, y) ->
                        if (x in 0 until shot.width && y in 0 until shot.height) shot.getPixel(x, y) else null
                    }
                    lastPixel = colors.getOrElse(4) { 0 }
                    val count = colors.count { p ->
                        kotlin.math.abs(Color.red(p) - Color.red(expected)) < 20 &&
                        kotlin.math.abs(Color.green(p) - Color.green(expected)) < 20 &&
                        kotlin.math.abs(Color.blue(p) - Color.blue(expected)) < 20
                    }
                    val near = colors.size == 9 && count >= 7
                    if (attempts == 1 || attempts % 10 == 0 || near) {
                        Log.i("ReaderProbe", "$name $lastState window=${shot.width}x${shot.height} samples=$colors match=$count")
                        diagnostic.outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
                    }
                    if (near) {
                        file.outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
                        saveEvidence(name, shot)
                    }
                    near
                } finally { shot.recycle() }
            }
        } catch (error: Throwable) {
            val shot = windowShot()
            if (shot != null) try {
                diagnostic.outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
                runCatching { saveEvidence("$name-failed", shot) }.onFailure { Log.e("ReaderProbe", "evidence save failed", it) }
            } finally { shot.recycle() }
            Log.e("ReaderProbe", "FAILED $name expected=$expected actual=$lastPixel attempts=$attempts $lastState", error)
            throw error
        }
        assertTrue("Missing screenshot $name pixel=$lastPixel", file.length() > 0)
    }

    @Test fun sharedReferenceRejectsStaleWrongOrUnsafeTargets() {
        val good = svg("#D42636")
        val digest = SharedFigureReferenceIndex.digest(good)
        val row = SharedFigureReference("source", "fixture", "fixture/figure-0", digest, "a".repeat(40), "b".repeat(40), "Synthetic reference")
        fun raw(s: String): KnowledgeContentBlock {
            val payload = buildJsonObject {
                put("svg", s); put("title", "Synthetic test"); put("caption", "Synthetic caption")
                put("alt_text", "Synthetic inline SVG"); put("aspect_ratio", 16.0 / 9.0)
            }.toString()
            return KnowledgeContentBlock("fixture/figure-0", "fixture", "FIGURE", 0, payload, 1)
        }
        val goodBlock = raw(good)
        assertNotNull(SharedFigureReferenceIndex.resolve(row, "fixture", "Fixture title", listOf(goodBlock)))
        assertNull(SharedFigureReferenceIndex.resolve(row, "wrong", "Fixture title", listOf(goodBlock)))
        assertNull(SharedFigureReferenceIndex.resolve(row, "fixture", "Fixture title", listOf(raw(svg("#168C4C")))))
        assertNull(SharedFigureReferenceIndex.resolve(row, "fixture", "Fixture title", listOf(goodBlock, goodBlock)))
        assertNull(SharedFigureReferenceIndex.resolve(row, "fixture", "Fixture title", emptyList()))
        val unsafe = """<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>"""
        assertNull(SharedFigureReferenceIndex.resolve(row.copy(svgSha256 = SharedFigureReferenceIndex.digest(unsafe)), "fixture", "Fixture title", listOf(raw(unsafe))))
        val json = """{"schema_version":1,"references":[{"source_id":"source","target_id":"fixture","target_block_id":"fixture/figure-0","svg_sha256":"$digest","source_git_blob":"${"a".repeat(40)}","target_git_blob":"${"b".repeat(40)}","note":"Synthetic reference"}]}"""
        assertEquals(listOf(row), SharedFigureReferenceIndex.parse(json))
        assertTrue(runCatching { SharedFigureReferenceIndex.parse(json.replace("schema_version\":1", "schema_version\":2")) }.isFailure)
    }

    @Test fun sharedReferencePreviewAndOpenCallback() {
        val figure = decoded(svg("#D42636")) as ReaderBlock.Figure
        val ref = SharedFigureReference("source", "fixture", "fixture/figure-0",
            SharedFigureReferenceIndex.digest(figure.svg), "a".repeat(40), "b".repeat(40), "Synthetic reference")
        val item = com.physicsmap.app.data.content.ResolvedSharedFigure(ref, "Fixture title", figure)
        var opened: String? = null
        rule.setContent {
            val tokens = KnowledgeVisualTokens.forPreset(ThemePreset.EDITORIAL_PAPER)
            MaterialTheme {
                CompositionLocalProvider(LocalKnowledgeTokens provides tokens) {
                    Column(Modifier.fillMaxSize().background(tokens.bgBase)) {
                        SharedFigureReferenceCard(item, onOpenTarget = { opened = it })
                    }
                }
            }
        }
        rule.onNodeWithText("展开共享图示").performClick()
        rule.onNodeWithText("Synthetic figure caption").assertIsDisplayed()
        verifyPaint("shared-preview", Color.rgb(212, 38, 54))
        assertPlaceholderCleared()
        rule.onNodeWithText("收起共享图示").performClick()
        rule.waitUntil(10_000) { rule.onAllNodesWithTag("native_svg_figure", useUnmergedTree = true).fetchSemanticsNodes().isEmpty() }
        rule.onNodeWithTag("open_shared_figure_source_fixture").performClick()
        rule.runOnIdle { assertEquals("fixture", opened) }
    }
}
