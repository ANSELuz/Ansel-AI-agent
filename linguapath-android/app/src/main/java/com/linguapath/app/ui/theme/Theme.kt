package com.linguapath.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/**
 * Playful palette built around the mascot: a sunny yellow body, a violet sprout,
 * bright chunky accents and a warm cream background. Original colours, not copied from any other app.
 */
object LinguaColors {
    val Violet = Color(0xFF7A5AF8)
    val VioletDark = Color(0xFF5A3FD0)
    val Gold = Color(0xFFFFC928)
    val Green = Color(0xFF3DBE6E)
    val GreenDark = Color(0xFF2A9D52)
    val Orange = Color(0xFFFF8A3D)
    val Red = Color(0xFFFF5A5F)
    val Purple = Color(0xFF5A3FD0)
    val Ink = Color(0xFF2D2540)
    val Muted = Color(0xFF8B84A3)
    val Locked = Color(0xFFDDD8EC)
    val Surface = Color(0xFFFFFFFF)
    val Background = Color(0xFFFFF7E6)
}

private val scheme = lightColorScheme(
    primary = LinguaColors.Violet,
    onPrimary = Color.White,
    secondary = LinguaColors.Green,
    onSecondary = Color.White,
    tertiary = LinguaColors.Gold,
    onTertiary = LinguaColors.Ink,
    error = LinguaColors.Red,
    background = LinguaColors.Background,
    surface = LinguaColors.Surface,
    onSurface = LinguaColors.Ink,
    onBackground = LinguaColors.Ink,
)

@Composable
fun LinguaTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = scheme, content = content)
}
