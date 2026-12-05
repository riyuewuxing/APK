package org.example.readerfigureprobe

import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.provider.MediaStore
import android.view.View
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.physicsmap.app.data.content.FigureSvgSafety
import com.physicsmap.app.presentation.ui.components.NativeSvgCanvasView
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicReference
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** Original public neutral formulas. No Reader pack or private content. */
@RunWith(AndroidJUnit4::class)
class NeutralMathGlyphProbeTest {
    private fun sha(b: ByteArray): String = MessageDigest.getInstance("SHA-256")
        .digest(b).joinToString("") { "%02x".format(it.toInt() and 255) }

    @Test fun capturePairedGlyphs() {
        val inst=InstrumentationRegistry.getInstrumentation()
        val ctx=inst.targetContext
        val raw=inst.context.assets.open("neutral_math_fixtures.json").use { it.readBytes() }
        val fixtures=JSONObject(String(raw,Charsets.UTF_8))
        check(fixtures.getString("version")=="3.2.2")
        val rows=fixtures.getJSONArray("rows")
        check(rows.length()==19)
        val dir=File(ctx.cacheDir,"neutral_math_glyphs")
        check(dir.mkdirs() || dir.isDirectory)
        check(dir.listFiles()?.isEmpty()==true)
        val proofs=JSONArray()
        var passed=0
        for(i in 0 until rows.length()) {
            val row=rows.getJSONObject(i)
            val id=row.getString("id")
            check(id.matches(Regex("[a-z0-9-]+")))
            for(variant in listOf("zero","none")) for(w in listOf(216,360))
                for(theme in listOf("light","dark")) {
                    val h=w/3
                    val ink=if(theme=="light") "#000000" else "#FFFFFF"
                    val bg=if(theme=="light") Color.WHITE else Color.BLACK
                    val svg=row.getString(variant)
                    val stem="${id}_${w}_${theme}_${variant}"
                    val proof=JSONObject().put("stem",stem).put("width",w).put("height",h)
                        .put("ink",ink).put("sourceSha256",sha(svg.toByteArray(Charsets.UTF_8)))
                    proofs.put(proof)
                    var bmp: Bitmap?=null
                    try {
                        check(proof.getString("sourceSha256")==row.getString(variant+"Sha256"))
                        check(FigureSvgSafety.isSafe(svg))
                        val bitmap=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
                        bmp=bitmap
                        bitmap.eraseColor(bg)
                        val error=AtomicReference<Throwable?>()
                        inst.runOnMainSync {
                            try {
                                val view=NativeSvgCanvasView(ctx)
                                view.setDocument(svg,ink)
                                check(view.documentReady)
                                val field=view.javaClass.getDeclaredField("sourceKey").apply { isAccessible=true }
                                val key=checkNotNull(field.get(view) as? Pair<*,*>)
                                check(key.first==svg && key.second==ink)
                                view.measure(View.MeasureSpec.makeMeasureSpec(w,View.MeasureSpec.EXACTLY),
                                    View.MeasureSpec.makeMeasureSpec(h,View.MeasureSpec.EXACTLY))
                                view.layout(0,0,w,h)
                                view.draw(Canvas(bitmap))
                                check(view.documentReady)
                            } catch(t:Throwable) { error.set(t) }
                        }
                        error.get()?.let { throw AssertionError(stem,it) }
                        val image=File(dir,stem+".png")
                        image.outputStream().use { check(bitmap.compress(Bitmap.CompressFormat.PNG,100,it)) }
                        proof.put("pngSha256",sha(image.readBytes())).put("actualViewSourceBound",true)
                        passed++
                    } catch(t:Throwable) {
                        proof.put("error",t.javaClass.simpleName)
                    } finally { bmp?.recycle() }
                }
        }
        File(dir,"device_manifest.json").writeText(JSONObject().put("assetSha256",sha(raw))
            .put("api",android.os.Build.VERSION.SDK_INT).put("records",proofs).put("captures",passed).toString())
        val archive=File(ctx.cacheDir,"neutral-math-glyphs.zip")
        ZipOutputStream(archive.outputStream()).use { zip ->
            requireNotNull(dir.listFiles()).sortedBy { it.name }.forEach { f ->
                check(f.isFile)
                zip.putNextEntry(ZipEntry(f.name))
                f.inputStream().use { it.copyTo(zip) }
                zip.closeEntry()
            }
        }
        val values=ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME,"neutral-math-glyphs.zip")
            put(MediaStore.MediaColumns.MIME_TYPE,"application/zip")
            put(MediaStore.MediaColumns.RELATIVE_PATH,"Download/knowledge_math_glyph_probe")
            put(MediaStore.MediaColumns.IS_PENDING,1)
        }
        val resolver=ctx.contentResolver
        val uri=checkNotNull(resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,values))
        try {
            resolver.openOutputStream(uri,"w").use { out ->
                checkNotNull(out)
                archive.inputStream().use { check(it.copyTo(out)==archive.length()) }
            }
            val done=ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING,0) }
            check(resolver.update(uri,done,null,null)==1)
            resolver.openInputStream(uri).use { stream ->
                checkNotNull(stream)
                check(stream.readBytes().contentEquals(archive.readBytes()))
            }
        } catch(t:Throwable) { resolver.delete(uri,null,null);throw t }
        android.util.Log.i("NeutralMathGlyphProbe","Captured $passed/152; published ZIP bytes=${archive.length()}")
        assertEquals(152,passed)
    }
}
