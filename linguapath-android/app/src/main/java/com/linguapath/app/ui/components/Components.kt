package com.linguapath.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.outlined.StarBorder
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.ui.theme.LinguaColors

/** Header shown on the learning path: CEFR level badge, XP, streak and gems. */
@Composable
fun StatsBar(
    flag: String,
    cefr: String,
    xp: Int,
    streak: Int,
    gems: Int,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .windowInsetsPadding(WindowInsets.statusBars)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(flag, fontSize = 22.sp)
        Stat(label = cefr, color = LinguaColors.Purple, icon = "◆")
        Stat(label = xp.toString(), color = LinguaColors.Gold, icon = "★")
        Stat(label = streak.toString(), color = LinguaColors.Orange, icon = "🔥")
        Stat(label = gems.toString(), color = LinguaColors.Blue, icon = "⬢")
    }
}

@Composable
private fun Stat(label: String, color: Color, icon: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(icon, color = color, fontWeight = FontWeight.Bold, fontSize = 16.sp)
        Spacer(Modifier.width(4.dp))
        Text(label, color = color, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

/** Round node on the learning path: filled, current, or locked. */
@Composable
fun LessonNode(
    label: String,
    stars: Int,
    locked: Boolean,
    current: Boolean,
    color: Color,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val fill = when {
        locked -> LinguaColors.Locked
        current -> color
        else -> color.copy(alpha = 0.85f)
    }
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .size(76.dp)
                .clip(CircleShape)
                .background(fill)
                .clickable(enabled = !locked, onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                label,
                color = Color.White,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 20.sp,
                textAlign = TextAlign.Center,
            )
        }
        Spacer(Modifier.height(6.dp))
        StarRow(stars = stars, size = 14)
    }
}

@Composable
fun StarRow(stars: Int, size: Int = 18) {
    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        repeat(3) { index ->
            Icon(
                imageVector = if (index < stars) Icons.Filled.Star else Icons.Outlined.StarBorder,
                contentDescription = null,
                tint = if (index < stars) LinguaColors.Gold else LinguaColors.Locked,
                modifier = Modifier.size(size.dp),
            )
        }
    }
}

@Composable
fun ProgressBar(progress: Float, color: Color = LinguaColors.Green, modifier: Modifier = Modifier) {
    LinearProgressIndicator(
        progress = { progress.coerceIn(0f, 1f) },
        modifier = modifier
            .fillMaxWidth()
            .height(14.dp)
            .clip(RoundedCornerShape(7.dp)),
        color = color,
        trackColor = LinguaColors.Locked,
    )
}

/** Chunky call-to-action button in the style of the learning app. */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = LinguaColors.Blue,
) {
    val background = if (enabled) color else LinguaColors.Locked
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(52.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(background)
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
    }
}

@Composable
fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier = modifier.padding(vertical = 8.dp),
        fontWeight = FontWeight.Bold,
        fontSize = 18.sp,
        color = LinguaColors.Ink,
    )
}

@Composable
fun EmptyState(message: String, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .fillMaxWidth()
            .padding(24.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(message, color = LinguaColors.Muted, textAlign = TextAlign.Center)
    }
}
