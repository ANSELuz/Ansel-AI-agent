package com.linguapath.app.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import com.linguapath.app.ui.theme.LinguaColors

private val Outline = LinguaColors.Ink
private val Blush = Color(0xFFFF8FA3)

/**
 * The app's mascot: a round, sunny friend with a violet sprout on its head.
 * Drawn in code on a 120-unit grid, so it stays crisp at any size.
 * Mirrors `res/drawable/ic_launcher_foreground.xml`; keep the two in step.
 */
@Composable
fun Mascot(diameter: Dp, modifier: Modifier = Modifier) {
    Canvas(modifier = modifier.size(diameter)) {
        val u = size.width / 120f
        fun r(v: Float) = v * u
        fun p(x: Float, y: Float) = Offset(x * u, y * u)
        val outlineStroke = Stroke(width = r(3f), cap = StrokeCap.Round, join = StrokeJoin.Round)

        // Ground shadow
        drawOval(Outline.copy(alpha = 0.14f), topLeft = p(30f, 107.5f), size = Size(r(60f), r(9f)))

        // Sprout: stem, then two leaves
        val stem = Path().apply {
            moveTo(r(60f), r(30f))
            quadraticTo(r(60f), r(22f), r(62f), r(16f))
        }
        drawPath(stem, Outline, style = Stroke(width = r(4f), cap = StrokeCap.Round))
        val leftLeaf = Path().apply {
            moveTo(r(60f), r(24f))
            cubicTo(r(50f), r(24f), r(42f), r(18f), r(42f), r(8f))
            cubicTo(r(52f), r(8f), r(60f), r(14f), r(60f), r(24f))
            close()
        }
        val rightLeaf = Path().apply {
            moveTo(r(62f), r(19f))
            cubicTo(r(64f), r(9f), r(72f), r(3f), r(80f), r(4f))
            cubicTo(r(79f), r(13f), r(72f), r(20f), r(62f), r(19f))
            close()
        }
        for (leaf in listOf(leftLeaf, rightLeaf)) {
            drawPath(leaf, LinguaColors.Violet)
            drawPath(leaf, Outline, style = outlineStroke)
        }

        // Body
        drawCircle(LinguaColors.Gold, radius = r(40f), center = p(60f, 68f))
        drawCircle(Outline, radius = r(40f), center = p(60f, 68f), style = outlineStroke)

        // Eyes with highlights
        for (cx in listOf(44f, 76f)) {
            drawOval(Color.White, topLeft = p(cx - 10f, 52f), size = Size(r(20f), r(24f)))
            drawOval(Outline, topLeft = p(cx - 10f, 52f), size = Size(r(20f), r(24f)), style = outlineStroke)
        }
        drawCircle(Outline, radius = r(5.5f), center = p(46f, 67f))
        drawCircle(Outline, radius = r(5.5f), center = p(78f, 67f))
        drawCircle(Color.White, radius = r(2f), center = p(48f, 64f))
        drawCircle(Color.White, radius = r(2f), center = p(80f, 64f))

        // Smile and cheeks
        val smile = Path().apply {
            moveTo(r(51f), r(84f))
            quadraticTo(r(60f), r(93f), r(69f), r(84f))
        }
        drawPath(smile, Outline, style = Stroke(width = r(3.5f), cap = StrokeCap.Round))
        drawCircle(Blush, radius = r(6f), center = p(33f, 80f), alpha = 0.75f)
        drawCircle(Blush, radius = r(6f), center = p(87f, 80f), alpha = 0.75f)
    }
}
