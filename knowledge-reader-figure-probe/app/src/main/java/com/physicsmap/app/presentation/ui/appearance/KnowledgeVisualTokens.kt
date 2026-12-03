package com.physicsmap.app.presentation.ui.appearance

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color

@Immutable
data class KnowledgeVisualTokens(
    val preset: ThemePreset,
    val isDark: Boolean,
    val bgBase: Color,
    val surfaceCard: Color,
    val surfaceElevated: Color,
    val formulaStage: Color,
    val inkPrimary: Color,
    val inkSecondary: Color,
    val inkMuted: Color,
    val primaryAccent: Color,
    val cardBorder: Color,
    val formulaInkHex: String
) {
    companion object {
        fun forPreset(preset: ThemePreset): KnowledgeVisualTokens = when (preset) {
            ThemePreset.COSMIC_VOID -> tokens(preset, true, "#070B14", "#0E1729", "#142038", "#0B1222", "#E6EEF9", "#A7B9D4", "#6D84A6", "#38BDF8", "#243B61", "#E6EEF9")
            ThemePreset.AMOLED_SUPERCONDUCTOR -> tokens(preset, true, "#000000", "#0B0F17", "#131A26", "#070A10", "#EDF2FA", "#9FB2CC", "#667B96", "#22D3EE", "#1E2C42", "#EDF2FA")
            ThemePreset.EDITORIAL_PAPER -> tokens(preset, false, "#F8F7F3", "#FFFFFF", "#F1EFE9", "#F4F5F8", "#16202E", "#465366", "#748091", "#006E8A", "#E2DFD7", "#16202E")
            ThemePreset.ARCHIVAL_SEPIA -> tokens(preset, false, "#F3ECDC", "#FAF6EB", "#ECE2CE", "#F1E8D6", "#2C2219", "#5E4E3D", "#877562", "#9A3412", "#DDD0B8", "#2C2219")
            ThemePreset.QUANTUM_AURORA -> tokens(preset, true, "#061318", "#0C2028", "#122D37", "#08181F", "#E4F6F8", "#9AC6CC", "#629299", "#2DD4BF", "#1C4450", "#E4F6F8")
            ThemePreset.CYBER_BLUEPRINT -> tokens(preset, true, "#091833", "#102448", "#17315F", "#0C1E3D", "#EAF2FF", "#A4BFE8", "#6E8EC0", "#60A5FA", "#284B82", "#EAF2FF")
        }

        private fun tokens(
            preset: ThemePreset, isDark: Boolean, bg: String, surface: String, elevated: String,
            formula: String, primary: String, secondary: String, muted: String, accent: String,
            border: String, formulaInkHex: String
        ) = KnowledgeVisualTokens(
            preset, isDark, color(bg), color(surface), color(elevated), color(formula),
            color(primary), color(secondary), color(muted), color(accent), color(border), formulaInkHex
        )

        private fun color(hex: String) = Color(android.graphics.Color.parseColor(hex))
    }
}

val LocalKnowledgeTokens = staticCompositionLocalOf {
    KnowledgeVisualTokens.forPreset(ThemePreset.EDITORIAL_PAPER)
}

data class BranchVisualPalette(val background: Color, val accent: Color, val secondaryAccent: Color)

/** Branch colors are muted enough to sit behind white cards in light mode and pastel on dark surfaces. */
object DisciplinePalettes {
    private val accents = mapOf(
        "mechanics" to 0xFF5B8DEF, "thermodynamics" to 0xFFE28B52,
        "electromagnetism" to 0xFF42B9C7, "optics" to 0xFF9B83E6,
        "quantum_mechanics" to 0xFF5CBF9B, "theoretical_mechanics" to 0xFF6F9ED6,
        "electrodynamics" to 0xFF58B9D4, "statistical_physics" to 0xFFE0A35D,
        "atomic_physics" to 0xFFCE83B5, "solid_state" to 0xFF71B58B,
        "particle_physics" to 0xFFEA7D87, "group_theory" to 0xFF9C8AE8,
        "gauge_field_theory" to 0xFF66B8B2, "advanced_quantum" to 0xFF7294DD,
        "quantum_field_theory" to 0xFFC58ADB, "relativity_cosmology" to 0xFF7EA7C9
    )

    fun forBranch(branchId: String, isDark: Boolean): BranchVisualPalette {
        val baseAccent = Color(accents[branchId.lowercase()] ?: 0xFF7893B8)
        val accent = if (isDark) baseAccent else Color(
            red = baseAccent.red * 0.70f,
            green = baseAccent.green * 0.70f,
            blue = baseAccent.blue * 0.70f,
            alpha = 1f
        )
        val base = if (isDark) Color(0xFF101923) else Color(0xFF33465D)
        return BranchVisualPalette(base, accent, accent.copy(alpha = 0.72f))
    }
}
