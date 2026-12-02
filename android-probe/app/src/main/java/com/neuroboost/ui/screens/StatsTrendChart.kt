package com.neuroboost.ui.screens

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.neuroboost.data.TrendPoint
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun StatsTrendChart(
    points: List<TrendPoint>,
    lineColor: Color,
    indicatorType: Int, // 0: 分数/指数, 1: 正确率, 2: 反应时
    modifier: Modifier = Modifier
) {
    if (points.isEmpty()) {
        Box(
            modifier = modifier
                .fillMaxWidth()
                .height(200.dp)
                .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(16.dp)),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = "暂无充足历史数据，多参与训练后即可生成趋势图",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurface.copy(alpha = 0.4f)
            )
        }
        return
    }

    val values = points.map { it.value?.toFloat() }
    val nonNullValues = values.filterNotNull()
    val minVal = 0f
    val maxVal = when (indicatorType) {
        0 -> nonNullValues.maxOrNull()?.coerceAtLeast(100f) ?: 100f
        1 -> 1.0f
        else -> nonNullValues.maxOrNull()?.coerceAtLeast(1000f) ?: 1000f
    }

    val onSurfaceColor = MaterialTheme.colorScheme.onSurface
    val labelColorArgb = onSurfaceColor.copy(alpha = 0.4f).toArgb()

    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(220.dp)
            .background(MaterialTheme.colorScheme.surface, RoundedCornerShape(20.dp))
            .padding(16.dp)
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(180.dp)
        ) {
            val canvasWidth = size.width
            val canvasHeight = size.height

            val paddingLeft = 100f
            val paddingBottom = 60f
            val paddingTop = 30f
            val paddingRight = 30f

            val chartWidth = canvasWidth - paddingLeft - paddingRight
            val chartHeight = canvasHeight - paddingTop - paddingBottom

            // Draw Y-Axis Gridlines & Labels
            val paint = Paint().apply {
                color = labelColorArgb
                textSize = 24f
                textAlign = Paint.Align.RIGHT
                isAntiAlias = true
            }

            val gridSteps = 4
            for (i in 0..gridSteps) {
                val ratio = i.toFloat() / gridSteps
                val yVal = minVal + (maxVal - minVal) * ratio
                val yPos = canvasHeight - paddingBottom - (ratio * chartHeight)
                
                // Draw gridline
                drawLine(
                    color = onSurfaceColor.copy(alpha = 0.05f),
                    start = androidx.compose.ui.geometry.Offset(paddingLeft, yPos),
                    end = androidx.compose.ui.geometry.Offset(canvasWidth - paddingRight, yPos),
                    strokeWidth = 2f
                )
                
                val yLabel = when (indicatorType) {
                    0 -> String.format(Locale.getDefault(), "%.0f", yVal)
                    1 -> String.format(Locale.getDefault(), "%.0f%%", yVal * 100f)
                    else -> String.format(Locale.getDefault(), "%.0f ms", yVal)
                }

                // Draw label
                drawContext.canvas.nativeCanvas.drawText(
                    yLabel,
                    paddingLeft - 15f,
                    yPos + 8f,
                    paint
                )
            }

            // Draw X-Axis labels
            val xPaint = Paint().apply {
                color = labelColorArgb
                textSize = 22f
                textAlign = Paint.Align.CENTER
                isAntiAlias = true
            }

            val stepX = chartWidth / (points.size - 1).coerceAtLeast(1).toFloat()

            // 1. Draw Broken Line Path
            var isDrawingLine = false
            val path = Path()
            values.forEachIndexed { index, valForDay ->
                val x = paddingLeft + index * stepX
                if (valForDay != null) {
                    val yRatio = (valForDay - minVal) / (maxVal - minVal)
                    val y = canvasHeight - paddingBottom - (yRatio * chartHeight)
                    if (!isDrawingLine || points[index].breakBefore) {
                        path.moveTo(x, y)
                        isDrawingLine = true
                    } else {
                        path.lineTo(x, y)
                    }
                } else {
                    isDrawingLine = false
                }
            }
            drawPath(
                path = path,
                color = lineColor,
                style = Stroke(width = 6f)
            )

            // 2. Draw Dots and X-Axis Labels
            values.forEachIndexed { index, valForDay ->
                val x = paddingLeft + index * stepX

                if (valForDay != null) {
                    val yRatio = (valForDay - minVal) / (maxVal - minVal)
                    val y = canvasHeight - paddingBottom - (yRatio * chartHeight)

                    // Draw solid dot
                    drawCircle(
                        color = lineColor,
                        radius = 8f,
                        center = androidx.compose.ui.geometry.Offset(x, y)
                    )
                } else {
                    val y = canvasHeight - paddingBottom
                    // Draw hollow gray dot
                    drawCircle(
                        color = onSurfaceColor.copy(alpha = 0.2f),
                        radius = 4f,
                        center = androidx.compose.ui.geometry.Offset(x, y),
                        style = Stroke(width = 2f)
                    )
                }

                // Draw X labels for start, middle, and end
                if (index == 0 || index == points.size / 2 || index == points.size - 1) {
                    val dateStr = SimpleDateFormat("MM-dd", Locale.getDefault()).format(Date(points[index].timestamp))
                    drawContext.canvas.nativeCanvas.drawText(
                        dateStr,
                        x,
                        canvasHeight - 10f,
                        xPaint
                    )
                }
            }
        }
    }
}
