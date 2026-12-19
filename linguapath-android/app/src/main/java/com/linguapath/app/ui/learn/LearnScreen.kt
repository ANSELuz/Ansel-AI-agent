package com.linguapath.app.ui.learn

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.LessonKind
import com.linguapath.app.data.db.LessonProgressEntity
import com.linguapath.app.data.repo.LessonRef
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.LessonNode
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.ProgressBar
import com.linguapath.app.ui.components.StatsBar
import com.linguapath.app.ui.theme.LinguaColors
import com.linguapath.app.ui.vmFactory
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

data class LearnUiState(
    val loading: Boolean = true,
    val language: String = "en",
    val path: List<LessonRef> = emptyList(),
    val progress: Map<String, LessonProgressEntity> = emptyMap(),
    val unlocked: Set<String> = emptySet(),
    val nextLesson: LessonRef? = null,
    val xp: Int = 0,
    val streak: Int = 0,
    val gems: Int = 0,
    val error: String? = null,
)

class LearnViewModel(private val container: AppContainer) : ViewModel() {

    private val _state = kotlinx.coroutines.flow.MutableStateFlow(LearnUiState())
    val state = _state

    init {
        viewModelScope.launch {
            container.settings.settings.flatMapLatest { settings: Settings ->
                val language = settings.language
                combine(
                    container.progress.observeLessonProgress(language),
                    container.progress.observeStats(),
                ) { progress, stats ->
                    val path = runCatching { container.courses.learningPath(language, settings.nativeLanguage) }
                        .getOrElse { error ->
                            return@combine LearnUiState(
                                loading = false,
                                language = language,
                                error = error.message,
                            )
                        }
                    val completed = progress.keys
                    LearnUiState(
                        loading = false,
                        language = language,
                        path = path,
                        progress = progress,
                        unlocked = container.courses.unlockedKeys(path, completed),
                        nextLesson = container.courses.nextLesson(path, completed),
                        xp = stats.sumOf { it.xp },
                        streak = container.progress.streakDays(stats),
                        gems = settings.gems,
                    )
                }
            }.collect { _state.value = it }
        }
    }
}

@Composable
fun LearnScreen(
    container: AppContainer,
    settings: Settings,
    onOpenLesson: (language: String, lessonId: String) -> Unit,
) {
    val viewModel: LearnViewModel = viewModel(factory = vmFactory { LearnViewModel(container) })
    val state by viewModel.state.collectAsState()

    if (state.loading) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }
    if (state.error != null) {
        EmptyState(state.error.orEmpty())
        return
    }

    val nextCefr = state.nextLesson?.cefr ?: settings.targetCefr
    val completedCount = state.progress.size
    val totalCount = state.path.size
    val flag = flagFor(state.language)

    Column(Modifier.fillMaxSize().background(LinguaColors.Background)) {
        StatsBar(
            flag = flag,
            cefr = nextCefr,
            xp = state.xp,
            streak = state.streak,
            gems = state.gems,
        )
        ProgressBar(
            progress = if (totalCount == 0) 0f else completedCount.toFloat() / totalCount,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        Spacer(Modifier.height(8.dp))

        val grouped = state.path.groupBy { it.cefr }
        LazyColumn(
            modifier = Modifier.weight(1f),
            contentPadding = PaddingValues(bottom = 24.dp),
        ) {
            grouped.forEach { (cefr, lessons) ->
                item(key = "level-$cefr") {
                    LevelHeader(
                        cefr = cefr,
                        done = lessons.count { it.key in state.progress },
                        total = lessons.size,
                        showHint = cefr == nextCefr && lessons.count { it.key in state.progress } < lessons.size,
                    )
                }
                val byUnit = lessons.groupBy { it.unitId }
                byUnit.values.forEachIndexed { unitIndex, unitLessons ->
                    val first = unitLessons.first()
                    item(key = "unit-${first.unitId}") {
                        UnitBanner(title = first.unitTitle, index = unitIndex)
                    }
                    unitLessons.forEachIndexed { index, ref ->
                        val row = ref.indexInUnit
                        if (index > 0) {
                            item(key = "link-${ref.key}") {
                                PathLink(
                                    fromOffset = zigzag(unitLessons[index - 1].indexInUnit),
                                    toOffset = zigzag(row),
                                    color = unitColor(unitIndex),
                                )
                            }
                        }
                        item(key = ref.key) {
                            LessonNode(
                                label = nodeLabel(ref),
                                stars = state.progress[ref.key]?.stars ?: 0,
                                locked = ref.key !in state.unlocked,
                                current = ref.key == state.nextLesson?.key,
                                color = unitColor(unitIndex),
                                onClick = { onOpenLesson(ref.key.substringBefore('/'), ref.key.substringAfter('/')) },
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 6.dp)
                                    .offset(x = zigzag(row).dp),
                            )
                        }
                    }
                }
            }
        }

        state.nextLesson?.let { next ->
            Box(Modifier.padding(16.dp)) {
                PrimaryButton(
                    text = next.lesson.title,
                    onClick = { onOpenLesson(next.key.substringBefore('/'), next.key.substringAfter('/')) },
                )
            }
        }
    }
}

