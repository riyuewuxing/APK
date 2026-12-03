package com.physicsmap.app.presentation.ui.appearance

import androidx.compose.runtime.staticCompositionLocalOf

data class AppearanceConfig(
    val themePreset: ThemePreset = ThemePreset.EDITORIAL_PAPER,
    val scheduleMode: ThemeScheduleMode = ThemeScheduleMode.FOLLOW_SYSTEM,
    val backgroundStyle: BackgroundStyle = BackgroundStyle.NONE,
    val backgroundIntensity: BackgroundIntensity = BackgroundIntensity.BALANCED,
    val tapEffectStyle: TapEffectStyle = TapEffectStyle.GRAVITY_RIPPLE,
    val hapticProfile: HapticProfile = HapticProfile.SOFT,
    val readingFontScale: ReadingFontScale = ReadingFontScale.STANDARD,
    val dimBackgroundInReader: Boolean = true,
    val reduceMotion: Boolean = false
)

val LocalAppearanceConfig = staticCompositionLocalOf { AppearanceConfig() }

enum class ThemePreset {
    COSMIC_VOID,
    AMOLED_SUPERCONDUCTOR,
    EDITORIAL_PAPER,
    ARCHIVAL_SEPIA,
    QUANTUM_AURORA,
    CYBER_BLUEPRINT
}

enum class ThemeScheduleMode { FOLLOW_SYSTEM, MANUAL }

enum class BackgroundStyle {
    NONE,
    STARFIELD_PARALLAX,
    QUANTUM_AURORA_SHADER,
    BLUEPRINT_GRID,
    VECTOR_FIELD_FLOW,
    BOKEH_ORB_GLOW
}

enum class BackgroundIntensity { SUBTLE, BALANCED, VIVID }

enum class TapEffectStyle {
    GRAVITY_RIPPLE,
    QUANTUM_SPARK,
    MAGNETIC_TILT_GLOW,
    INK_BLOOM,
    ELECTRIC_ARC,
    CLEAN_RIPPLE
}

enum class HapticProfile { OFF, SOFT, CRISP }

enum class ReadingFontScale(val multiplier: Float) {
    COMPACT(0.92f),
    STANDARD(1.0f),
    COMFORTABLE(1.12f),
    LARGE(1.25f)
}
