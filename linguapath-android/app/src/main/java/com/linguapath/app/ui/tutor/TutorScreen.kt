package com.linguapath.app.ui.tutor

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import com.linguapath.app.data.model.languageNameFor
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.ai.ChatTurn
import com.linguapath.app.ai.TutorPrompts
import com.linguapath.app.data.repo.EnergyGate
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.energy.EnergyLine
import com.linguapath.app.ui.theme.LinguaColors
import android.content.Context
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.launch

private data class Bubble(val fromUser: Boolean, val text: String)

private fun gateMessage(context: Context, gate: EnergyGate): String = when (gate) {
    is EnergyGate.NoEnergy -> context.getString(R.string.energy_no_energy, gate.energy, gate.cost)
    else -> context.getString(R.string.energy_offline)
}

@Composable
fun TutorScreen(container: AppContainer, settings: Settings) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val messages = remember { mutableStateListOf<Bubble>() }
    var input by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()
    val hasKey = remember { container.tutor.hasKey() }
    val languageName = languageNameFor(settings.language)
    val energy by container.economy.state.collectAsState(initial = null)

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) listState.animateScrollToItem(messages.size - 1)
    }

    fun send(text: String) {
        val clean = text.trim()
        if (clean.isEmpty() || busy) return
        messages += Bubble(fromUser = true, text = clean)
        input = ""
        busy = true
        scope.launch {
            // Each message costs energy; the server decides and charges it.
            val gate = container.economy.spendAiMessage()
            if (gate !is EnergyGate.Allowed) {
                messages += Bubble(fromUser = false, text = gateMessage(context, gate))
                busy = false
                return@launch
            }
            val turns = messages.map { ChatTurn(if (it.fromUser) "user" else "assistant", it.text) }
            val reply = runCatching {
                container.tutor.chat(
                    model = settings.tutorModel,
                    system = TutorPrompts.system(languageName, languageNameFor(settings.nativeLanguage), settings.targetCefr),
                    turns = turns,
                )
            }
            messages += Bubble(
                fromUser = false,
                text = reply.getOrElse { "⚠ ${it.message ?: "Unknown error"}" },
            )
            busy = false
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LinguaColors.Background)
            .imePadding()
            .padding(horizontal = 12.dp),
    ) {
        Text(
            stringResource(R.string.tutor_title),
            fontWeight = FontWeight.ExtraBold,
            fontSize = 22.sp,
            modifier = Modifier.padding(vertical = 12.dp),
        )
        energy?.let { EnergyLine(it) }

        if (!hasKey) {
            EmptyState(stringResource(R.string.tutor_no_key))
            return@Column
        }

        LazyColumn(
            state = listState,
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (messages.isEmpty()) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        QuickChip(stringResource(R.string.tutor_quick_correct)) {
                            send("Please correct my English sentence and explain the mistake briefly: ")
                        }
                        QuickChip(stringResource(R.string.tutor_quick_explain)) {
                            send("Explain the most important grammar point for my level in $languageName.")
                        }
                        QuickChip(stringResource(R.string.tutor_quick_roleplay)) {
                            send("Let's roleplay a short everyday dialogue in $languageName. Start with one line.")
                        }
                    }
                }
            }
            items(messages) { bubble ->
                MessageBubble(bubble)
            }
            if (busy) {
                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        CircularProgressIndicator(modifier = Modifier.height(20.dp))
                        Spacer(Modifier.height(0.dp))
                        Text(" ${stringResource(R.string.tutor_thinking)}", color = LinguaColors.Muted)
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                modifier = Modifier.weight(1f),
                placeholder = { Text(stringResource(R.string.tutor_hint)) },
                maxLines = 4,
            )
            IconButton(onClick = { send(input) }, enabled = input.isNotBlank() && !busy) {
                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = stringResource(R.string.tutor_send))
            }
        }
    }
}

@Composable
private fun QuickChip(text: String, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(20.dp))
            .border(2.dp, LinguaColors.Violet, RoundedCornerShape(20.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Text(text, color = LinguaColors.Violet, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
    }
}

@Composable
private fun MessageBubble(bubble: Bubble) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = if (bubble.fromUser) Arrangement.End else Arrangement.Start,
    ) {
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(16.dp))
                .background(if (bubble.fromUser) LinguaColors.Violet else Color.White)
                .padding(horizontal = 14.dp, vertical = 10.dp),
        ) {
            Text(
                bubble.text,
                color = if (bubble.fromUser) Color.White else LinguaColors.Ink,
                fontSize = 15.sp,
            )
        }
    }
}