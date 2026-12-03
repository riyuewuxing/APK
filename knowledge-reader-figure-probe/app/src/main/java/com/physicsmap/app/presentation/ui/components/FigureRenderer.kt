package com.physicsmap.app.presentation.ui.components

import android.content.Context
import android.graphics.Color as AndroidColor
import android.view.MotionEvent
import android.util.Base64
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.material3.Text
import com.physicsmap.app.domain.model.ReaderBlock
import com.physicsmap.app.presentation.ui.appearance.LocalKnowledgeTokens
import com.physicsmap.app.presentation.ui.designsystem.PhysicsTypography

/**
 * Renders only validated, inline SVG; surrounding card title and caption stay in Compose text.
 * AndroidView lifecycle and Compose/View interop follow
 * https://developer.android.com/reference/kotlin/androidx/compose/ui/viewinterop/AndroidView.composable.
 */
@Composable
internal fun FigureRenderer(block: ReaderBlock.Figure, modifier: Modifier = Modifier) {
    val tokens = LocalKnowledgeTokens.current
    val document = remember(block.svg, tokens.formulaInkHex, tokens.primaryAccent, tokens.inkMuted) {
        figureDocument(
            svg = block.svg,
            ink = tokens.formulaInkHex,
            accent = tokens.primaryAccent.toCssHex(),
            muted = tokens.inkMuted.toCssHex()
        )
    }
    // A document/theme change gets its own view and completion state. A callback from the
    // previous page must never clear (or leave stuck) the current document's placeholder.
    val viewHolder = remember(document) { FigureWebViewHolder() }
    var pageLoaded by remember(document) { mutableStateOf(false) }

    Column(modifier = modifier.fillMaxWidth().widthIn(max = 720.dp)) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .aspectRatio(block.aspectRatio?.takeIf { it.isFinite() && it > 0f } ?: (16f / 9f))
        ) {
            if (!pageLoaded) {
                FigurePlaceholder(Modifier.fillMaxSize().clip(RoundedCornerShape(12.dp)))
            }
            key(document) {
                AndroidView(
                    factory = { context ->
                        FigureWebView(context, onPageLoaded = { pageLoaded = true })
                            .also { viewHolder.view = it }
                    },
                    modifier = Modifier
                        .fillMaxSize()
                        .clip(RoundedCornerShape(12.dp))
                        .semantics { contentDescription = block.altText },
                    update = { webView ->
                        webView.contentDescription = block.altText
                        if (webView.tag != document) {
                            webView.tag = document
                            // Use an explicit, opaque UTF-8 data document; avoid about:blank/base-URL
                            // interpretation of raw HTML containing SVG color hashes and Unicode.
                            val encoded = Base64.encodeToString(document.toByteArray(Charsets.UTF_8), Base64.NO_WRAP)
                            webView.loadData(encoded, "text/html", "base64")
                        }
                    }
                )
            }
        }
        Text(block.caption, style = PhysicsTypography.Supporting, color = tokens.inkSecondary)
    }

    DisposableEffect(viewHolder) {
        onDispose {
            viewHolder.view?.let { webView ->
                webView.stopLoading()
                webView.removeAllViews()
                webView.destroy()
            }
            viewHolder.view = null
        }
    }
}

private class FigureWebViewHolder {
    var view: FigureWebView? = null
}

/** Static content does not consume gestures, so the enclosing Compose LazyColumn can scroll. */
private class FigureWebView(context: Context, private val onPageLoaded: () -> Unit) : WebView(context) {
    init {
        setBackgroundColor(AndroidColor.TRANSPARENT)
        isVerticalScrollBarEnabled = false
        isHorizontalScrollBarEnabled = false
        overScrollMode = OVER_SCROLL_NEVER
        settings.apply {
            javaScriptEnabled = false
            allowFileAccess = false
            allowContentAccess = false
            blockNetworkLoads = true
            loadsImagesAutomatically = false
            domStorageEnabled = false
            databaseEnabled = false
            javaScriptCanOpenWindowsAutomatically = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
        }
        webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean = true

            override fun onPageFinished(view: WebView?, url: String?) {
                // onPageFinished alone does not guarantee the next draw includes the SVG.
                view?.postVisualStateCallback(0L, object : WebView.VisualStateCallback() {
                    override fun onComplete(requestId: Long) {
                        onPageLoaded()
                    }
                })
            }
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        parent?.requestDisallowInterceptTouchEvent(false)
        return false
    }
}

@Composable
private fun FigurePlaceholder(modifier: Modifier) {
    val tokens = LocalKnowledgeTokens.current
    Box(
        modifier = modifier.background(tokens.formulaStage.copy(alpha = 0.52f)),
        contentAlignment = Alignment.Center
    ) {
        Canvas(Modifier.fillMaxSize().padding(18.dp)) {
            val muted = tokens.inkMuted.copy(alpha = 0.62f)
            val accent = tokens.primaryAccent
            val stroke = 2.dp.toPx()
            drawLine(muted, Offset(size.width * .12f, size.height * .82f), Offset(size.width * .9f, size.height * .82f), stroke)
            drawLine(muted, Offset(size.width * .18f, size.height * .9f), Offset(size.width * .18f, size.height * .12f), stroke)
            val path = Path().apply {
                moveTo(size.width * .2f, size.height * .7f)
                cubicTo(size.width * .35f, size.height * .68f, size.width * .45f, size.height * .3f, size.width * .58f, size.height * .42f)
                cubicTo(size.width * .72f, size.height * .55f, size.width * .78f, size.height * .24f, size.width * .88f, size.height * .22f)
            }
            drawPath(path, accent, style = Stroke(width = 3.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round))
            drawCircle(accent, radius = 4.dp.toPx(), center = Offset(size.width * .58f, size.height * .42f))
        }
        Text(
            text = "矢量图加载中",
            modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp),
            style = PhysicsTypography.Micro,
            color = tokens.inkMuted
        )
    }
}

private fun figureDocument(svg: String, ink: String, accent: String, muted: String): String = """
    <!doctype html>
    <html><head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
      <style>
        html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: transparent; }
        body { color: $ink; --ink: $ink; --accent: $accent; --muted: $muted; }
        svg { display: block; width: 100%; height: 100%; color: var(--ink); }
        text { font-family: sans-serif; }
      </style>
    </head><body>$svg</body></html>
""".trimIndent()

private fun androidx.compose.ui.graphics.Color.toCssHex(): String =
    "#%06X".format((red * 255).toInt() shl 16 or ((green * 255).toInt() shl 8) or (blue * 255).toInt())
