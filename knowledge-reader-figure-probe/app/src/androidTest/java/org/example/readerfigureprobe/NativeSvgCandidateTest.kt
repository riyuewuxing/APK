package org.example.readerfigureprobe

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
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
import com.physicsmap.app.presentation.ui.components.NativeSvgCanvasView
import com.physicsmap.app.presentation.ui.components.NativeSvgFigureCandidate
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
@RunWith(AndroidJUnit4::class)
class NativeSvgCandidateTest {
    @get:Rule val rule = createAndroidComposeRule<ProbeActivity>()
    private fun fixture(color: String): ReaderBlock.Figure {
        val svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><marker id="a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="currentColor"/></marker></defs><rect x="160" y="90" width="320" height="180" fill="$color"/><path d="M20 20 H620" stroke="currentColor" stroke-width="8" marker-end="url(#a)"/><text x="320" y="320" text-anchor="middle" font-size="28" fill="currentColor">物理 SVG</text></svg>"""
        val payload = buildJsonObject {
            put("svg", svg); put("title", "Native candidate"); put("caption", "Native SVG candidate")
            put("alt_text", "Synthetic native fixture"); put("aspect_ratio", 16.0 / 9.0)
        }.toString()
        return ReaderBlockDecoder.decode(listOf(KnowledgeContentBlock("fixture/figure-0","fixture","FIGURE",0,payload,1))).single() as ReaderBlock.Figure
    }
    private fun find(v: View): NativeSvgCanvasView? {
        if (v is NativeSvgCanvasView) return v
        if (v is ViewGroup) for (i in 0 until v.childCount) find(v.getChildAt(i))?.let { return it }
        return null
    }
    @Test fun exactNativeCanvasPaintsThemeAndChangedDocument() {
        val theme = mutableStateOf(ThemePreset.EDITORIAL_PAPER)
        val block = mutableStateOf(fixture("#D42636"))
        rule.setContent {
            val tokens = KnowledgeVisualTokens.forPreset(theme.value)
            MaterialTheme {
                CompositionLocalProvider(LocalKnowledgeTokens provides tokens) {
                    Column(Modifier.fillMaxSize().background(tokens.bgBase)) { NativeSvgFigureCandidate(block.value) }
                }
            }
        }
        rule.onNodeWithText("Native SVG candidate").assertIsDisplayed()
        verify("native-light", Color.rgb(212,38,54), Color.parseColor(KnowledgeVisualTokens.forPreset(theme.value).formulaInkHex))
        rule.runOnIdle { theme.value = ThemePreset.COSMIC_VOID }
        verify("native-dark", Color.rgb(212,38,54), Color.parseColor(KnowledgeVisualTokens.forPreset(theme.value).formulaInkHex))
        rule.runOnIdle { block.value = fixture("#168C4C") }
        verify("native-changed", Color.rgb(22,140,76), Color.parseColor(KnowledgeVisualTokens.forPreset(theme.value).formulaInkHex))
    }

    @Test fun rejectedDocumentCannotReusePreviousImage() {
        rule.runOnIdle {
            val view = NativeSvgCanvasView(rule.activity)
            view.measure(View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY))
            view.layout(0, 0, 640, 360)
            val safe = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="640" height="360" fill="#D42636"/></svg>"""
            val invalid = listOf(
                """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><script>1</script></svg>""",
                """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><image href="https://example.invalid/a.png" width="10" height="10"/></svg>""",
                """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><text>&undefined;</text></svg>""",
                """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><rect width="1" height="1" fill="url(https://example.invalid/a.svg)"/></svg>"""
            )
            fun frame(): Bitmap = Bitmap.createBitmap(640, 360, Bitmap.Config.ARGB_8888).also { view.draw(android.graphics.Canvas(it)) }
            invalid.forEach { rejected ->
                view.setDocument(safe, "#16202E")
                assertTrue(view.documentReady)
                frame().let { bmp -> try { assertEquals(Color.rgb(212,38,54), bmp.getPixel(50,50)) } finally { bmp.recycle() } }
                view.setDocument(rejected, "#16202E")
                assertFalse(view.documentReady)
                frame().let { bmp -> try {
                    assertEquals(Color.TRANSPARENT, bmp.getPixel(50,50))
                    assertTrue((130..230).any { y -> (80..560).any { x -> Color.alpha(bmp.getPixel(x,y)) > 0 } })
                } finally { bmp.recycle() } }
            }
        }
    }

    @Test fun gradientClipMarkerAndTextAreActuallyPainted() {
        rule.runOnIdle {
            val view = NativeSvgCanvasView(rule.activity)
            view.measure(View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(360, View.MeasureSpec.EXACTLY))
            view.layout(0, 0, 640, 360)
            val svg = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
                <defs><linearGradient id="gradient"><stop offset="0" stop-color="#FF0000"/><stop offset="1" stop-color="#0000FF"/></linearGradient>
                <clipPath id="clip"><rect x="160" y="100" width="320" height="140"/></clipPath>
                <marker id="arrow" markerUnits="userSpaceOnUse" markerWidth="20" markerHeight="20" refX="10" refY="10" orient="auto" viewBox="0 0 20 20"><path d="M0 0L20 10L0 20Z" fill="currentColor"/></marker></defs>
                <rect x="80" y="100" width="480" height="140" fill="url(#gradient)" clip-path="url(#clip)"/>
                <path d="M100 60H500" stroke="currentColor" stroke-width="4" marker-end="url(#arrow)"/>
                <text x="320" y="300" text-anchor="middle" font-size="32" fill="currentColor">物理 SVG</text>
                </svg>"""
            view.setDocument(svg, "#16202E")
            assertTrue(view.documentReady)
            val bmp = Bitmap.createBitmap(640,360,Bitmap.Config.ARGB_8888)
            try {
                view.draw(android.graphics.Canvas(bmp))
                assertTrue(view.documentReady)
                assertEquals(Color.TRANSPARENT, bmp.getPixel(100,170))
                val left = bmp.getPixel(200,170)
                val right = bmp.getPixel(440,170)
                assertTrue(Color.red(left) > Color.blue(left))
                assertTrue(Color.blue(right) > Color.red(right))
                assertTrue(Color.alpha(bmp.getPixel(493,65)) > 0)
                assertTrue((270..305).any { y -> (220..420).any { x -> Color.alpha(bmp.getPixel(x,y)) > 0 } })
            } finally { bmp.recycle() }
        }
    }

