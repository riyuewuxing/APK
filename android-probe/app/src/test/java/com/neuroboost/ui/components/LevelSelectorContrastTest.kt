package com.neuroboost.ui.components

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class LevelSelectorContrastTest {
    @Test
    fun opaqueAccentBadgeUsesHigherContrastText() {
        val backgrounds = listOf(
            Color(0xFF315C55), Color(0xFFB4CCC4), Color(0xFF5E806F),
            Color(0xFF65779F), Color(0xFF9A7A43), Color(0xFF9A6259),
            Color.Black, Color.White
        ) + (0..255).map { Color(it, it, it) }
        for (background in backgrounds) {
            val foreground = levelBadgeContentColor(background)
            val a = background.luminance()
            val b = foreground.luminance()
            val ratio = (maxOf(a, b) + 0.05f) / (minOf(a, b) + 0.05f)
            assertTrue("Opaque accent must have at least 4.5:1 contrast", ratio >= 4.5f)
        }
        assertEquals(Color.Black, levelBadgeContentColor(Color(0xFFB4CCC4)))
        assertEquals(Color.White, levelBadgeContentColor(Color(0xFF315C55)))
    }
}
