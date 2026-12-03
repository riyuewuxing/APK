package com.physicsmap.app.data.content

import org.w3c.dom.Element
import org.w3c.dom.Node
import org.xml.sax.InputSource
import org.xml.sax.SAXException
import javax.xml.parsers.ParserConfigurationException
import java.io.StringReader
import java.util.ArrayDeque
import javax.xml.XMLConstants
import javax.xml.parsers.DocumentBuilderFactory

/** Runtime guard for SVGs that may have bypassed the authoring/compiler path. */
internal object FigureSvgSafety {
    private val viewBoxAttribute = Regex("""\bviewBox\s*=""")
    private val eventAttribute = Regex("""(?i)^on[a-z]+$""")
    private val javascriptOrHtmlData = Regex("""(?i)javascript\s*:|data\s*:\s*text/html""")
    private val cssUrl = Regex("""(?i)url\(\s*(['\"]?)(.*?)\1\s*\)""")
    private val forbiddenMarkup = Regex("""(?i)<!\s*(?:DOCTYPE|ENTITY)|@import""")
    // Android DOM may silently accept undefined named entities, unlike desktop JAXP.
    // Only predefined XML entities and valid numeric XML 1.0 code points are accepted.
    private val entityReference = Regex("""&(?:amp|lt|gt|quot|apos|#[0-9]+|#x[0-9A-Fa-f]+);""")

    private val staticElements = setOf(
        "svg", "g", "defs", "marker", "clipPath", "linearGradient", "radialGradient", "stop",
        "path", "line", "rect", "circle", "ellipse", "polyline", "polygon", "text", "tspan",
        "title", "desc", "symbol", "use", "image"
    )

    fun isSafe(svg: String): Boolean = rejectionReason(svg) == null

    fun rejectionReason(svg: String): String? {
        val source = svg.trim()
        if (!source.startsWith("<svg") || !source.endsWith("</svg>")) return "SVG root delimiters are missing"
        if (!viewBoxAttribute.containsMatchIn(source)) return "viewBox is missing"
        if (forbiddenMarkup.containsMatchIn(source)) return "document declarations or CSS imports are forbidden"
        if (source.contains("<?")) return "XML processing instructions are forbidden"
        if (!validEntityReferences(source)) return "invalid XML entity reference"
        if (javascriptOrHtmlData.containsMatchIn(source)) return "executable URL scheme is forbidden"
        if (Regex("""(?i)<\s*(?:script|foreignObject)\b|\bon[a-z]+\s*=""").containsMatchIn(source)) {
            return "active SVG markup or inline event handler is forbidden"
        }
        for (match in cssUrl.findAll(source)) {
            val target = match.groupValues[2].trim()
            if (target.isNotEmpty() && !target.startsWith("#")) return "external CSS resource is forbidden"
        }

        val document = try {
            val factory = DocumentBuilderFactory.newInstance().apply {
                isNamespaceAware = true
                isExpandEntityReferences = false
                // Android's DOM factory does not implement every JAXP switch. The
                // declaration ban above and rejecting resolver below are mandatory
                // on every platform; these factory features are additional defense.
                try {
                    isXIncludeAware = false
                } catch (_: UnsupportedOperationException) {
                    // XInclude elements are forbidden by the static namespace/element guard.
                }
                optionalFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true)
                optionalFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
                optionalFeature("http://xml.org/sax/features/external-general-entities", false)
                optionalFeature("http://xml.org/sax/features/external-parameter-entities", false)
            }
            val builder = factory.newDocumentBuilder().apply {
                setEntityResolver { _, _ -> throw SAXException("External XML resolution forbidden") }
            }
            builder.parse(InputSource(StringReader(source)))
        } catch (error: Exception) {
            return "SVG XML parsing failed: ${error.javaClass.simpleName}"
        }

        if (document.doctype != null) return "document declarations are forbidden"
        val root = document.documentElement ?: return "SVG root element is missing"
        if (localName(root) != "svg") return "root element is not svg"
        if (!root.hasAttribute("viewBox")) return "root SVG element has no viewBox"

        val stack = ArrayDeque<Element>()
        stack.addLast(root)
        while (stack.isNotEmpty()) {
            val element = stack.removeLast()
            val elementName = localName(element)
            if (element.namespaceURI != null && element.namespaceURI != "http://www.w3.org/2000/svg") {
                return "foreign SVG namespace is forbidden"
            }
            if (elementName !in staticElements) return "unsupported SVG element <$elementName>"
            val attributes = element.attributes
            for (index in 0 until attributes.length) {
                val attribute = attributes.item(index)
                val attributeName = (attribute.localName ?: attribute.nodeName.substringAfter(':')).lowercase()
                val value = attribute.nodeValue.orEmpty().trim()
                if (eventAttribute.matches(attributeName)) return "inline event handler is forbidden"
                if ((attributeName == "href" || attributeName == "src") && value.isNotEmpty() && !value.startsWith("#")) {
                    return "external SVG resource is forbidden"
                }
                if (javascriptOrHtmlData.containsMatchIn(value)) return "executable URL scheme is forbidden"
                if (forbiddenMarkup.containsMatchIn(value)) return "document declarations or CSS imports are forbidden"
                for (match in cssUrl.findAll(value)) {
                    val target = match.groupValues[2].trim()
                    if (target.isNotEmpty() && !target.startsWith("#")) return "external CSS resource is forbidden"
                }
                if (attributeName == "style" && Regex("""(?i)https?://|//""").containsMatchIn(value)) {
                    return "external CSS resource is forbidden"
                }
            }

            var child = element.firstChild
            while (child != null) {
                if (child.nodeType == Node.ELEMENT_NODE) stack.addLast(child as Element)
                child = child.nextSibling
            }
        }
        return null
    }

    private fun validEntityReferences(source: String): Boolean {
        var offset = source.indexOf('&')
        while (offset >= 0) {
            val match = entityReference.find(source, offset) ?: return false
            if (match.range.first != offset) return false
            val raw = match.value
            if (raw.startsWith("&#")) {
                val number = if (raw.startsWith("&#x")) {
                    raw.substring(3, raw.length - 1).toIntOrNull(16)
                } else {
                    raw.substring(2, raw.length - 1).toIntOrNull()
                } ?: return false
                if (!(number == 0x9 || number == 0xA || number == 0xD ||
                        number in 0x20..0xD7FF || number in 0xE000..0xFFFD ||
                        number in 0x10000..0x10FFFF)) return false
            }
            offset = source.indexOf('&', match.range.last + 1)
        }
        return true
    }

    private fun DocumentBuilderFactory.optionalFeature(name: String, value: Boolean) {
        try {
            setFeature(name, value)
        } catch (_: ParserConfigurationException) {
            // Android does not support every JAXP feature. Mandatory independent
            // declaration, namespace and resource guards still apply.
        } catch (_: UnsupportedOperationException) {
            // Same independent protections; never catch general parse failures.
        }
    }

    private fun localName(element: Element): String =
        element.localName ?: element.tagName.substringAfter(':')
}
