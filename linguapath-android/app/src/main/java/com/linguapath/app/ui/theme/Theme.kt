package com.linguapath.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

object LinguaColors {
    val Blue = Color(0xFF1CB0F6)
    val BlueDark = Color(0xFF1899D6)
    val Green = Color(0xFF58CC02)
    val GreenDark = Color(0xFF46A302)
    val Orange = Color(0xFFFF9600)
    val Gold = Color(0xFFFFC800)
    val Red = Color(0xFFFF4B4B)
    val Purple = Color(0xFF8549BA)
    val Ink = Color(0xFF3C3C3C)
    val Muted = Color(0xFF9B9B9B)
    val Locked = Color(0xFFD7D7D7)
    val Surface = Color(0xFFFFFFFF)
    val Background = Color(0xFFF7F7F7)
}

private val scheme = lightColorScheme(
    primary = LinguaColors.Blue,
    onPrimary = Color.White,
    secondary = LinguaColors.Green,
    onSecondary = Color.White,
    tertiary = LinguaColors.Orange,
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
