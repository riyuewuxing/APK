package org.example.readerfigureprobe

import android.content.ContentValues
import android.graphics.Bitmap
import android.provider.MediaStore
import android.os.SystemClock
import android.util.Log
import android.view.InputDevice
import android.view.MotionEvent
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.fillMaxSize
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
        rule.setContent {
            AndroidView(modifier = Modifier.fillMaxSize(), factory = { context ->
                WebView(context).also { view ->
                    web = view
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
        for(i in 1..10){SystemClock.sleep(25);motion(d,MotionEvent.ACTION_MOVE,pair(18f+4*i))}
        motion(d,MotionEvent.ACTION_POINTER_UP or (1 shl MotionEvent.ACTION_POINTER_INDEX_SHIFT),pair(58f))
        motion(d,MotionEvent.ACTION_UP,listOf(pair(58f)[0]))
        SystemClock.sleep(120)
    }
    private fun shot(name: String) {
        js("document.fonts.status")
        SystemClock.sleep(210)
        val bitmap = checkNotNull(inst.uiAutomation.takeScreenshot())
        val r = inst.targetContext.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME,"$profile-$name.png")
            put(MediaStore.MediaColumns.MIME_TYPE,"image/png")
            put(MediaStore.MediaColumns.RELATIVE_PATH,"Download/knowledge_s04_fixture")
        }
        val u = checkNotNull(r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values))
        try { checkNotNull(r.openOutputStream(u)).use { check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)) } } finally { bitmap.recycle() }
    }
    private fun open(i: Int) {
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
        shot("18-catalog")
        for (i in 1..18) {
            open(i)
            assertEquals("true",js("Boolean(document.querySelector('#firstEquation .katex-html'))"))
            tap("backToCatalog")
            assertEquals("home",stringJs("runtime.route"))
        }
    }

    @Test fun viewportLongReaderFormulaAndSessionNote() {
        start()
        open(1)
        assertEquals("true",js("document.documentElement.scrollWidth <= innerWidth + 2"))
        assertEquals("54",js("document.querySelectorAll('article[id^=section]').length"))
        assertEquals("false",js("document.getElementById('derive').open"))
        tap("deriveToggle")
        assertEquals("true",js("document.getElementById('derive').open && !!document.querySelector('#derivationMath .katex-html')"))
        shot("expanded-equation")
        tap("openFocus")
        assertEquals("true",js("document.getElementById('focus').open"))
        val p = coords("stage")
        pinch(p.first,p.second)
        until("zoom via actual pointers") { js("runtime.scale > 1.15") == "true" }
        val before = js("runtime.x").toDouble()
        swipe(p,Pair(p.first+52,p.second+15))
        assertTrue("pan must move rendered stage",js("runtime.x").toDouble() > before + 5)
        shot("pinched-and-panned")
        tap("wrap")
        assertEquals("false",js("runtime.wrapped"))
        assertEquals("true",js("document.querySelector('#moving .katex-html').getBoundingClientRect().width > 0"))
        tap("reset")
        assertEquals("true",js("runtime.scale === 1 && runtime.x === 0 && runtime.y === 0"))
        tap("close")
        assertEquals("false",js("document.getElementById('focus').open"))
        val b=JSONArray(js("[scrollY,innerHeight,document.documentElement.scrollHeight]"))
        assertTrue("long reader height", b.getDouble(2) > b.getDouble(1)*5)
        val sc=coords("section-01")
        swipe(Pair(sc.first,sc.second+45),Pair(sc.first,sc.second-135))
        assertTrue("actual swiping moves reader",js("scrollY").toDouble() > b.getDouble(0)+35)
        assertEquals("true",js("(() => {const e=document.getElementById('tallEquation'); return e.scrollHeight > e.clientHeight+200;})()"))
        js("document.getElementById('tallHeading').scrollIntoView({block:'start'})")
        val tall=coords("tallEquation")
        swipe(Pair(tall.first,tall.second+60),Pair(tall.first,tall.second-65))
        until("nested tall equation must respond to native vertical swipe") {
            js("document.getElementById('tallEquation').scrollTop > 20") == "true"
        }
        shot("tall-math-scroll")
        js("scrollTo(0, document.documentElement.scrollHeight)")
        assertEquals("true",js("document.querySelector('#lastEquation .katex-html').getBoundingClientRect().top < innerHeight"))
        val plainNote="fixture note " + '
        js("(() => { const n=document.getElementById('note'); n.value=$value;n.dispatchEvent(new Event('input'));return true;})()")
        assertEquals("true",js("Boolean(document.querySelector('#notePreview .katex-html'))"))
        tap("save")
        assertEquals("\"已保存\"",js("document.getElementById('status').textContent"))
        shot("long-tail-note")
        tap("backToCatalog"); open(1)
        assertEquals(plainNote,stringJs("document.getElementById('note').value"))
        tap("theme")
        assertEquals("true",js("document.body.classList.contains('dark')"))
        shot("reader-dark")
        Log.i("KnowledgeS04","TEST_ONLY complete long sections 54, " + js("[innerWidth,document.documentElement.scrollHeight]"))
    }
}
 + "x^2+y^2=r^2" + '
        js("(() => { const n=document.getElementById('note'); n.value=$value;n.dispatchEvent(new Event('input'));return true;})()")
        assertEquals("true",js("Boolean(document.querySelector('#notePreview .katex-html'))"))
        tap("save")
        assertEquals("\"已保存\"",js("document.getElementById('status').textContent"))
        shot("long-tail-note")
        tap("backToCatalog"); open(1)
        assertEquals(value,js("document.getElementById('note').value"))
        tap("theme")
        assertEquals("true",js("document.body.classList.contains('dark')"))
        shot("reader-dark")
        Log.i("KnowledgeS04","TEST_ONLY complete long sections 54, " + js("[innerWidth,document.documentElement.scrollHeight]"))
    }
}

        val value=JSONObject.quote(plainNote)
        js("(() => { const n=document.getElementById('note'); n.value=$value;n.dispatchEvent(new Event('input'));return true;})()")
        assertEquals("true",js("Boolean(document.querySelector('#notePreview .katex-html'))"))
        tap("save")
        assertEquals("\"已保存\"",js("document.getElementById('status').textContent"))
        shot("long-tail-note")
        tap("backToCatalog"); open(1)
        assertEquals(value,js("document.getElementById('note').value"))
        tap("theme")
        assertEquals("true",js("document.body.classList.contains('dark')"))
        shot("reader-dark")
        Log.i("KnowledgeS04","TEST_ONLY complete long sections 54, " + js("[innerWidth,document.documentElement.scrollHeight]"))
    }
}
