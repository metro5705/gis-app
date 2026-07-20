package com.local.hazardmanagement.ui

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val colors = lightColorScheme(
    primary = Color(0xFF2563EB),
    secondary = Color(0xFF355A64),
    tertiary = Color(0xFFF4C542)
)

@Composable
fun HazardTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = colors, content = content)
}
