package com.linguapath.app.ui.onboarding

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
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

/** Shown once, on first launch: a friendly hero with the mascot, then the language choices. */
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
            .background(LinguaColors.Violet),
    ) {
        // Hero: app name, a speech bubble and the mascot.
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(start = 24.dp, end = 24.dp, top = 48.dp, bottom = 24.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                stringResource(R.string.app_name),
                color = Color.White,
                fontWeight = FontWeight.ExtraBold,
                fontSize = 26.sp,
            )
            Text(
                stringResource(R.string.onboarding_tagline),
                color = Color.White.copy(alpha = 0.85f),
                fontSize = 14.sp,
            )
            Spacer(Modifier.height(16.dp))
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(18.dp))
                    .background(Color.White)
                    .padding(horizontal = 18.dp, vertical = 10.dp),
            ) {
                Text(
                    stringResource(R.string.onboarding_bubble),
                    color = LinguaColors.Ink,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 18.sp,
                )
            }
            Mascot(diameter = 150.dp)
        }

        // Sheet with the choices.
        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 32.dp, topEnd = 32.dp))
                .background(LinguaColors.Surface)
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(stringResource(R.string.onboarding_title), fontSize = 24.sp, fontWeight = FontWeight.ExtraBold)
            Text(stringResource(R.string.onboarding_subtitle), color = LinguaColors.Muted, fontSize = 14.sp)

            Spacer(Modifier.height(4.dp))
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

            Spacer(Modifier.height(8.dp))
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
}
