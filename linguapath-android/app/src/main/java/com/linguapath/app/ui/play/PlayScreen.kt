package com.linguapath.app.ui.play

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.db.VocabCardEntity
import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.Listen
import com.linguapath.app.data.model.NativeLocalizer
import com.linguapath.app.data.model.languageNameFor
import com.linguapath.app.data.model.localeFor
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.domain.Answer
import com.linguapath.app.domain.Grading
import com.linguapath.app.domain.ReviewGrade
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.lesson.ExerciseView
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.launch

private enum class PlayMode { MENU, FLASHCARDS, DICTATION, AI_PRACTICE }

/** Topics offered for AI-generated practice. Sent to the model as plain English. */
private val AI_TOPICS = listOf(
    "everyday conversation",
    "travel and directions",
    "work and meetings",
    "food and shopping",
    "technology and news",
)

@Composable
fun PlayScreen(
    container: AppContainer,
    settings: Settings,
    onOpenClips: () -> Unit,
) {
    var mode by remember { mutableStateOf(PlayMode.MENU) }
    BackHandler(enabled = mode != PlayMode.MENU) { mode = PlayMode.MENU }

    when (mode) {
        PlayMode.MENU -> PlayMenu(
            container = container,
            settings = settings,
            onFlashcards = { mode = PlayMode.FLASHCARDS },
            onDictation = { mode = PlayMode.DICTATION },
            onAiPractice = { mode = PlayMode.AI_PRACTICE },
            onClips = onOpenClips,
        )
        PlayMode.FLASHCARDS -> FlashcardMode(container, settings.language)
        PlayMode.DICTATION -> DictationMode(container, settings)
        PlayMode.AI_PRACTICE -> AiPracticeMode(container, settings)
    }
}

@Composable
private fun PlayMenu(
    container: AppContainer,
    settings: Settings,
    onFlashcards: () -> Unit,
    onDictation: () -> Unit,
    onAiPractice: () -> Unit,
    onClips: () -> Unit,
) {
    val due by produceState(initialValue = 0, settings.language) {
        container.progress.observeDueCount(settings.language).collect { value = it }
    }
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LinguaColors.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        SectionTitle(stringResource(R.string.play_title))
        GameCard(
            title = stringResource(R.string.play_review),
            subtitle = stringResource(R.string.play_review_due, due),
            color = LinguaColors.Green,
            onClick = onFlashcards,
        )
        GameCard(
            title = stringResource(R.string.play_dictation),
            subtitle = "TTS",
            color = LinguaColors.Violet,
            onClick = onDictation,
        )
        GameCard(
            title = stringResource(R.string.play_ai_practice),
            subtitle = "AI",
            color = LinguaColors.Purple,
            onClick = onAiPractice,
        )
        GameCard(
            title = stringResource(R.string.play_clips),
            subtitle = "SRT + media",
            color = LinguaColors.Orange,
            onClick = onClips,
        )
    }
}

@Composable
private fun GameCard(title: String, subtitle: String, color: Color, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .background(color)
            .clickable(onClick = onClick)
            .padding(18.dp),
    ) {
        Text(title, color = Color.White, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp)
        Text(subtitle, color = Color.White.copy(alpha = 0.9f))
    }
}

