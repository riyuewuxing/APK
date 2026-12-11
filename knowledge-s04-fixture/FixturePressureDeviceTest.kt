package org.example.readerfigureprobe

import android.content.ContentValues
import android.graphics.Bitmap
import android.provider.MediaStore
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import android.view.WindowInsetsController
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.viewinterop.AndroidView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.io.ByteArrayInputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class FixturePressureDeviceTest {
    @get:Rule val rule = createAndroidComposeRule<ProbeActivity>()
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val profile = InstrumentationRegistry.getArguments().getString("profile") ?: "default"
    private lateinit var web: WebView
    private val nativeMoveCount = java.util.concurrent.atomic.AtomicInteger()
    private val nativeCancelCount = java.util.concurrent.atomic.AtomicInteger()
    private fun js(script: String): String {
        val latch = CountDownLatch(1)
        var result = ""
        rule.activity.runOnUiThread {
            web.evaluateJavascript(script) { result = it; latch.countDown() }
        }
        assertTrue("JavaScript timeout", latch.await(8, TimeUnit.SECONDS))
        return result
    }
    private fun stringJs(script: String): String = JSONTokener(js(script)).nextValue() as String
    private fun until(message: String, test: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + 15_000
        while (SystemClock.uptimeMillis() < end) {
            if (test()) return
            SystemClock.sleep(65)
        }
        fail(message)
    }
    private fun start() {
        rule.activity.runOnUiThread {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            rule.activity.window.insetsController?.setSystemBarsAppearance(mask, mask)
        }
        rule.setContent {
            AndroidView(modifier = Modifier.fillMaxSize().safeDrawingPadding(), factory = { context ->
                WebView(context).also { view ->
                    web = view
                    view.setOnTouchListener { _, event ->
                        when(event.actionMasked){
                            MotionEvent.ACTION_MOVE -> nativeMoveCount.addAndGet(1+event.historySize)
                            MotionEvent.ACTION_CANCEL -> nativeCancelCount.incrementAndGet()
                        }
                        false
                    }
                    view.settings.javaScriptEnabled = true
                    view.settings.domStorageEnabled = true
                    view.settings.allowFileAccess = false
                    view.settings.allowContentAccess = false
                    view.settings.textZoom = 100
                    view.webViewClient = object : WebViewClient() {
                        override fun shouldInterceptRequest(v: WebView, request: WebResourceRequest): WebResourceResponse {
                            val url = request.url
                            val file = url.encodedPath.orEmpty().removePrefix("/")
                            fun deny() = WebResourceResponse("text/plain", "UTF-8", 404, "not found",
                                emptyMap(), ByteArrayInputStream(ByteArray(0)))
                            if (url.scheme != "https" || url.host != "fixture.invalid" ||
                                !Regex("[A-Za-z0-9_.\\-/]+").matches(file) || file.contains("..")) return deny()
                            val type = when (file.substringAfterLast(".")) {
                                "html" -> "text/html"
                                "js" -> "application/javascript"
                                "css" -> "text/css"
                                "woff2" -> "font/woff2"
                                "woff" -> "font/woff"
                                "ttf" -> "font/ttf"
                                else -> return deny()
                            }
                            return try { WebResourceResponse(type, if (type.startsWith("font/")) null else "UTF-8",
                                context.assets.open(file)) } catch (_: java.io.IOException) { deny() }
                        }
                    }
                    view.loadUrl("https://fixture.invalid/index.html")
                }
            })
        }
        rule.waitForIdle()
        until("offline KaTeX/material assets load") {
            js("Boolean(window.runtime && runtime.ready && window.katex && TEST_FIXTURE.contract==='TEST_ONLY')") == "true"
        }
        val font = rule.activity.resources.configuration.fontScale
        js("setTextScale($font)")
        Log.i("KnowledgeS04", "TEST_ONLY profile=$profile fontScale=$font viewport=" + js("[innerWidth,innerHeight]"))
    }
    private fun coords(id: String): Pair<Float, Float> {
        val s = JSONObject.quote(id)
        val rect = JSONArray(js("(() => {const e=document.getElementById($s);e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,innerWidth];})()"))
        val pos = IntArray(2)
        var width = 0
        rule.runOnIdle { web.getLocationOnScreen(pos); width = web.width }
        val factor = width / rect.getDouble(2)
        return Pair((pos[0] + rect.getDouble(0)*factor).toFloat(), (pos[1] + rect.getDouble(1)*factor).toFloat())
    }
    private fun waitStill(expression: String) {
        var previous = Double.NaN
        var equalReads = 0
        until("viewport has stopped moving: " + expression) {
            val next = js(expression).toDouble()
            equalReads = if (kotlin.math.abs(next - previous) < 1) equalReads + 1 else 0
            previous = next
            equalReads >= 4
        }
    }
    private fun screenPoint(id: String, fracX: Double, fracY: Double): Pair<Float, Float> {
        val s = JSONObject.quote(id)
        val rect = JSONArray(js("(() => {const r=document.getElementById($s).getBoundingClientRect();return [r.left,r.top,r.right,r.bottom,innerWidth,innerHeight];})()"))
        val left = maxOf(0.0,rect.getDouble(0))
        val top = maxOf(0.0,rect.getDouble(1))
        val right = minOf(rect.getDouble(4),rect.getDouble(2))
        val bottom = minOf(rect.getDouble(5),rect.getDouble(3))
        assertTrue("usable gesture target " + id + ": " + rect, right-left > 40 && bottom-top > 50)
        val x = left + (right-left)*fracX
        val y = top + (bottom-top)*fracY
        assertEquals("hit target " + id + " at " + x + "," + y + ": " + rect,
            "true", js("Boolean(document.getElementById($s).contains(document.elementFromPoint($x,$y)))"))
        val pos = IntArray(2)
        var width = 0
        rule.runOnIdle { web.getLocationOnScreen(pos); width = web.width }
        val factor = width / rect.getDouble(4)
        return Pair((pos[0] + x*factor).toFloat(), (pos[1] + y*factor).toFloat())
    }
    private fun box(id: String) = JSONArray(js("(() => { const r=document.getElementById(" +
        JSONObject.quote(id) + ").getBoundingClientRect(); return [r.left,r.top,r.width,r.height]; })()"))
    private fun motion(down: Long, action: Int, points: List<Pair<Float, Float>>) {
        val props = Array(points.size) { i -> MotionEvent.PointerProperties().apply { id = i; toolType = MotionEvent.TOOL_TYPE_FINGER } }
        val xy = Array(points.size) { i -> MotionEvent.PointerCoords().apply {
            x=points[i].first;y=points[i].second;pressure=1f;size=.1f
        } }
        val e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, points.size, props, xy,
            0,0,1f,1f,0,0,InputDevice.SOURCE_TOUCHSCREEN,0)
        try { assertTrue("event action=$action not injected", inst.uiAutomation.injectInputEvent(e,true)) } finally { e.recycle() }
    }
    private fun tap(id: String) {
        val point = listOf(coords(id))
        val t = SystemClock.uptimeMillis()
        motion(t, MotionEvent.ACTION_DOWN, point)
        SystemClock.sleep(25)
        motion(t, MotionEvent.ACTION_UP, point)
        SystemClock.sleep(90)
    }
    private fun swipe(from: Pair<Float,Float>, to: Pair<Float,Float>) {
        val t=SystemClock.uptimeMillis()
        motion(t,MotionEvent.ACTION_DOWN,listOf(from))
        for(i in 1..8){
            SystemClock.sleep(20)
            val k=i/8f
            motion(t,MotionEvent.ACTION_MOVE,listOf(Pair(from.first+(to.first-from.first)*k,from.second+(to.second-from.second)*k)))
        }
        motion(t,MotionEvent.ACTION_UP,listOf(to))
        SystemClock.sleep(250)
    }
    private fun pinch(cx: Float, cy: Float) {
        val d = SystemClock.uptimeMillis()
        fun pair(a: Float) = listOf(Pair(cx-a,cy),Pair(cx+a,cy))
        motion(d,MotionEvent.ACTION_DOWN,listOf(pair(18f)[0]))
        motion(d,MotionEvent.ACTION_POINTER_DOWN or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),pair(18f))
        for(i in 1..10){SystemClock.sleep(25);motion(d,MotionEvent.ACTION_MOVE,pair(18f+2*i))}
        motion(d,MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),pair(38f))
        motion(d,MotionEvent.ACTION_UP,listOf(pair(38f)[0]))
        SystemClock.sleep(120)
    }
    // DOM assertions do not mean that Chromium has submitted the frame to Android.
    private val frameSequence = java.util.concurrent.atomic.AtomicLong()
    private data class PixelProof(val samples: Int, val nonDominant: Int, val colors: Int) {
        val nonBlank: Boolean get() = samples >= 2000 && colors >= 6 && nonDominant >= maxOf(80, samples / 120)
    }
    private fun awaitPaint() {
        val latch = CountDownLatch(1)
        rule.activity.runOnUiThread {
            web.postVisualStateCallback(frameSequence.incrementAndGet(), object : WebView.VisualStateCallback() {
                override fun onComplete(requestId: Long) {
                    // Let the committed frame actually composite before UiAutomation samples the window.
                    web.postOnAnimation { web.postOnAnimation { latch.countDown() } }
                }
            })
        }
        assertTrue("WebView did not present a visual frame", latch.await(8, TimeUnit.SECONDS))
        inst.waitForIdleSync()
    }
    private fun inspectWebPixels(snapshot: Bitmap): PixelProof {
        val pos = IntArray(2)
        var width = 0
        var height = 0
        rule.runOnIdle {
            web.getLocationOnScreen(pos)
            width = web.width
            height = web.height
        }
        val readable = if (snapshot.config == Bitmap.Config.HARDWARE)
            checkNotNull(snapshot.copy(Bitmap.Config.ARGB_8888, false)) else snapshot
        try {
            val palette = HashMap<Int, Int>()
            var samples = 0
            val left = (pos[0] + 10).coerceAtLeast(0)
            val right = (pos[0] + width - 10).coerceAtMost(readable.width)
            val top = (pos[1] + 10).coerceAtLeast(0)
            val bottom = (pos[1] + height - 10).coerceAtMost(readable.height)
            for (y in top until bottom step 6) for (x in left until right step 6) {
                val p = readable.getPixel(x, y)
                val coarse = ((p ushr 12) and 0xF00) or ((p ushr 8) and 0x0F0) or ((p ushr 4) and 0x00F)
                palette[coarse] = (palette[coarse] ?: 0) + 1
                samples++
            }
            return PixelProof(samples, samples - (palette.values.maxOrNull() ?: 0), palette.size)
        } finally {
            if (readable !== snapshot) readable.recycle()
        }
    }
    private fun shot(name: String) {
        until("document fonts are ready for screenshot") { stringJs("document.fonts.status") == "loaded" }
        for (attempt in 1..4) {
            awaitPaint()
            val bitmap = checkNotNull(inst.uiAutomation.takeScreenshot())
            try {
                val proof = inspectWebPixels(bitmap)
                Log.i("KnowledgeS04", "TEST_ONLY screenshot profile=$profile name=$name attempt=$attempt " +
                    "samples=${proof.samples} nonDominant=${proof.nonDominant} colors=${proof.colors} nonBlank=${proof.nonBlank}")
                if (!proof.nonBlank) continue
                val r = inst.targetContext.contentResolver
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, "$profile-$name.png")
                    put(MediaStore.MediaColumns.MIME_TYPE, "image/png")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/knowledge_s04_fixture")
                }
                val u = checkNotNull(r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
                checkNotNull(r.openOutputStream(u)).use { check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)) }
                return
            } finally { bitmap.recycle() }
        }
        fail("WebView content must be present in the physical screenshot for $profile-$name")
    }
    private fun openReader(i: Int) {
        val id = "fixture-" + i.toString().padStart(2,'0')
        tap(id)
        for (n in 0..2) {
            assertEquals("$id/$n",stringJs("runtime.route"))
            tap("next")
        }
        assertEquals("$id/reader",stringJs("runtime.route"))
    }

    @Test fun all18BranchesViaUserTouches() {
        start()
        assertEquals("18",js("document.querySelectorAll('nav button').length"))
        assertEquals("true",js("Array.from(document.querySelectorAll('nav button')).every(b=>b.getBoundingClientRect().height>=48)"))
        shot("18-catalog")
        for (i in 1..18) {
            openReader(i)
            assertEquals("true",js("Boolean(document.querySelector('#firstEquation .katex-html'))"))
            tap("backToCatalog")
            assertEquals("home",stringJs("runtime.route"))
        }
    }

    @Test fun viewportLongReaderFormulaAndSessionNote() {
        start()
        openReader(1)
        assertEquals("true",js("document.documentElement.scrollWidth <= innerWidth + 2"))
        assertEquals("54",js("document.querySelectorAll('article[id^=section]').length"))
        assertEquals("false",js("document.getElementById('derive').open"))
        tap("deriveToggle")
        assertEquals("true",js("document.getElementById('derive').open && !!document.querySelector('#derivationMath .katex-html')"))
        shot("expanded-equation")
        tap("openFocus")
        assertEquals("true",js("document.getElementById('focus').open"))
        until("formula viewport measures a nonzero height, including WebView modal layout") {
            js("document.getElementById('stage').getBoundingClientRect().height>=128")=="true"
        }
        val enclosed="(() => {const s=document.getElementById('stage').getBoundingClientRect(),r=document.querySelector('#focusEquation .katex-html').getBoundingClientRect();return r.height>0 && r.width>0 && r.top>=s.top+2 && r.bottom<=s.bottom-2 && r.left>=s.left+2 && r.right<=s.right-2;})()"
        assertEquals("the complete initially fitted formula should be inside the actual viewport at default zoom",
            "true", js(enclosed))
        Log.i("KnowledgeS04","TEST_ONLY stage profile=$profile rect=" + box("stage") +
            " computed=" + js("getComputedStyle(document.getElementById('stage')).height") +
            " fit=" + js("runtime.fit") + " initialEnclosed=" + js(enclosed))
        shot("focus-original")
        val p = screenPoint("stage",.5,.5)
        pinch(p.first,p.second)
        until("zoom via actual pointers and all fingers released") {
            js("runtime.scale > 1.15 && runtime.activePointers === 0") == "true"
        }
        val before = box("moving")
        val down = js("runtime.pointerDown").toInt()
        val moves = js("runtime.pointerMove").toInt()
        val sent = nativeMoveCount.get()
        val cancels = nativeCancelCount.get()
        val from = screenPoint("stage",.24,.42)
        val to = screenPoint("stage",.70,.54)
        swipe(from,to)
        val after = box("moving")
        val nativeDelta = nativeMoveCount.get()-sent
        val webDelta = js("runtime.pointerMove").toInt()-moves
        val dx=after.getDouble(0)-before.getDouble(0)
        val expected=box("stage").getDouble(2)*.46
        Log.i("KnowledgeS04","TEST_ONLY pan profile=$profile before=$before after=$after dx=$dx expected=$expected " +
            "nativeMoveDelta=$nativeDelta domMoveDelta=$webDelta nativeCancelDelta=" + (nativeCancelCount.get()-cancels) +
            " domEvents="+js("[runtime.pointerDown,runtime.pointerMove,runtime.activePointers,runtime.scale,runtime.formulaCancels]"))
        shot("pinched-and-panned")
        assertEquals("single-finger pan reaches actual stage",down+1,js("runtime.pointerDown").toInt())
        assertTrue("native/DOM trajectory lost most of the drag",nativeDelta>=6 && webDelta>=4)
        assertTrue("renders at least 65% of horizontal drag",dx>expected*.65)
        assertEquals("pan must not change magnification",before.getDouble(2),after.getDouble(2),1.5)
        tap("wrap")
        assertEquals("false",js("runtime.wrapped"))
        assertEquals("true",js("document.querySelector('#moving .katex-html').getBoundingClientRect().width > 0"))
        tap("reset")
        assertEquals("true",js("runtime.scale === 1 && runtime.x === 0 && runtime.y === 0"))
        tap("close")
        assertEquals("false",js("document.getElementById('focus').open"))
        tap("openStepFocus")
        assertEquals("late",stringJs("runtime.mathKey"))
        assertEquals("公式 · 推导③",stringJs("document.getElementById('focusTitle').textContent"))
        assertEquals("true",js(enclosed))
        shot("derivation-step-focus")
        tap("close")
        assertEquals("false",js("document.getElementById('focus').open"))
        val b=JSONArray(js("[innerHeight,document.documentElement.scrollHeight]"))
        assertTrue("long reader height", b.getDouble(1) > b.getDouble(0)*5)
        coords("section-01")
        waitStill("scrollY")
        val oldScroll = js("scrollY").toDouble()
        val pageFrom=screenPoint("section-01",.65,.83)
        val pageTo=screenPoint("section-01",.65,.23)
        swipe(pageFrom,pageTo)
        assertTrue("actual swiping moves reader independently of positioning",js("scrollY").toDouble() > oldScroll+30)
        waitStill("scrollY")
        assertEquals("true",js("(() => {const e=document.getElementById('tallEquation'); return e.scrollHeight > e.clientHeight+200;})()"))
        assertEquals("true",js("document.querySelectorAll('#tallEquation .katex-mathml mtable mtr').length === 64"))
        js("document.getElementById('tallEquation').scrollIntoView({block:'center',inline:'nearest',behavior:'instant'})")
        waitStill("scrollY")
        val tallScroll = "document.getElementById('tallEquation').scrollTop"
        val tallLeft = js(tallScroll).toDouble()
        val tallPage = js("scrollY").toDouble()
        swipe(screenPoint("tallEquation",.18,.89),screenPoint("tallEquation",.18,.12))
        Log.i("KnowledgeS04","TEST_ONLY tall profile=$profile pageBefore=$tallPage scrollBefore=$tallLeft observed=" +
            js("[scrollY," + tallScroll + ",runtime.tallDown,runtime.tallMoves]"))
        assertTrue("native swipe starts within the intended formula",js("runtime.tallDown").toInt()>0)
        until("nested tall equation must respond to native vertical swipe") { js(tallScroll).toDouble() > tallLeft+20 }
        assertEquals("math owns its vertical gesture, outer reader stays put",tallPage,js("scrollY").toDouble(),12.0)
        shot("tall-math-scroll")
        // Independent tail geometry: no content replacement after the native gesture.
        assertEquals("true",js("(() => {const e=document.getElementById('tallEquation');e.scrollTop=e.scrollHeight;return e.scrollTop+e.clientHeight>=e.scrollHeight-2 && e.querySelector('.katex-html').textContent.includes('64');})()"))
        shot("tall-math-tail")
        js("scrollTo(0, document.documentElement.scrollHeight)")
        assertEquals("true",js("(() => {const r=document.querySelector('#lastEquation .katex-html').getBoundingClientRect();return r.top >= 0 && r.bottom < innerHeight;})()"))
        val longMax=js("(() => {const e=document.getElementById('lastEquation');return e.scrollWidth-e.clientWidth;})()").toDouble()
        if (longMax>4.0) {
            waitStill("scrollY")
            val baseY=js("scrollY").toDouble()
            val scrollLeft="document.getElementById('lastEquation').scrollLeft"
            val expectedStart=js(scrollLeft).toDouble()
            for(i in 1..6){
                if(js(scrollLeft).toDouble()>=longMax-2.0)break
                swipe(screenPoint("lastEquation",.84,.57),screenPoint("lastEquation",.14,.57))
            }
            val end=js(scrollLeft).toDouble()
            Log.i("KnowledgeS04","TEST_ONLY long horizontal profile=$profile start=$expectedStart end=$end max=$longMax")
            assertTrue("native gesture must reveal the right edge of a long equation",end > expectedStart && end>=longMax-2.0)
            assertEquals("horizontal formula gesture must not move the outer article vertically",baseY,js("scrollY").toDouble(),10.0)
        } else {
            Log.i("KnowledgeS04","TEST_ONLY long horizontal profile=$profile fitted max=$longMax")
        }
        shot("tail-long-equation-right")
        val plainNote="fixture note " + 36.toChar() + "x^2+y^2=r^2" + 36.toChar()
        val value=JSONObject.quote(plainNote)
        js("(() => { const n=document.getElementById('note'); n.value=$value;n.dispatchEvent(new Event('input'));return true;})()")
        assertEquals("true",js("Boolean(document.querySelector('#notePreview .katex-html'))"))
        tap("save")
        assertEquals("\"已保存\"",js("document.getElementById('status').textContent"))
        shot("long-tail-note")
        tap("backToCatalog"); openReader(1)
        assertEquals(plainNote,stringJs("document.getElementById('note').value"))
        tap("theme")
        assertEquals("true",js("document.body.classList.contains('dark')"))
        shot("reader-dark")
        Log.i("KnowledgeS04","TEST_ONLY complete long sections 54, " + js("[innerWidth,document.documentElement.scrollHeight]"))
    }
}
