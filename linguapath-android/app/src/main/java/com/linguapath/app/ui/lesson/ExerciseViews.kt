@file:OptIn(ExperimentalLayoutApi::class)

package com.linguapath.app.ui.lesson

import android.Manifest
import android.content.pm.PackageManager
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.FillBlank
import com.linguapath.app.data.model.Listen
import com.linguapath.app.data.model.Match
import com.linguapath.app.data.model.MultipleChoice
import com.linguapath.app.data.model.Reorder
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Translate
import com.linguapath.app.domain.Answer
import com.linguapath.app.media.SpeechEvent
import com.linguapath.app.media.listenOnce
import com.linguapath.app.media.speechAvailable
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** Renders one exercise. Local state is reset per question through [key]. */
@Composable
fun ExerciseView(
    exerciseIndex: Int,
    exercise: Exercise,
    localeTag: String,
    container: AppContainer,
    checked: Boolean,
    onDraft: (Answer) -> Unit,
) {
    key(exerciseIndex) {
        when (exercise) {
            is MultipleChoice -> ChoiceView(
                prompt = exercise.prompt,
                options = exercise.options,
                correctIndex = exercise.answer,
                checked = checked,
                onPick = { onDraft(Answer.Choice(it)) },
            )
            is FillBlank -> ChoiceView(
                prompt = exercise.sentence.replace("___", "_____"),
                options = exercise.options,
                correctIndex = exercise.answer,
                checked = checked,
                onPick = { onDraft(Answer.Choice(it)) },
            )
            is Translate -> TypedView(
                prompt = exercise.prompt,
                enabled = !checked,
                onChange = { onDraft(Answer.Text(it)) },
            )
            is Listen -> ListenView(
                audio = exercise.audio,
                localeTag = localeTag,
                container = container,
                enabled = !checked,
                onChange = { onDraft(Answer.Text(it)) },
            )
            is Reorder -> ReorderView(
                words = exercise.words,
                enabled = !checked,
                onDraft = onDraft,
            )
            is Speak -> SpeakView(
                exercise = exercise,
                localeTag = localeTag,
                container = container,
                enabled = !checked,
                onDraft = onDraft,
            )
            is Match -> MatchView(
                pairs = exercise.pairs.map { it.left to it.right },
                enabled = !checked,
                onDraft = onDraft,
            )
        }
    }
}

private enum class OptionState { NORMAL, SELECTED, CORRECT, WRONG }

@Composable
private fun OptionRow(text: String, state: OptionState, enabled: Boolean, onClick: () -> Unit) {
    val borderColor = when (state) {
        OptionState.NORMAL -> LinguaColors.Locked
        OptionState.SELECTED -> LinguaColors.Violet
        OptionState.CORRECT -> LinguaColors.Green
        OptionState.WRONG -> LinguaColors.Red
    }
    val background = when (state) {
        OptionState.SELECTED -> Color(0xFFEDE8FF)
        OptionState.CORRECT -> Color(0xFFD7FFB8)
        OptionState.WRONG -> Color(0xFFFFDFE0)
        else -> Color.White
    }
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 5.dp)
            .clip(RoundedCornerShape(14.dp))
            .border(2.dp, borderColor, RoundedCornerShape(14.dp))
            .background(background)
            .clickable(enabled = enabled, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 14.dp),
    ) {
        Text(text, fontSize = 17.sp, color = LinguaColors.Ink)
    }
}

@Composable
private fun ChoiceView(
    prompt: String,
    options: List<String>,
    correctIndex: Int,
    checked: Boolean,
    onPick: (Int) -> Unit,
) {
    var selected by remember { mutableStateOf<Int?>(null) }
    Column {
        Text(prompt, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = LinguaColors.Ink)
        Spacer(Modifier.height(16.dp))
        options.forEachIndexed { index, option ->
            val state = when {
                checked && index == correctIndex -> OptionState.CORRECT
                checked && index == selected -> OptionState.WRONG
                index == selected -> OptionState.SELECTED
                else -> OptionState.NORMAL
            }
            OptionRow(text = option, state = state, enabled = !checked) {
                selected = index
                onPick(index)
            }
        }
    }
}

@Composable
private fun TypedView(prompt: String, enabled: Boolean, onChange: (String) -> Unit) {
    var value by remember { mutableStateOf("") }
    Column {
        Text(prompt, fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = LinguaColors.Ink)
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(
            value = value,
            onValueChange = {
                value = it
                onChange(it)
            },
            enabled = enabled,
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text(stringResource(R.string.lesson_type_answer)) },
            singleLine = false,
        )
    }
}

@Composable
private fun ListenView(
    audio: String,
    localeTag: String,
    container: AppContainer,
    enabled: Boolean,
    onChange: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var value by remember { mutableStateOf("") }
    LaunchedEffect(audio) {
        val rate = container.settings.settings.first().speechRate
        container.tts.speak(audio, localeTag, rate)
    }
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        PlayCircle(onClick = {
            scope.launch {
                val rate = container.settings.settings.first().speechRate
                container.tts.speak(audio, localeTag, rate)
            }
        })
        Spacer(Modifier.height(16.dp))
        Text(stringResource(R.string.lesson_listening), color = LinguaColors.Muted)
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = value,
            onValueChange = {
                value = it
                onChange(it)
            },
            enabled = enabled,
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text(stringResource(R.string.lesson_type_answer)) },
        )
    }
}

@Composable
private fun PlayCircle(onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .size(96.dp)
            .clip(CircleShape)
            .background(LinguaColors.Violet)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(Icons.Filled.PlayArrow, contentDescription = stringResource(R.string.lesson_play_audio), tint = Color.White, modifier = Modifier.size(48.dp))
    }
}

