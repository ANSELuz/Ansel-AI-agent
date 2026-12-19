package com.linguapath.app.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.ui.theme.LinguaColors

/** Header shown on the learning path: mascot, flag, CEFR level, XP, streak and gems. */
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
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Mascot(diameter = 36.dp)
            Spacer(Modifier.width(6.dp))
            Text(flag, fontSize = 20.sp)
        }
        Stat(label = cefr, color = LinguaColors.Purple, icon = "◆")
        Stat(label = xp.toString(), color = LinguaColors.Gold, icon = "★")
        Stat(label = streak.toString(), color = LinguaColors.Orange, icon = "🔥")
        Stat(label = gems.toString(), color = LinguaColors.Violet, icon = "⬢")
    }
}

/** A white pill with a coloured icon and dark value, easy to read on the cream background. */
@Composable
private fun Stat(label: String, color: Color, icon: String) {
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(LinguaColors.Surface)
            .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(icon, color = color, fontWeight = FontWeight.Bold, fontSize = 14.sp)
        Spacer(Modifier.width(3.dp))
        Text(label, color = LinguaColors.Ink, fontWeight = FontWeight.ExtraBold, fontSize = 14.sp)
    }
}

/** Round node on the learning path: filled, current (gold ring), or locked. */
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
    val ring = if (current) LinguaColors.Gold else Color.White
    Column(modifier = modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Box(
            modifier = Modifier
                .size(76.dp)
                .shadow(elevation = 6.dp, shape = CircleShape, clip = false)
                .clip(CircleShape)
                .background(fill)
                .border(4.dp, ring, CircleShape)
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

/**
 * Chunky call-to-action button. A darker strip under the face makes it look like a pressable key.
 */
@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    color: Color = LinguaColors.Violet,
) {
    val face = if (enabled) color else LinguaColors.Locked
    val edge = lerp(face, Color.Black, 0.22f)
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(58.dp)
            .clip(RoundedCornerShape(18.dp))
            .background(edge),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(face)
                .clickable(enabled = enabled, onClick = onClick),
            contentAlignment = Alignment.Center,
        ) {
            Text(text, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
        }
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
