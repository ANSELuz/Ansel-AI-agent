package com.linguapath.app.ui.read

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.data.model.Story
import com.linguapath.app.ui.theme.LinguaColors

private val coverEmoji = listOf("☕", "🚌", "🛒", "🚆", "🏡", "💼", "🌳", "🌧️", "🎓", "🍽️", "🧳", "📚")

/** Original story cover: a colour band per level with an emoji, so each story reads like a book. */
@Composable
fun StoryCover(
    story: Story,
    index: Int,
    modifier: Modifier = Modifier,
    emojiSize: TextUnit = 46.sp,
) {
    val (top, bottom) = coverColors(story.cefr)
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(18.dp))
            .background(Brush.verticalGradient(listOf(top, bottom))),
    ) {
        Text(
            coverEmoji[index % coverEmoji.size],
            fontSize = emojiSize,
            modifier = Modifier.align(Alignment.Center),
        )
        Text(
            story.cefr,
            color = LinguaColors.Ink,
            fontWeight = FontWeight.ExtraBold,
            fontSize = 11.sp,
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(8.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(Color.White.copy(alpha = 0.7f))
                .padding(horizontal = 6.dp, vertical = 2.dp),
        )
    }
}

private fun coverColors(cefr: String): Pair<Color, Color> = when (cefr) {
    "A1" -> Color(0xFF9BE7B5) to Color(0xFF3DBE6E)
    "A2" -> Color(0xFFFFE38A) to Color(0xFFFFC928)
    "B1" -> Color(0xFFFFC6A3) to Color(0xFFFF8A3D)
    "B2" -> Color(0xFFFFB3B6) to Color(0xFFFF5A5F)
    "C1" -> Color(0xFFC9BDFF) to Color(0xFF7A5AF8)
    else -> Color(0xFFA996F0) to Color(0xFF5A3FD0)
}
