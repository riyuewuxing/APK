package org.example.readerfigureprobe
import com.physicsmap.app.data.content.ReaderBlockDecoder
import com.physicsmap.app.domain.model.KnowledgeContentBlock
import com.physicsmap.app.domain.model.ReaderBlock
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.Assert.assertTrue
import org.junit.Test

class RendererContractProjectionTest {
    private fun decode(s: String, caption: String): ReaderBlock {
        val payload = buildJsonObject {
            put("svg",s);put("title","TEST_ONLY");put("caption",caption)
            put("alt_text","Test shape");put("aspect_ratio",1.0)
        }.toString()
        return ReaderBlockDecoder.decode(listOf(KnowledgeContentBlock("test/figure","test","FIGURE",0,payload,1))).single()
    }
    @Test fun nativeFigureContractAllowsNeutralGeometry() {
        assertTrue(decode("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="8"/></svg>""","Test caption") is ReaderBlock.Figure)
    }
    @Test fun nativeFigureRequiresCaption() {
        assertTrue(decode("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="8"/></svg>""","") is ReaderBlock.Unknown)
    }
}
