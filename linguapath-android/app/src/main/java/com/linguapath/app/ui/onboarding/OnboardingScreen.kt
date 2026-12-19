package com.linguapath.app.ui.onboarding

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
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.courseLanguages
import com.linguapath.app.data.model.languageSelfNames
import com.linguapath.app.data.model.nativeOptionsFor
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.Mascot
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.findActivity
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.launch

/** Shown once, on first launch: the language to learn and the learner's own language. */
@Composable
fun OnboardingScreen(container: AppContainer, initial: Settings) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var learning by remember { mutableStateOf(initial.language) }
    var chosenNative by remember { mutableStateOf(initial.nativeLanguage) }
    val natives = nativeOptionsFor(learning)
    val native = if (chosenNative in natives) chosenNative else natives.first()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Spacer(Modifier.height(12.dp))
        Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            Mascot(diameter = 150.dp)
        }
        Spacer(Modifier.height(8.dp))
        Text(stringResource(R.string.onboarding_title), fontSize = 26.sp, fontWeight = FontWeight.Bold)
        Text(stringResource(R.string.onboarding_subtitle), color = LinguaColors.Muted, fontSize = 14.sp)

        Spacer(Modifier.height(12.dp))
        Text(stringResource(R.string.onboarding_learn), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            courseLanguages.forEach { code ->
                FilterChip(
                    selected = learning == code,
                    onClick = { learning = code },
                    label = { Text(languageSelfNames.getValue(code)) },
                )
            }
        }

        Text(stringResource(R.string.onboarding_native), fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            natives.forEach { code ->
                FilterChip(
                    selected = native == code,
                    onClick = { chosenNative = code },
                    label = { Text(languageSelfNames.getValue(code)) },
                )
            }
        }
        Text(stringResource(R.string.onboarding_native_hint), color = LinguaColors.Muted, fontSize = 13.sp)

        Spacer(Modifier.height(16.dp))
        PrimaryButton(
            text = stringResource(R.string.onboarding_start),
            onClick = {
                scope.launch {
                    container.settings.completeOnboarding(learning, native)
                    // The interface language may have changed: rebuild the activity so every screen uses it.
                    context.findActivity()?.recreate()
                }
            },
        )
    }
}
