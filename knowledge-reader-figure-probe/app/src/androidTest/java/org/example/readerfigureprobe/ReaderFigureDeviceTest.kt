package org.example.readerfigureprobe

import android.graphics.Bitmap
import android.graphics.Color
import android.view.View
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
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.assertIsDisplayed
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.physicsmap.app.data.content.ReaderBlockDecoder
import com.physicsmap.app.domain.model.KnowledgeContentBlock
import com.physicsmap.app.domain.model.ReaderBlock
import com.physicsmap.app.presentation.ui.appearance.KnowledgeVisualTokens
import com.physicsmap.app.presentation.ui.appearance.LocalKnowledgeTokens
import com.physicsmap.app.presentation.ui.appearance.ThemePreset
import com.physicsmap.app.presentation.ui.components.FigureRenderer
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

    private fun findWebView(v: View): WebView? {
        if (v is WebView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) {
            findWebView(v.getChildAt(i))?.let { return it }
        }
        return null
    }

    private fun verifyPaint(name: String, expected: Int) {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val file = File(instrumentation.targetContext.getExternalFilesDir(null), "$name.png")
        var lastPixel = 0
        rule.waitUntil(25_000) {
            var center: Pair<Int, Int>? = null
            rule.runOnIdle {
                findWebView(rule.activity.window.decorView)?.let { v ->
                    if (v.width > 0 && v.height > 0) {
                        val xy = IntArray(2)
                        v.getLocationOnScreen(xy)
                        center = Pair(xy[0] + v.width / 2, xy[1] + v.height / 2)
                    }
                }
            }
            val point = center ?: return@waitUntil false
            val shot = instrumentation.uiAutomation.takeScreenshot() ?: return@waitUntil false
            try {
                if (point.first !in 0 until shot.width || point.second !in 0 until shot.height) return@waitUntil false
                lastPixel = shot.getPixel(point.first, point.second)
                val near = kotlin.math.abs(Color.red(lastPixel) - Color.red(expected)) < 20 &&
                    kotlin.math.abs(Color.green(lastPixel) - Color.green(expected)) < 20 &&
                    kotlin.math.abs(Color.blue(lastPixel) - Color.blue(expected)) < 20
                if (near) file.outputStream().use { shot.compress(Bitmap.CompressFormat.PNG, 100, it) }
                near
            } finally { shot.recycle() }
        }
        assertTrue("Missing screenshot $name pixel=$lastPixel", file.length() > 0)
    }
}