@Composable
private fun LevelHeader(cefr: String, done: Int, total: Int, showHint: Boolean = false) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            modifier = Modifier
                .size(54.dp)
                .clip(RoundedCornerShape(14.dp))
                .background(LinguaColors.Purple),
            contentAlignment = Alignment.Center,
        ) {
            Text(cefr, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
        }
        Column(Modifier.weight(1f)) {
            Text(levelTitle(cefr), fontWeight = FontWeight.Bold, fontSize = 17.sp)
            Text(
                "$done / $total",
                color = LinguaColors.Muted,
                fontSize = 13.sp,
            )
            if (showHint) {
                Text(stringResource(R.string.learn_skip_hint), color = LinguaColors.Violet, fontSize = 12.sp)
            }
        }
    }
}

@Composable
private fun UnitBanner(title: String, index: Int) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 8.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(unitColor(index))
            .padding(14.dp),
    ) {
        Text("${unitEmoji(index)}  $title", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 17.sp)
    }
}

/** A small scene emoji per unit, so each part of the path has its own picture. */
private fun unitEmoji(index: Int): String = listOf("☕", "🚌", "🛒", "🍽️", "🏡", "🧳", "🗺️", "🎓")[index % 8]

private fun unitColor(index: Int): Color = when (index % 4) {
    0 -> LinguaColors.Orange
    1 -> LinguaColors.Green
    2 -> LinguaColors.Violet
    else -> LinguaColors.Purple
}

/** The node shows the lesson number, or an icon for a unit check or a level exam. */
private fun nodeLabel(ref: LessonRef): String = when (ref.lesson.kind) {
    LessonKind.LESSON -> (ref.indexInUnit + 1).toString()
    LessonKind.CHECKPOINT -> "📝"
    LessonKind.EXAM -> "🏆"
}

/** A dotted trail between two neighbouring lessons, like the path on a map. */
@Composable
private fun PathLink(fromOffset: Int, toOffset: Int, color: Color) {
    Canvas(Modifier.fillMaxWidth().height(28.dp)) {
        val centre = size.width / 2f
        val start = Offset(centre + fromOffset.dp.toPx(), 0f)
        val end = Offset(centre + toOffset.dp.toPx(), size.height)
        val trail = Path().apply {
            moveTo(start.x, start.y)
            cubicTo(start.x, start.y + size.height / 2f, end.x, end.y - size.height / 2f, end.x, end.y)
        }
        drawPath(
            path = trail,
            color = color.copy(alpha = 0.7f),
            style = Stroke(
                width = 6.dp.toPx(),
                cap = StrokeCap.Round,
                pathEffect = PathEffect.dashPathEffect(floatArrayOf(0.1f, 18f), 0f),
            ),
        )
    }
}

/** Zig-zag offsets so the path snakes left and right like a learning map. */
private fun zigzag(index: Int): Int = listOf(0, -48, -72, -48, 0, 48, 72, 48)[index % 8]

fun flagFor(language: String): String = when (language) {
    "en" -> "🇺🇸"
    "de" -> "🇩🇪"
    "ru" -> "🇷🇺"
    "es" -> "🇪🇸"
    else -> "🌐"
}

fun levelTitle(cefr: String): String = when (cefr) {
    "A1" -> "Beginner"
    "A2" -> "Elementary"
    "B1" -> "Intermediate"
    "B2" -> "Upper intermediate"
    "C1" -> "Advanced"
    "C2" -> "Mastery"
    else -> cefr
}
