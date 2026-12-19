package com.linguapath.app.ui.tutor

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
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
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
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
import com.linguapath.app.ai.ChatTurn
import com.linguapath.app.ai.TutorPrompts
import com.linguapath.app.data.model.languageNameFor
import com.linguapath.app.data.repo.EnergyGate
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.Mascot
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.energy.EnergyLine
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.launch

private data class Bubble(val fromUser: Boolean, val text: String)

/** A practice topic on the tutor's home screen. The tutor plays [role] in the [scene]. */
private data class TutorTopic(
    val titleRes: Int,
    val emoji: String,
    val tint: Color,
    val level: Int,
    val minutes: Int,
    val scene: String,
    val role: String,
)

private val tutorTopics = listOf(
    TutorTopic(R.string.tutor_topic_cafe, "☕", Color(0xFFFFE9B0), 1, 4, "ordering a coffee at a café", "You play the barista."),
    TutorTopic(R.string.tutor_topic_transport, "🚌", Color(0xFFDCEBFF), 1, 4, "buying a ticket and asking about a bus route", "You play the ticket seller."),
    TutorTopic(R.string.tutor_topic_directions, "🗺️", Color(0xFFE2F7E7), 1, 4, "asking a stranger for directions to the station", "You play the stranger."),
    TutorTopic(R.string.tutor_topic_restaurant, "🍽️", Color(0xFFFFE0D0), 2, 5, "ordering dinner at a restaurant", "You play the waiter."),
    TutorTopic(R.string.tutor_topic_hotel, "🛎️", Color(0xFFEDE8FF), 2, 5, "checking into a hotel", "You play the receptionist."),
    TutorTopic(R.string.tutor_topic_luggage, "🧳", Color(0xFFFFE0E6), 3, 6, "reporting lost luggage at the airport", "You play the airline clerk."),
)

private val heroTint = Color(0xFFEDE8FF)

private fun gateMessage(context: Context, gate: EnergyGate): String = when (gate) {
    is EnergyGate.NoEnergy -> context.getString(R.string.energy_no_energy, gate.energy, gate.cost)
    else -> context.getString(R.string.energy_offline)
}

private fun topicPrompt(topic: TutorTopic, languageName: String): String =
    "Let's roleplay ${topic.scene} in $languageName. ${topic.role} Start with one line."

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
    // The home screen (plan and topics) shows until a conversation starts.
    val inChat = messages.isNotEmpty() || busy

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
            .imePadding(),
    ) {
        energy?.let {
            Box(Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) { EnergyLine(it) }
        }

        when {
            !hasKey -> EmptyState(stringResource(R.string.tutor_no_key))
            inChat -> {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        stringResource(R.string.tutor_title),
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 22.sp,
                    )
                    QuickChip(stringResource(R.string.tutor_new_topic)) {
                        if (!busy) messages.clear()
                    }
                }

                LazyColumn(
                    state = listState,
                    modifier = Modifier
                        .weight(1f)
                        .padding(horizontal = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(messages) { bubble ->
                        MessageBubble(bubble)
                    }
                    if (busy) {
                        item {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(modifier = Modifier.height(20.dp))
                                Spacer(Modifier.width(8.dp))
                                Text(stringResource(R.string.tutor_thinking), color = LinguaColors.Muted)
                            }
                        }
                    }
                }

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 12.dp, vertical = 10.dp),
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
            else -> TutorHome(
                onStartSession = { send("Let's roleplay a short everyday dialogue in $languageName. Start with one line.") },
                onTopic = { topic -> send(topicPrompt(topic, languageName)) },
            )
        }
    }
}

/** Home screen: today's plan with the mascot, then a list of practice topics. */
@Composable
private fun TutorHome(onStartSession: () -> Unit, onTopic: (TutorTopic) -> Unit) {
    Column(Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(heroTint)
                .padding(horizontal = 20.dp, vertical = 16.dp),
        ) {
            Text(stringResource(R.string.tutor_title), fontWeight = FontWeight.ExtraBold, fontSize = 26.sp)
            Text(stringResource(R.string.tutor_plan_title), fontSize = 16.sp, color = LinguaColors.Ink)
            Spacer(Modifier.height(12.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .weight(1f)
                        .clip(RoundedCornerShape(18.dp))
                        .background(Color.White)
                        .padding(14.dp),
                ) {
                    Text(
                        stringResource(R.string.tutor_plan_card),
                        color = LinguaColors.Purple,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 15.sp,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Mascot(diameter = 110.dp)
            }
            Spacer(Modifier.height(16.dp))
            PrimaryButton(text = stringResource(R.string.tutor_start_session), onClick = onStartSession)
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .clip(RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp))
                .background(Color.White)
                .padding(horizontal = 16.dp),
        ) {
            SectionTitle(stringResource(R.string.tutor_topics), modifier = Modifier.padding(top = 12.dp))
            LazyColumn(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                contentPadding = PaddingValues(bottom = 24.dp),
            ) {
                items(tutorTopics) { topic ->
                    TopicCard(topic = topic, onClick = { onTopic(topic) })
                }
            }
        }
    }
}

@Composable
private fun TopicCard(topic: TutorTopic, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .border(2.dp, LinguaColors.Locked, RoundedCornerShape(20.dp))
            .background(Color.White)
            .clickable(onClick = onClick)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(64.dp)
                .clip(RoundedCornerShape(16.dp))
                .background(topic.tint),
            contentAlignment = Alignment.Center,
        ) {
            Text(topic.emoji, fontSize = 30.sp)
        }
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(topic.titleRes), fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Spacer(Modifier.height(6.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                LevelBars(level = topic.level)
                Spacer(Modifier.width(12.dp))
                Text(
                    "⏱ " + stringResource(R.string.minutes_short, topic.minutes),
                    color = LinguaColors.Muted,
                    fontSize = 13.sp,
                )
            }
        }
    }
}

@Composable
private fun LevelBars(level: Int) {
    Row(horizontalArrangement = Arrangement.spacedBy(3.dp)) {
        repeat(3) { index ->
            Box(
                modifier = Modifier
                    .width(6.dp)
                    .height(16.dp)
                    .clip(RoundedCornerShape(3.dp))
                    .background(if (index < level) LinguaColors.Green else LinguaColors.Locked),
            )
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