    private fun verify(name: String, expected: Int, ink: Int) {
        rule.waitUntil(15_000) {
            var bounds: IntArray? = null
            rule.runOnIdle {
                find(rule.activity.window.decorView)?.let { v ->
                    val xy = IntArray(2); v.getLocationInWindow(xy)
                    if (v.width > 0 && v.height > 0) bounds = intArrayOf(xy[0],xy[1],v.width,v.height)
                }
            }
            val b=bounds ?: return@waitUntil false
            val window=rule.activity.window
            val shot=Bitmap.createBitmap(window.decorView.width,window.decorView.height,Bitmap.Config.ARGB_8888)
            try {
                val latch=CountDownLatch(1); var status=PixelCopy.ERROR_UNKNOWN
                PixelCopy.request(window,shot,{status=it;latch.countDown()},Handler(Looper.getMainLooper()))
                if (!latch.await(3,TimeUnit.SECONDS)||status!=PixelCopy.SUCCESS) return@waitUntil false
                fun matches(p:Int,c:Int)=kotlin.math.abs(Color.red(p)-Color.red(c))<20 &&
                    kotlin.math.abs(Color.green(p)-Color.green(c))<20 && kotlin.math.abs(Color.blue(p)-Color.blue(c))<20
                val colors=listOf(-1,0,1).flatMap { dx -> listOf(-1,0,1).map { dy ->
                    shot.getPixel(b[0]+b[2]/2+dx*b[2]/10,b[1]+b[3]/2+dy*b[3]/10)
                } }
                val line=shot.getPixel(b[0]+b[2]/2,b[1]+b[3]*20/360)
                val pass=colors.count { matches(it,expected) }>=7 && matches(line,ink)
                if (pass) {
                    val ctx=InstrumentationRegistry.getInstrumentation().targetContext
                    val values=ContentValues().apply {
                        put(MediaStore.MediaColumns.DISPLAY_NAME,"$name.png")
                        put(MediaStore.MediaColumns.MIME_TYPE,"image/png")
                        put(MediaStore.MediaColumns.RELATIVE_PATH,"Download/reader_figure_probe")
                    }
                    val uri=checkNotNull(ctx.contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values))
                    ctx.contentResolver.openOutputStream(uri).use { check(shot.compress(Bitmap.CompressFormat.PNG,100,checkNotNull(it))) }
                }
                pass
            } finally { shot.recycle() }
        }
    }
}
