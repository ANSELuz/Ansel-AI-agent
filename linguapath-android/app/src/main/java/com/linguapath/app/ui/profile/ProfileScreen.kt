package com.linguapath.app.ui.profile

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.courseLanguages
import com.linguapath.app.data.model.languageSelfNames
import com.linguapath.app.data.model.nativeOptionsFor
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.ProgressBar
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.findActivity
import com.linguapath.app.ui.leaderboard.RankingSection
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.launch
import androidx.compose.foundation.clickable
import androidx.compose.runtime.collectAsState
import com.linguapath.app.BuildConfig
import com.linguapath.app.ui.energy.EnergyLine

private val LEVELS = listOf("A1", "A2", "B1", "B2", "C1", "C2")
private val GOALS = listOf(5, 10, 15, 30)

@Composable
fun ProfileScreen(
    container: AppContainer,
    settings: Settings,
    onOpenLeaderboard: () -> Unit = {},
    onOpenAdmin: () -> Unit = {},
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var apiKeyInput by remember { mutableStateOf("") }
    var keySaved by remember { mutableStateOf(container.apiKeys.get() != null) }
    var rate by remember(settings.speechRate) { mutableFloatStateOf(settings.speechRate) }
    var targetProgress by remember { mutableFloatStateOf(0f) }
    var keyMessage by remember { mutableStateOf<String?>(null) }
    val keyFailedText = stringResource(R.string.profile_api_key_failed)

    LaunchedEffect(settings.language, settings.nativeLanguage, settings.targetCefr) {
        val path = container.courses.learningPath(settings.language, settings.nativeLanguage)
        val levels = LEVELS.subList(0, LEVELS.indexOf(settings.targetCefr).coerceAtLeast(0) + 1)
        val scoped = path.filter { it.cefr in levels }
        val done = container.progress.observeLessonProgress(settings.language)
        done.collect { progress ->
            targetProgress = if (scoped.isEmpty()) 0f else
                scoped.count { it.key in progress }.toFloat() / scoped.size
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        SectionTitle(stringResource(R.string.profile_title))

        Text(stringResource(R.string.profile_language), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            courseLanguages.forEach { code ->
                FilterChip(
                    selected = settings.language == code,
                    onClick = {
                        scope.launch {
                            container.settings.setLanguage(code)
                            // A learner never studies in the language they already speak: move the other choice.
                            if (settings.nativeLanguage == code) {
                                container.settings.setNativeLanguage(nativeOptionsFor(code).first())
                                context.findActivity()?.recreate()
                            }
                        }
                    },
                    label = { Text(languageSelfNames.getValue(code)) },
                )
            }
        }

        Text(stringResource(R.string.profile_native), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            nativeOptionsFor(settings.language).forEach { code ->
                FilterChip(
                    selected = settings.nativeLanguage == code,
                    onClick = {
                        if (settings.nativeLanguage != code) {
                            scope.launch {
                                container.settings.setNativeLanguage(code)
                                // The interface language follows this choice, so the activity is rebuilt.
                                context.findActivity()?.recreate()
                            }
                        }
                    },
                    label = { Text(languageSelfNames.getValue(code)) },
                )
            }
        }

        Text(stringResource(R.string.profile_target), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            LEVELS.forEach { level ->
                FilterChip(
                    selected = settings.targetCefr == level,
                    onClick = { scope.launch { container.settings.setTargetCefr(level) } },
                    label = { Text(level) },
                )
            }
        }
        Text(
            stringResource(R.string.profile_progress_to_target, settings.targetCefr),
            color = LinguaColors.Muted,
            fontSize = 13.sp,
        )
        ProgressBar(progress = targetProgress)

        Text(stringResource(R.string.profile_daily_goal, settings.dailyGoalMinutes), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            GOALS.forEach { minutes ->
                FilterChip(
                    selected = settings.dailyGoalMinutes == minutes,
                    onClick = { scope.launch { container.settings.setDailyGoal(minutes) } },
                    label = { Text("$minutes") },
                )
            }
        }

        Text(stringResource(R.string.profile_speech_rate) + " · " + "%.1f".format(rate), fontWeight = FontWeight.SemiBold)
        Slider(
            value = rate,
            onValueChange = { rate = it },
            onValueChangeFinished = { scope.launch { container.settings.setSpeechRate(rate) } },
            valueRange = 0.5f..1.2f,
        )

        Spacer(Modifier.height(8.dp))
        SectionTitle(stringResource(R.string.profile_api_key))
        Text(
            "Used only by the AI tutor. Requests go directly from this device to the Anthropic API.",
            color = LinguaColors.Muted,
            fontSize = 13.sp,
        )
        OutlinedTextField(
            value = apiKeyInput,
            onValueChange = { apiKeyInput = it },
            modifier = Modifier.fillMaxWidth(),
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            placeholder = { Text("sk-ant-…") },
        )
        PrimaryButton(
            text = stringResource(R.string.profile_save),
            enabled = apiKeyInput.isNotBlank(),
            color = LinguaColors.Green,
            onClick = {
                val saved = container.apiKeys.save(apiKeyInput)
                keySaved = saved
                keyMessage = if (saved) null else keyFailedText
                if (saved) apiKeyInput = ""
            },
        )
        if (keySaved) {
            Text(stringResource(R.string.profile_api_key_saved), color = LinguaColors.GreenDark, fontWeight = FontWeight.SemiBold)
            TextButton(onClick = {
                container.apiKeys.clear()
                keySaved = false
            }) {
                Text(stringResource(R.string.profile_api_key_clear), color = LinguaColors.Red)
            }
        }
        keyMessage?.let { Text(it, color = LinguaColors.Red) }

        Spacer(Modifier.height(16.dp))
        SectionTitle(stringResource(R.string.energy_title))
        val energy by container.economy.state.collectAsState(initial = null)
        energy?.let { EnergyLine(it) }
        if (BuildConfig.DEBUG && container.economy === container.localEnergy) {
            TextButton(onClick = { scope.launch { container.localEnergy.grantVip(30) } }) {
                Text(stringResource(R.string.energy_debug_vip))
            }
        }

        Spacer(Modifier.height(16.dp))
        RankingSection(container = container, onOpenLeaderboard = onOpenLeaderboard)

        Spacer(Modifier.height(16.dp))
        Text("⬢ ${settings.gems}", color = LinguaColors.Violet, fontWeight = FontWeight.Bold, fontSize = 18.sp)

        // Hidden entry to the administrator sign-in: seven taps on the version line.
        var versionTaps by remember { mutableStateOf(0) }
        Spacer(Modifier.height(24.dp))
        Text(
            "${stringResource(R.string.app_name)} ${BuildConfig.VERSION_NAME}",
            color = LinguaColors.Muted,
            fontSize = 12.sp,
            modifier = Modifier.clickable {
                versionTaps++
                if (versionTaps >= ADMIN_TAPS) {
                    versionTaps = 0
                    onOpenAdmin()
                }
            },
        )
    }
}

private const val ADMIN_TAPS = 7
