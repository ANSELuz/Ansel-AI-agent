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
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.model.Story
import com.linguapath.app.data.settings.ReadingProgress
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.learn.levelTitle
import com.linguapath.app.ui.theme.LinguaColors
import kotlin.math.max

@Composable
fun ReadScreen(container: AppContainer, settings: Settings) {
    val context = LocalContext.current
    val stories by produceState<List<Story>?>(initialValue = null, settings.language, settings.nativeLanguage) {
        value = container.courses.stories(settings.language, settings.nativeLanguage, null)
    }
    var openStory by remember { mutableStateOf<Story?>(null) }
    // Bumped whenever a story closes, so the library re-reads the saved progress.
    var version by remember { mutableIntStateOf(0) }
    BackHandler(enabled = openStory != null) { openStory = null }

    val list = stories
    val story = openStory
    when {
        list == null -> Unit
        story != null -> StoryReader(
            story = story,
            onBack = {
                openStory = null
                version++
            },
        )
        list.isEmpty() -> EmptyState("—")
        else -> ReadLibrary(
            stories = list,
            version = version,
            onOpen = { chosen ->
                ReadingProgress.setLastOpened(context, chosen.id)
                openStory = chosen
            },
        )
    }
}

@Composable
private fun ReadLibrary(stories: List<Story>, version: Int, onOpen: (Story) -> Unit) {
    val context = LocalContext.current
    var searching by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var onlyFinished by remember { mutableStateOf(false) }

    val finished = remember(stories, version) {
        stories.filter { ReadingProgress.isFinished(context, it.id) }.map { it.id }.toSet()
    }
    val progress = remember(stories, version) {
        stories.associate { it.id to ReadingProgress.progress(context, it.id) }
    }
    val lastId = remember(version) { ReadingProgress.lastOpened(context) }
    val continueStory = stories.firstOrNull { it.id == lastId && it.id !in finished }
    val coverIndex = remember(stories) { stories.withIndex().associate { (index, story) -> story.id to index } }

    val shown = stories.filter { story ->
        (query.isBlank() || story.title.contains(query.trim(), ignoreCase = true)) &&
            (!onlyFinished || story.id in finished)
    }

    Box(Modifier.fillMaxSize().background(LinguaColors.Background)) {
        Column(Modifier.fillMaxSize().padding(top = 12.dp)) {
            Text(
                stringResource(R.string.read_title),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 24.sp,
                modifier = Modifier.padding(horizontal = 16.dp),
            )
            Spacer(Modifier.height(10.dp))
            Row(
                modifier = Modifier.padding(horizontal = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                FilterPill(stringResource(R.string.read_search), selected = searching) {
                    searching = !searching
                    if (!searching) query = ""
                }
                FilterPill(stringResource(R.string.read_finished), selected = onlyFinished) {
                    onlyFinished = !onlyFinished
                }
            }
            if (searching) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    singleLine = true,
                    placeholder = { Text(stringResource(R.string.read_search_hint)) },
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 8.dp),
                )
            }

            if (shown.isEmpty()) {
                EmptyState(stringResource(R.string.read_nothing))
            } else {
                LazyColumn(
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(
                        top = 12.dp,
                        bottom = if (continueStory != null) 130.dp else 24.dp,
                    ),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                ) {
                    shown.groupBy { it.cefr }.forEach { (cefr, group) ->
                        item(key = "level-$cefr") {
                            SectionTitle(
                                "$cefr · ${levelTitle(cefr)}",
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                        item(key = "row-$cefr") {
                            LazyRow(
                                contentPadding = PaddingValues(horizontal = 16.dp),
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                            ) {
                                items(group, key = { it.id }) { story ->
                                    StoryCard(
                                        story = story,
                                        cover = coverIndex.getValue(story.id),
                                        progress = progress[story.id] ?: 0f,
                                        finished = story.id in finished,
                                        onClick = { onOpen(story) },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        continueStory?.let { story ->
            ContinueBanner(
                story = story,
                cover = coverIndex.getValue(story.id),
                progress = progress[story.id] ?: 0f,
                onOpen = { onOpen(story) },
                modifier = Modifier.align(Alignment.BottomCenter),
            )
        }
    }
}

@Composable
private fun FilterPill(text: String, selected: Boolean, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(50))
            .background(if (selected) LinguaColors.Violet else Color.White)
            .border(2.dp, if (selected) LinguaColors.Violet else LinguaColors.Locked, RoundedCornerShape(50))
            .clickable(onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        Text(
            text,
            color = if (selected) Color.White else LinguaColors.Ink,
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
        )
    }
}

@Composable
private fun StoryCard(
    story: Story,
    cover: Int,
    progress: Float,
    finished: Boolean,
    onClick: () -> Unit,
) {
    Column(
        modifier = Modifier
            .width(140.dp)
            .clickable(onClick = onClick),
    ) {
        Box(Modifier.fillMaxWidth().height(184.dp)) {
            StoryCover(story = story, index = cover, modifier = Modifier.fillMaxSize())
            if (finished) {
                Text(
                    "✓",
                    color = LinguaColors.Ink,
                    fontWeight = FontWeight.ExtraBold,
                    fontSize = 14.sp,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(8.dp)
                        .clip(CircleShape)
                        .background(LinguaColors.Gold)
                        .padding(horizontal = 7.dp, vertical = 1.dp),
                )
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            story.title,
            fontWeight = FontWeight.Bold,
            fontSize = 14.sp,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            "${story.cefr} · ${stringResource(R.string.minutes_short, readingMinutes(story))}",
            color = LinguaColors.Muted,
            fontSize = 12.sp,
        )
        if (progress > 0f && !finished) {
            Spacer(Modifier.height(6.dp))
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp)),
                color = LinguaColors.Violet,
                trackColor = LinguaColors.Locked,
            )
        }
    }
}

@Composable
private fun ContinueBanner(
    story: Story,
    cover: Int,
    progress: Float,
    onOpen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .fillMaxWidth()
            .padding(16.dp)
            .shadow(8.dp, RoundedCornerShape(22.dp))
            .clip(RoundedCornerShape(22.dp))
            .background(Color.White)
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        StoryCover(story = story, index = cover, modifier = Modifier.size(60.dp), emojiSize = 24.sp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(stringResource(R.string.read_continue), color = LinguaColors.Muted, fontSize = 12.sp)
            Text(
                story.title,
                fontWeight = FontWeight.Bold,
                fontSize = 15.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Spacer(Modifier.height(6.dp))
            LinearProgressIndicator(
                progress = { progress },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(6.dp)
                    .clip(RoundedCornerShape(3.dp)),
                color = LinguaColors.Violet,
                trackColor = LinguaColors.Locked,
            )
        }
        Spacer(Modifier.width(10.dp))
        Box(
            modifier = Modifier
                .clip(RoundedCornerShape(14.dp))
                .background(LinguaColors.Violet)
                .clickable(onClick = onOpen)
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Text(stringResource(R.string.read_open), color = Color.White, fontWeight = FontWeight.ExtraBold)
        }
    }
}

private fun readingMinutes(story: Story): Int = max(1, (story.text.split(' ').size + 119) / 120)

@Composable
private fun StoryReader(story: Story, onBack: () -> Unit) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val scroll = rememberScrollState()
    var lookup by remember(story.id) { mutableStateOf<String?>(null) }
    val answers = remember(story.id) { mutableStateListOf<Int?>(*Array(story.questions.size) { null }) }
    var checked by remember(story.id) { mutableStateOf(false) }

    // Save how far the learner has scrolled; the library shows this as the reading progress.
    LaunchedEffect(scroll.value, scroll.maxValue) {
        if (scroll.maxValue > 0) {
            ReadingProgress.setProgress(context, story.id, scroll.value.toFloat() / scroll.maxValue)
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(scroll)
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
            PrimaryButton(
                text = stringResource(R.string.lesson_check),
                onClick = {
                    checked = true
                    ReadingProgress.markFinished(context, story.id)
                    ReadingProgress.setProgress(context, story.id, 1f)
                },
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