@Composable
private fun ReorderView(words: List<String>, enabled: Boolean, onDraft: (Answer) -> Unit) {
    var picked by remember { mutableStateOf(listOf<Int>()) }
    Column {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(60.dp)
                .border(2.dp, LinguaColors.Locked, RoundedCornerShape(14.dp))
                .padding(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                picked.forEach { index ->
                    WordChip(text = words[index], filled = true) {
                        if (enabled) {
                            picked = picked - index
                            onDraft(Answer.Words(picked.map { words[it] }))
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(20.dp))
        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            words.indices.filter { it !in picked }.forEach { index ->
                WordChip(text = words[index], filled = false) {
                    if (enabled) {
                        picked = picked + index
                        onDraft(Answer.Words(picked.map { words[it] }))
                    }
                }
            }
        }
    }
}

@Composable
private fun WordChip(text: String, filled: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(12.dp))
            .border(2.dp, if (filled) LinguaColors.Violet else LinguaColors.Locked, RoundedCornerShape(12.dp))
            .background(if (filled) Color(0xFFEDE8FF) else Color.White)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Text(text, fontSize = 16.sp, color = LinguaColors.Ink)
    }
}

@Composable
private fun SpeakView(
    exercise: Speak,
    localeTag: String,
    container: AppContainer,
    enabled: Boolean,
    onDraft: (Answer) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val available = remember { speechAvailable(context) }
    var listening by remember { mutableStateOf(false) }
    var heard by remember { mutableStateOf("") }
    var typed by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<Int?>(null) }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) listening = true
    }

    LaunchedEffect(listening) {
        if (!listening) return@LaunchedEffect
        error = null
        listenOnce(context, localeTag).collect { event ->
            when (event) {
                is SpeechEvent.Partial -> heard = event.text
                is SpeechEvent.Final -> {
                    heard = event.text
                    onDraft(Answer.Speech(event.text))
                }
                is SpeechEvent.Failed -> error = event.code
                SpeechEvent.Ready -> Unit
            }
        }
        listening = false
    }

    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
        Text(
            exercise.target,
            fontSize = 24.sp,
            fontWeight = FontWeight.Bold,
            textAlign = TextAlign.Center,
            color = LinguaColors.Ink,
        )
        Spacer(Modifier.height(6.dp))
        Text(exercise.translation, color = LinguaColors.Muted, textAlign = TextAlign.Center)
        Spacer(Modifier.height(20.dp))
        TextButton(onClick = {
            scope.launch {
                val rate = container.settings.settings.first().speechRate
                container.tts.speak(exercise.target, localeTag, rate)
            }
        }) {
            Icon(Icons.Filled.PlayArrow, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(stringResource(R.string.lesson_play_audio))
        }
        Spacer(Modifier.height(20.dp))

        if (available) {
            Box(
                modifier = Modifier
                    .size(84.dp)
                    .clip(CircleShape)
                    .background(if (listening) LinguaColors.Red else LinguaColors.Green)
                    .clickable(enabled = enabled && !listening) {
                        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                            PackageManager.PERMISSION_GRANTED
                        if (granted) listening = true else permission.launch(Manifest.permission.RECORD_AUDIO)
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Mic, contentDescription = stringResource(R.string.lesson_tap_speak), tint = Color.White, modifier = Modifier.size(40.dp))
            }
            Spacer(Modifier.height(10.dp))
            Text(
                if (listening) stringResource(R.string.lesson_speak_hint) else stringResource(R.string.lesson_tap_speak),
                color = LinguaColors.Muted,
            )
            if (heard.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(stringResource(R.string.lesson_heard, heard), fontWeight = FontWeight.SemiBold)
            }
            error?.let {
                Spacer(Modifier.height(6.dp))
                Text("Error $it", color = LinguaColors.Red)
            }
        } else {
            Text(stringResource(R.string.lesson_speech_unavailable), color = LinguaColors.Red, textAlign = TextAlign.Center)
        }

        // Typed fallback: used when no recogniser exists or the learner prefers typing.
        Spacer(Modifier.height(16.dp))
        OutlinedTextField(
            value = typed,
            onValueChange = {
                typed = it
                onDraft(Answer.Speech(it))
            },
            enabled = enabled,
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text(stringResource(R.string.lesson_type_answer)) },
        )
    }
}

@Composable
private fun MatchView(
    pairs: List<Pair<String, String>>,
    enabled: Boolean,
    onDraft: (Answer) -> Unit,
) {
    val rights = remember { pairs.map { it.second }.shuffled() }
    val matches = remember { mutableStateMapOf<String, String>() }
    var selectedLeft by remember { mutableStateOf<String?>(null) }

    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.weight(1f)) {
            pairs.forEach { (left, _) ->
                val matched = matches[left]
                OptionRow(
                    text = left,
                    state = when {
                        selectedLeft == left -> OptionState.SELECTED
                        matched != null -> OptionState.CORRECT
                        else -> OptionState.NORMAL
                    },
                    enabled = enabled,
                ) {
                    if (matched != null) {
                        matches.remove(left)
                        onDraft(Answer.Pairs(matches.toMap()))
                    } else {
                        selectedLeft = left
                    }
                }
            }
        }
        Column(Modifier.weight(1f)) {
            rights.forEach { right ->
                val used = matches.containsValue(right)
                OptionRow(
                    text = right,
                    state = if (used) OptionState.CORRECT else OptionState.NORMAL,
                    enabled = enabled && !used && selectedLeft != null,
                ) {
                    val left = selectedLeft ?: return@OptionRow
                    matches[left] = right
                    selectedLeft = null
                    onDraft(Answer.Pairs(matches.toMap()))
                }
            }
        }
    }
}
