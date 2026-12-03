package com.physicsmap.app.presentation.ui.components

import android.content.Context
import android.graphics.Canvas
import android.graphics.RectF
import android.view.View
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.caverock.androidsvg.SVG
import com.caverock.androidsvg.RenderOptions
import com.physicsmap.app.data.content.FigureSvgSafety
import com.physicsmap.app.domain.model.ReaderBlock
import com.physicsmap.app.presentation.ui.appearance.LocalKnowledgeTokens
import com.physicsmap.app.presentation.ui.designsystem.PhysicsTypography

/** Native renderer candidate: never loads a URL, runs scripts, or resolves external content. */
internal class NativeSvgCanvasView(context: Context) : View(context) {
    private var svg: SVG? = null
    private var ink = "#000000"
    private var sourceKey: Pair<String, String>? = null
    init { setLayerType(LAYER_TYPE_SOFTWARE, null) }
    fun setDocument(source: String, inkColor: String) {
        val key = source to inkColor
        if (sourceKey == key) return
        sourceKey = key
        ink = inkColor
        svg = if (source.length <= 1_000_000 && FigureSvgSafety.isSafe(source))
            runCatching { SVG.getFromString(source) }.getOrNull()
        else null
        invalidate()
    }
    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val parsed = svg ?: return
        if (width <= 0 || height <= 0) return
        // RenderOptions CSS establishes the inherited currentColor without mutating source SVG.
        val options = RenderOptions.create().css("svg { color: $ink; } text { font-family: sans-serif; }")
            .viewPort(0f, 0f, width.toFloat(), height.toFloat())
        parsed.renderToCanvas(canvas, options)
    }
}

@Composable
internal fun NativeSvgFigureCandidate(block: ReaderBlock.Figure, modifier: Modifier = Modifier) {
    val tokens = LocalKnowledgeTokens.current
    Column(modifier.fillMaxWidth().widthIn(max = 720.dp)) {
        Box(Modifier.fillMaxWidth().aspectRatio(block.aspectRatio?.takeIf { it.isFinite() && it > 0f } ?: 16f / 9f)) {
            AndroidView(
                factory = { NativeSvgCanvasView(it) },
                update = { it.setDocument(block.svg, tokens.formulaInkHex); it.contentDescription = block.altText },
                modifier = Modifier.fillMaxSize().testTag("native_svg_candidate").semantics { contentDescription = block.altText }
            )
        }
        Text(block.caption, style = PhysicsTypography.Supporting, color = tokens.inkSecondary)
    }
}
