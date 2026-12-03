package com.physicsmap.app.presentation.ui.designsystem

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object PhysicsTypography {
    val Display = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.ExtraBold, // 800
        fontSize = 34.sp,
        lineHeight = 41.sp
    )
    val Headline = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold, // 750 (approximate with Bold)
        fontSize = 26.sp,
        lineHeight = 33.sp
    )
    val TitleLarge = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Bold, // 700
        fontSize = 20.sp,
        lineHeight = 27.sp
    )
    val Title = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold, // 650
        fontSize = 17.sp,
        lineHeight = 23.sp
    )
    val Body = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal, // 400
        fontSize = 15.sp,
        lineHeight = 24.sp
    )
    val Supporting = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal, // 400
        fontSize = 13.sp,
        lineHeight = 19.sp
    )
    val Label = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold, // 600
        fontSize = 11.sp,
        letterSpacing = 0.5.sp,
        lineHeight = 15.sp
    )
    val Micro = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold, // 600
        fontSize = 10.sp,
        lineHeight = 13.sp
    )

    val Typography = Typography(
        displayLarge = Display,
        headlineMedium = Headline,
        titleLarge = TitleLarge,
        titleMedium = Title,
        bodyLarge = Body,
        bodyMedium = Supporting,
        labelLarge = Label,
        labelMedium = Micro
    )
}
