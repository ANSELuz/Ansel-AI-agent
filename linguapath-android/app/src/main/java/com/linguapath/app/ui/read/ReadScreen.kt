@file:OptIn(ExperimentalLayoutApi::class)

package com.linguapath.app.ui.read

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.Story
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.theme.LinguaColors

@Composable
fun ReadScreen(container: AppContainer, settings: Settings) {
    val stories by produceState<List<Story>?>(initialValue = null, settings.language, settings.nativeLanguage) {
        value = container.courses.stories(settings.language, settings.nativeLanguage, null)
    }
    var openStory by remember { mutableStateOf<Story?>(null) }
    BackHandler(enabled = openStory != null) { openStory = null }

    val list = stories
    val story = openStory
    when {
        list == null -> Unit
        story != null -> StoryReader(story = story, onBack = { openStory = null })
        list.isEmpty() -> EmptyState("—")
        else -> LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .background(LinguaColors.Background),
            contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                SectionTitle(stringResource(R.string.read_title))
            }
            items(list, key = { it.id }) { item ->
                StoryCard(item = item, onClick = { openStory = item })
            }
        }
    }
}

@Composable
private fun StoryCard(item: Story, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(Color.White)
            .border(2.dp, LinguaColors.Locked, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(16.dp),
    ) {
        Column {
            Text(item.cefr, color = LinguaColors.Purple, fontWeight = FontWeight.ExtraBold)
            Spacer(Modifier.height(4.dp))
            Text(item.title, fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Spacer(Modifier.height(4.dp))
            Text(item.text.take(90) + "…", color = LinguaColors.Muted)
        }
    }
}

@Composable
private fun StoryReader(story: Story, onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    var lookup by remember(story.id) { mutableStateOf<String?>(null) }
    val answers = remember(story.id) { mutableStateListOf<Int?>(*Array(story.questions.size) { null }) }
    var checked by remember(story.id) { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
    ) {
        Text(story.title, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp)
        Spacer(Modifier.height(4.dp))
        Text(stringResource(R.string.read_tap_hint), color = LinguaColors.Muted, fontSize = 13.sp)
        Spacer(Modifier.height(16.dp))

        // Each word is tappable; the gloss comes from the story's own glossary.
        FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            story.text.split(' ').forEach { raw ->
                val word = raw.trim { !it.isLetter() && it != '\'' && it != '’' }
                val gloss = story.glossary[word.lowercase()]
                Text(
                    raw,
                    fontSize = 18.sp,
                    color = if (lookup == word && word.isNotEmpty()) LinguaColors.Violet else LinguaColors.Ink,
                    fontWeight = if (gloss != null) FontWeight.SemiBold else FontWeight.Normal,
                    modifier = Modifier.clickable(enabled = word.isNotEmpty()) {
                        lookup = if (lookup == word) null else word
                    },
                )
            }
        }

        lookup?.let { word ->
            Spacer(Modifier.height(12.dp))
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color(0xFFEDE8FF))
                    .padding(12.dp),
            ) {
                Text(
                    "$word — ${story.glossary[word.lowercase()] ?: "—"}",
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }

        Spacer(Modifier.height(24.dp))
        SectionTitle(stringResource(R.string.read_questions))
        story.questions.forEachIndexed { qIndex, question ->
            Text("${qIndex + 1}. ${question.prompt}", fontWeight = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            question.options.forEachIndexed { optionIndex, option ->
                val selected = answers[qIndex] == optionIndex
                val correct = checked && optionIndex == question.answer
                val wrong = checked && selected && optionIndex != question.answer
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .border(
                            2.dp,
                            when {
                                correct -> LinguaColors.Green
                                wrong -> LinguaColors.Red
                                selected -> LinguaColors.Violet
                                else -> LinguaColors.Locked
                            },
                            RoundedCornerShape(12.dp),
                        )
                        .background(Color.White)
                        .clickable(enabled = !checked) { answers[qIndex] = optionIndex }
                        .padding(14.dp),
                ) {
                    Text(option)
                }
            }
            Spacer(Modifier.height(14.dp))
        }

        if (!checked) {
            com.linguapath.app.ui.components.PrimaryButton(
                text = stringResource(R.string.lesson_check),
                onClick = { checked = true },
                enabled = answers.all { it != null },
                color = LinguaColors.Green,
            )
        } else {
            val score = story.questions.indices.count { answers[it] == story.questions[it].answer }
            Text(
                "$score / ${story.questions.size}",
                fontWeight = FontWeight.ExtraBold,
                fontSize = 24.sp,
                color = LinguaColors.GreenDark,
            )
        }
    }
}
