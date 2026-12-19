package com.linguapath.app.ui.lesson

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import com.linguapath.app.AppContainer
import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Translate
import com.linguapath.app.data.repo.EnergyGate
import com.linguapath.app.data.model.LessonKind
import com.linguapath.app.data.repo.LessonOutcome
import com.linguapath.app.domain.Answer
import com.linguapath.app.domain.Grading
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.ProgressBar
import com.linguapath.app.ui.components.StarRow
import com.linguapath.app.ui.theme.LinguaColors
import com.linguapath.app.ui.vmFactory
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import androidx.compose.material3.HorizontalDivider
import androidx.compose.ui.res.stringResource
import com.linguapath.app.R

data class LessonUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val title: String = "",
    val language: String = "",
    val localeTag: String = "en-US",
    val lessonKey: String = "",
    val kind: LessonKind = LessonKind.LESSON,
    val passPercent: Int = 70,
    val exercises: List<Exercise> = emptyList(),
    val index: Int = 0,
    val draft: Answer? = null,
    val checked: Boolean = false,
    val lastCorrect: Boolean? = null,
    val correctCount: Int = 0,
    val finished: Boolean = false,
    val outcome: LessonOutcome? = null,
    /** Set when the server did not let the learner start this lesson (no energy, or offline). */
    val gate: EnergyGate? = null,
) {
    val current: Exercise? get() = exercises.getOrNull(index)
    val progress: Float get() = if (exercises.isEmpty()) 0f else index.toFloat() / exercises.size
}

class LessonViewModel(
    private val container: AppContainer,
    private val language: String,
    private val lessonId: String,
    private val nativeLanguage: String,
) : ViewModel() {

    private val _state = MutableStateFlow(LessonUiState())
    val state: StateFlow<LessonUiState> = _state.asStateFlow()
    private val startedAt = System.currentTimeMillis()

    init {
        viewModelScope.launch {
            try {
                val course = container.courses.course(language, nativeLanguage)
                val path = container.courses.learningPath(language, nativeLanguage)
                val ref = path.firstOrNull { it.lesson.id == lessonId }
                    ?: error("Lesson not found: $lessonId")
                // Starting a lesson costs energy; the server decides and charges it.
                val gate = container.economy.startLesson(ref.key)
                if (gate !is EnergyGate.Allowed) {
                    _state.value = LessonUiState(loading = false, title = ref.lesson.title, gate = gate)
                    return@launch
                }
                _state.value = LessonUiState(
                    loading = false,
                    title = ref.lesson.title,
                    language = language,
                    localeTag = course.locale,
                    lessonKey = ref.key,
                    exercises = ref.lesson.exercises,
                    kind = ref.lesson.kind,
                    passPercent = ref.lesson.passPercent,
                )
            } catch (error: Exception) {
                _state.value = LessonUiState(loading = false, error = error.message)
            }
        }
    }

    fun setDraft(answer: Answer) {
        if (_state.value.checked) return
        _state.value = _state.value.copy(draft = answer)
    }

    fun check() {
        val s = _state.value
        val exercise = s.current ?: return
        val answer = s.draft ?: return
        val correct = Grading.isCorrect(exercise, answer)
        _state.value = s.copy(
            checked = true,
            lastCorrect = correct,
            correctCount = s.correctCount + if (correct) 1 else 0,
        )
    }

    fun next() {
        val s = _state.value
        if (s.index + 1 < s.exercises.size) {
            _state.value = s.copy(index = s.index + 1, draft = null, checked = false, lastCorrect = null)
            return
        }
        viewModelScope.launch {
            val minutes = ((System.currentTimeMillis() - startedAt) / 60_000L).toInt().coerceAtLeast(1)
            saveVocabulary(s.exercises)
            val outcome = container.progress.completeLesson(
                language = language,
                lessonKey = s.lessonKey,
                correct = s.correctCount,
                total = s.exercises.size,
                minutes = minutes,
                kind = s.kind,
                passPercent = s.passPercent,
            )
            _state.value = _state.value.copy(finished = true, outcome = outcome)
            viewModelScope.launch { container.leaderboard.syncAfterLesson() }
        }
    }

    private suspend fun saveVocabulary(exercises: List<Exercise>) {
        val pairs = exercises.mapNotNull { exercise ->
            when (exercise) {
                is Speak -> exercise.target to exercise.translation
                is Translate -> exercise.accepted.firstOrNull()?.let { it to exercise.prompt }
                else -> null
            }
        }
        container.progress.addVocabulary(language, pairs)
    }
}

@Composable
fun LessonScreen(
    container: AppContainer,
    language: String,
    lessonId: String,
    nativeLanguage: String,
    onExit: () -> Unit,
) {
    val viewModel: LessonViewModel = viewModel(
        key = "lesson-$language-$lessonId-$nativeLanguage",
        factory = vmFactory { LessonViewModel(container, language, lessonId, nativeLanguage) },
    )
    val state by viewModel.state.collectAsState()

    when {
        state.loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        state.error != null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text(state.error.orEmpty())
        }
        state.gate != null && state.gate !is EnergyGate.Allowed -> EnergyBlocked(state.gate, onExit)
        state.finished -> LessonFinished(state.outcome, state.title, onExit)
        else -> LessonBody(
            state = state,
            container = container,
            onExit = onExit,
            onDraft = viewModel::setDraft,
            onCheck = viewModel::check,
            onNext = viewModel::next,
        )
    }
}