@Composable
private fun FlashcardMode(container: AppContainer, language: String) {
    val scope = rememberCoroutineScope()
    var cards by remember { mutableStateOf<List<VocabCardEntity>?>(null) }
    var index by remember { mutableStateOf(0) }
    var revealed by remember { mutableStateOf(false) }

    LaunchedEffect(language) {
        cards = container.progress.dueCards(language)
    }

    val list = cards
    when {
        list == null -> Unit
        list.isEmpty() -> EmptyState(stringResource(R.string.play_no_cards))
        index >= list.size -> EmptyState(stringResource(R.string.play_done))
        else -> {
            val card = list[index]
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text("${index + 1} / ${list.size}", color = LinguaColors.Muted)
                Spacer(Modifier.height(16.dp))
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(20.dp))
                        .border(2.dp, LinguaColors.Locked, RoundedCornerShape(20.dp))
                        .background(Color.White)
                        .padding(28.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(card.front, fontSize = 26.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                        if (revealed) {
                            Spacer(Modifier.height(18.dp))
                            Text(card.back, fontSize = 20.sp, color = LinguaColors.Muted, textAlign = TextAlign.Center)
                        }
                    }
                }
                Spacer(Modifier.height(24.dp))
                if (!revealed) {
                    PrimaryButton(text = stringResource(R.string.play_show_answer), onClick = { revealed = true })
                } else {
                    val grades = listOf(
                        Triple(R.string.play_again, LinguaColors.Red, ReviewGrade.AGAIN),
                        Triple(R.string.play_hard, LinguaColors.Orange, ReviewGrade.HARD),
                        Triple(R.string.play_good, LinguaColors.Green, ReviewGrade.GOOD),
                        Triple(R.string.play_easy, LinguaColors.Violet, ReviewGrade.EASY),
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                        grades.forEach { (label, color, grade) ->
                            GradeButton(stringResource(label), color, Modifier.weight(1f)) {
                                scope.launch { container.progress.reviewCard(card, grade) }
                                index += 1
                                revealed = false
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun GradeButton(text: String, color: Color, modifier: Modifier, onClick: () -> Unit) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(12.dp))
            .background(color)
            .clickable(onClick = onClick)
            .padding(vertical = 14.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
    }
}

/** Listening practice built from every Listen exercise in the course, shuffled. */
@Composable
private fun DictationMode(container: AppContainer, settings: Settings) {
    val exercises by produceState<List<Exercise>?>(initialValue = null, settings.language) {
        val path = container.courses.learningPath(settings.language, settings.nativeLanguage)
        value = path.flatMap { ref -> ref.lesson.exercises.filterIsInstance<Listen>() }
            .shuffled()
            .take(12)
    }
    PracticeRunner(
        container = container,
        language = settings.language,
        exercises = exercises,
        emptyMessage = stringResource(R.string.play_no_cards),
    )
}

/** New exercises written by the AI tutor for a chosen topic and the learner's target level. */
@Composable
private fun AiPracticeMode(container: AppContainer, settings: Settings) {
    var topic by remember { mutableStateOf(AI_TOPICS.first()) }
    var exercises by remember { mutableStateOf<List<Exercise>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val available = remember { container.tutor.available() }
    val languageName = languageNameFor(settings.language)

    LaunchedEffect(topic, settings.language, settings.nativeLanguage, settings.targetCefr) {
        if (!available) return@LaunchedEffect
        exercises = null
        error = null
        runCatching {
            val generated = container.tutor.generateExercises(
                model = settings.tutorModel,
                language = languageName,
                cefr = settings.targetCefr,
                topic = topic,
            )
            NativeLocalizer.localizeInstructions(
                generated,
                container.courses.instructions(settings.language, settings.nativeLanguage),
            )
        }.onSuccess { exercises = it }
            .onFailure { error = it.message ?: "unknown error" }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        if (!available) {
            EmptyState(stringResource(R.string.tutor_unavailable))
            return@Column
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 12.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AI_TOPICS.forEach { option ->
                FilterChip(
                    selected = option == topic,
                    onClick = { topic = option },
                    label = { Text(option) },
                )
            }
        }
        val errorMessage = error
        when {
            errorMessage != null -> EmptyState(stringResource(R.string.tutor_error, errorMessage))
            exercises == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    CircularProgressIndicator()
                    Spacer(Modifier.height(12.dp))
                    Text(stringResource(R.string.tutor_thinking), color = LinguaColors.Muted)
                }
            }
            else -> PracticeRunner(
                container = container,
                language = settings.language,
                exercises = exercises,
                emptyMessage = stringResource(R.string.play_no_cards),
                // Key by topic so a new batch starts from the first question.
                resetKey = topic,
            )
        }
    }
}

/**
 * Runs a list of exercises one by one with check / continue, shared by the
 * dictation and AI practice modes. Local state resets whenever [resetKey] changes.
 */
@Composable
private fun PracticeRunner(
    container: AppContainer,
    language: String,
    exercises: List<Exercise>?,
    emptyMessage: String,
    resetKey: Any? = null,
) {
    key(resetKey) {
        val list = exercises
        var index by remember { mutableStateOf(0) }
        var draft by remember { mutableStateOf<Answer?>(null) }
        var checked by remember { mutableStateOf(false) }
        var correct by remember { mutableStateOf(0) }
        var finished by remember { mutableStateOf(false) }

        when {
            list == null -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
            list.isEmpty() -> EmptyState(emptyMessage)
            finished -> Column(
                modifier = Modifier.fillMaxSize().padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
            ) {
                Text("$correct / ${list.size}", fontSize = 36.sp, fontWeight = FontWeight.ExtraBold, color = LinguaColors.GreenDark)
                Spacer(Modifier.height(16.dp))
                PrimaryButton(text = stringResource(R.string.play_again), onClick = {
                    index = 0; correct = 0; finished = false; checked = false; draft = null
                })
            }
            else -> {
                val exercise = list[index]
                val current = draft
                val isCorrect = checked && current != null && Grading.isCorrect(exercise, current)
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(20.dp),
                ) {
                    Text("${index + 1} / ${list.size}", color = LinguaColors.Muted)
                    Spacer(Modifier.height(12.dp))
                    ExerciseView(
                        exerciseIndex = index,
                        exercise = exercise,
                        localeTag = localeFor(language),
                        container = container,
                        checked = checked,
                        onDraft = { draft = it },
                    )
                    Spacer(Modifier.height(20.dp))
                    if (checked) {
                        Text(
                            if (isCorrect) stringResource(R.string.lesson_correct) else
                                stringResource(R.string.lesson_correct_answer, Grading.correctAnswerText(exercise)),
                            color = if (isCorrect) LinguaColors.GreenDark else LinguaColors.Red,
                            fontWeight = FontWeight.Bold,
                        )
                        Spacer(Modifier.height(12.dp))
                        PrimaryButton(
                            text = stringResource(R.string.lesson_continue),
                            color = LinguaColors.Green,
                            onClick = {
                                if (isCorrect) correct++
                                if (index + 1 < list.size) index++ else finished = true
                                draft = null
                                checked = false
                            },
                        )
                    } else {
                        PrimaryButton(
                            text = stringResource(R.string.lesson_check),
                            enabled = current != null,
                            color = LinguaColors.Green,
                            onClick = { checked = true },
                        )
                    }
                }
            }
        }
    }
}
