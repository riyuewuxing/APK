package com.physicsmap.app.data.content

import org.junit.Assert.assertNull
import org.junit.Assert.assertNotNull
import org.junit.Test
import org.junit.runner.RunWith
import androidx.test.ext.junit.runners.AndroidJUnit4

@RunWith(AndroidJUnit4::class)
class FigureSvgSafetyAndroidTest {
    private val prefix = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 640 360\">"
    private fun svg(body: String) = prefix + body + "</svg>"

    @Test fun validStaticFigures() {
        listOf(
            svg("<path d=\"M0 0L20 10\" stroke=\"currentColor\"/>"),
            svg("<defs><marker id=\"m\"><path d=\"M0 0L1 1\"/></marker></defs><line marker-end=\"url(#m)\"/>"),
            svg("<text>角度 &lt; 90° &amp; x</text>"),
            svg("<text>&#65; &#x1F600; &apos; &quot; &gt;</text>"),
            "<svg viewBox=\"0 0 20 10\"><path/></svg>"
        ).forEach { assertNull(it, FigureSvgSafety.rejectionReason(it)) }
    }

    @Test fun dangerousOrInvalidFiguresStayRejected() {
        listOf(
            svg("<!DOCTYPE a [<!ENTITY e SYSTEM 'file:///etc/passwd'>]><text>&e;</text>"),
            svg("<text>&undefined;</text>"),
            svg("<text>&#0;</text>"),
            svg("<text>&#xD800;</text>"),
            svg("<text>&#x110000;</text>"),
            svg("<text>bad & raw</text>"),
            svg("<?probe external?>"),
            svg("<script>alert(1)</script>"),
            svg("<path onload=\"alert(1)\"/>"),
            svg("<foreignObject><div/></foreignObject>"),
            svg("<image href=\"https://example.invalid/a.svg\"/>"),
            svg("<use xmlns:xlink=\"http://www.w3.org/1999/xlink\" xlink:href=\"https://example.invalid/a.svg\"/>"),
            svg("<path fill=\"url(https://example.invalid/a)\"/>"),
            svg("<path fill=\"u&#114;l(https://example.invalid/a)\"/>"),
            svg("<path style=\"fill:&#117;rl(https://example.invalid/a)\"/>"),
            svg("<g xmlns=\"http://www.w3.org/2001/XInclude\"/>"),
            svg("<xi:include xmlns:xi=\"http://www.w3.org/2001/XInclude\" href=\"file:///etc/passwd\"/>"),
            svg("<path>"),
            "<svg><path/></svg>"
        ).let { cases ->
            val accepted = cases.filter { FigureSvgSafety.rejectionReason(it) == null }
            org.junit.Assert.assertTrue("Unsafe accepted: ${accepted.joinToString()}", accepted.isEmpty())
        }
    }
}