/** Shown instead of the lesson when the server refuses it: not enough energy, or no connection. */
@Composable
private fun EnergyBlocked(gate: EnergyGate?, onExit: () -> Unit) {
    val message = when (gate) {
        is EnergyGate.NoEnergy -> stringResource(R.string.energy_no_energy, gate.energy, gate.cost)
        else -> stringResource(R.string.energy_offline)
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .background(LinguaColors.Surface)
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(message, textAlign = TextAlign.Center)
        Spacer(Modifier.height(16.dp))
        PrimaryButton(text = stringResource(R.string.lesson_exit), onClick = onExit)
    }
}

@Composable
private fun LessonBody(
    state: LessonUiState,
    container: AppContainer,
    onExit: () -> Unit,
    onDraft: (Answer) -> Unit,
    onCheck: () -> Unit,
    onNext: () -> Unit,
) {
    val exercise = state.current ?: return
    Column(
        modifier = Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .background(LinguaColors.Surface),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onExit) {
                Icon(Icons.Filled.Close, contentDescription = stringResource(R.string.lesson_exit))
            }
            ProgressBar(progress = state.progress, modifier = Modifier.weight(1f).padding(end = 12.dp))
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
        ) {
            Text(
                exercise.instruction,
                fontWeight = FontWeight.Bold,
                fontSize = 20.sp,
                color = LinguaColors.Ink,
            )
            Spacer(Modifier.height(20.dp))
            // Key by index so per-exercise local state resets between questions.
            ExerciseView(
                exerciseIndex = state.index,
                exercise = exercise,
                localeTag = state.localeTag,
                container = container,
                checked = state.checked,
                onDraft = onDraft,
            )
        }

        HorizontalDivider()
        FeedbackBar(state = state, exercise = exercise, onCheck = onCheck, onNext = onNext)
    }
}

@Composable
private fun FeedbackBar(
    state: LessonUiState,
    exercise: Exercise,
    onCheck: () -> Unit,
    onNext: () -> Unit,
) {
    val isLast = state.index + 1 >= state.exercises.size
    val correct = state.lastCorrect
    val panelColor = when {
        !state.checked -> LinguaColors.Surface
        correct == true -> Color(0xFFD7FFB8)
        else -> Color(0xFFFFDFE0)
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(panelColor)
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (state.checked) {
            Text(
                if (correct == true) stringResource(R.string.lesson_correct) else stringResource(R.string.lesson_wrong),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 18.sp,
                color = if (correct == true) LinguaColors.GreenDark else LinguaColors.Red,
            )
            if (correct != true) {
                Text(
                    stringResource(R.string.lesson_correct_answer, Grading.correctAnswerText(exercise)),
                    color = LinguaColors.Ink,
                )
            }
        }
        if (!state.checked) {
            PrimaryButton(
                text = stringResource(R.string.lesson_check),
                onClick = onCheck,
                enabled = state.draft != null,
                color = LinguaColors.Green,
            )
        } else {
            PrimaryButton(
                text = stringResource(if (isLast) R.string.lesson_finish else R.string.lesson_continue),
                onClick = onNext,
                color = if (correct == true) LinguaColors.Green else LinguaColors.Red,
            )
        }
    }
}

@Composable
private fun LessonFinished(outcome: LessonOutcome?, title: String, onExit: () -> Unit) {
    val failed = outcome != null && !outcome.passed
    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Text(
            when {
                failed -> stringResource(R.string.lesson_test_failed_title)
                outcome?.isTest == true -> stringResource(R.string.lesson_test_passed_title)
                else -> stringResource(R.string.lesson_done_title)
            },
            fontWeight = FontWeight.ExtraBold,
            fontSize = 26.sp,
            color = LinguaColors.Ink,
        )
        Spacer(Modifier.height(8.dp))
        Text(title, color = LinguaColors.Muted, fontSize = 16.sp)
        Spacer(Modifier.height(24.dp))
        StarRow(stars = outcome?.stars ?: 0, size = 44)
        Spacer(Modifier.height(20.dp))
        if (outcome != null && !outcome.passed) {
            Text(
                stringResource(R.string.lesson_test_failed_body, outcome.accuracy, outcome.passPercent),
                fontSize = 16.sp,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(36.dp))
            PrimaryButton(text = stringResource(R.string.lesson_back_to_path), onClick = onExit, color = LinguaColors.Violet)
            return@Column
        }
        Text(
            stringResource(R.string.lesson_done_accuracy, outcome?.accuracy ?: 0),
            fontWeight = FontWeight.Bold,
            fontSize = 18.sp,
        )
        Spacer(Modifier.height(6.dp))
        Text("+${outcome?.xp ?: 0} XP   +${outcome?.gems ?: 0} ⬢", color = LinguaColors.Gold, fontWeight = FontWeight.Bold)
        if (outcome?.isExam == true) {
            Spacer(Modifier.height(12.dp))
            Text(stringResource(R.string.lesson_level_unlocked), color = LinguaColors.GreenDark, fontWeight = FontWeight.Bold)
        }
        Spacer(Modifier.height(36.dp))
        PrimaryButton(text = stringResource(R.string.lesson_finish), onClick = onExit, color = LinguaColors.Green)
    }
}
