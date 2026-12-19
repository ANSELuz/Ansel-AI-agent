package com.linguapath.app.ui.clips

import android.content.Intent
import android.provider.OpenableColumns
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import android.Manifest
import android.content.pm.PackageManager
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.db.ClipEntity
import com.linguapath.app.data.model.localeFor
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.domain.Grading
import com.linguapath.app.domain.SrtParser
import com.linguapath.app.media.ClipPlayer
import com.linguapath.app.media.SpeechEvent
import com.linguapath.app.media.listenOnce
import com.linguapath.app.media.speechAvailable
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@Composable
fun ClipsScreen(
    container: AppContainer,
    settings: Settings,
    onBack: () -> Unit,
) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clips by container.database.clips()
        .observeForLanguage(settings.language)
        .collectAsState(initial = emptyList())
    var selected by remember { mutableStateOf<ClipEntity?>(null) }
    var status by remember { mutableStateOf<String?>(null) }
    var pendingSrt by remember { mutableStateOf<android.net.Uri?>(null) }

    val pickMedia = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { mediaUri ->
        val srtUri = pendingSrt
        pendingSrt = null
        if (mediaUri == null || srtUri == null) return@rememberLauncherForActivityResult
        scope.launch {
            status = runCatching {
                importClips(context, container, settings.language, srtUri, mediaUri)
            }.fold(
                onSuccess = { count -> context.getString(R.string.clips_imported, count) },
                onFailure = { error -> error.message ?: "Import failed" },
            )
        }
    }
    val pickSrt = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { srtUri ->
        if (srtUri == null) return@rememberLauncherForActivityResult
        pendingSrt = srtUri
        pickMedia.launch(arrayOf("video/*", "audio/*"))
    }

    val selectedClip = selected
    if (selectedClip != null) {
        ClipPractice(
            clip = selectedClip,
            language = settings.language,
            speechRate = settings.speechRate,
            container = container,
            onBack = { selected = null },
        )
        return
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(LinguaColors.Background)
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.Filled.ArrowBack, contentDescription = null)
            }
            Text(stringResource(R.string.clips_title), fontWeight = FontWeight.ExtraBold, fontSize = 22.sp)
        }
        Text(stringResource(R.string.clips_import_help), color = LinguaColors.Muted, fontSize = 13.sp)
        Spacer(Modifier.height(12.dp))
        PrimaryButton(
            text = stringResource(R.string.clips_import),
            onClick = { pickSrt.launch(arrayOf("application/x-subrip", "text/plain", "*/*")) },
            color = LinguaColors.Orange,
        )
        status?.let {
            Spacer(Modifier.height(8.dp))
            Text(it, color = LinguaColors.GreenDark, fontWeight = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(12.dp))

        if (clips.isEmpty()) {
            EmptyState(stringResource(R.string.clips_empty))
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                items(clips, key = { it.id }) { clip ->
                    ClipRow(clip = clip, onClick = { selected = clip })
                }
            }
        }
    }
}

@Composable
private fun ClipRow(clip: ClipEntity, onClick: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .border(2.dp, LinguaColors.Locked, RoundedCornerShape(14.dp))
            .background(Color.White)
            .clickable(onClick = onClick)
            .padding(14.dp),
    ) {
        Text(clip.sourceTitle, color = LinguaColors.Orange, fontWeight = FontWeight.Bold, fontSize = 12.sp)
        Spacer(Modifier.height(4.dp))
        Text(clip.text, fontSize = 16.sp)
    }
}

@Composable
private fun ClipPractice(
    clip: ClipEntity,
    language: String,
    speechRate: Float,
    container: AppContainer,
    onBack: () -> Unit,
) {
    BackHandler(onBack = onBack)
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val locale = localeFor(language)
    var playToken by remember(clip.id) { mutableStateOf(0) }
    var revealed by remember(clip.id) { mutableStateOf(false) }
    var listening by remember(clip.id) { mutableStateOf(false) }
    var heard by remember(clip.id) { mutableStateOf("") }
    var verdict by remember(clip.id) { mutableStateOf<Boolean?>(null) }

    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) listening = true
    }
    LaunchedEffect(listening) {
        if (!listening) return@LaunchedEffect
        listenOnce(context, locale).collect { event ->
            when (event) {
                is SpeechEvent.Partial -> heard = event.text
                is SpeechEvent.Final -> {
                    heard = event.text
                    verdict = Grading.isSpokenGood(event.text, clip.text)
                }
                is SpeechEvent.Failed -> verdict = false
                SpeechEvent.Ready -> Unit
            }
        }
        listening = false
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(clip.sourceTitle, color = LinguaColors.Orange, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(12.dp))
        ClipPlayer(
            mediaUri = clip.mediaUri,
            isVideo = clip.isVideo,
            startMs = clip.startMs,
            endMs = clip.endMs,
            playToken = playToken,
        )
        Spacer(Modifier.height(16.dp))
        PrimaryButton(
            text = stringResource(R.string.lesson_play_audio),
            onClick = { playToken++ },
            color = LinguaColors.Blue,
        )
        Spacer(Modifier.height(16.dp))

        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(Color.White)
                .border(2.dp, LinguaColors.Locked, RoundedCornerShape(14.dp))
                .clickable { revealed = !revealed }
                .padding(18.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                if (revealed) clip.text else stringResource(R.string.clips_practice),
                fontSize = 18.sp,
                textAlign = TextAlign.Center,
                color = if (revealed) LinguaColors.Ink else LinguaColors.Muted,
            )
        }

        Spacer(Modifier.height(20.dp))
        if (speechAvailable(context)) {
            Box(
                modifier = Modifier
                    .size(80.dp)
                    .clip(CircleShape)
                    .background(if (listening) LinguaColors.Red else LinguaColors.Green)
                    .clickable(enabled = !listening) {
                        val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) ==
                            PackageManager.PERMISSION_GRANTED
                        if (granted) listening = true else permission.launch(Manifest.permission.RECORD_AUDIO)
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Filled.Mic, contentDescription = null, tint = Color.White, modifier = Modifier.size(36.dp))
            }
            if (heard.isNotBlank()) {
                Spacer(Modifier.height(10.dp))
                Text(stringResource(R.string.lesson_heard, heard), textAlign = TextAlign.Center)
            }
            verdict?.let { ok ->
                Spacer(Modifier.height(6.dp))
                Text(
                    if (ok) stringResource(R.string.lesson_correct) else stringResource(R.string.lesson_wrong),
                    color = if (ok) LinguaColors.GreenDark else LinguaColors.Red,
                    fontWeight = FontWeight.Bold,
                )
            }
        }
        Spacer(Modifier.height(20.dp))
        OutlinedButton(onClick = onBack) { Text(stringResource(R.string.nav_learn)) }
    }
}

/**
 * Parses the chosen .srt and stores each line as a clip that points at the
 * user's own media file. Re-importing the same source replaces its clips.
 */
private suspend fun importClips(
    context: android.content.Context,
    container: AppContainer,
    language: String,
    srtUri: android.net.Uri,
    mediaUri: android.net.Uri,
): Int = withContext(Dispatchers.IO) {
    runCatching {
        context.contentResolver.takePersistableUriPermission(srtUri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        context.contentResolver.takePersistableUriPermission(mediaUri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    val raw = context.contentResolver.openInputStream(srtUri)?.bufferedReader()?.use { it.readText() }
        ?: error("Cannot read the subtitle file")
    val cues = SrtParser.parse(raw)
    if (cues.isEmpty()) error("No usable lines found in the subtitle file")

    val title = displayName(context, mediaUri).ifBlank { "Imported clip" }
    val mime = context.contentResolver.getType(mediaUri).orEmpty()
    val isVideo = mime.startsWith("video")
    val clips = cues.map { cue ->
        ClipEntity(
            language = language,
            sourceTitle = title,
            mediaUri = mediaUri.toString(),
            isVideo = isVideo,
            startMs = cue.startMs,
            endMs = cue.endMs,
            text = cue.text,
        )
    }
    container.database.clips().deleteSource(title)
    container.database.clips().insertAll(clips)
    clips.size
}

private fun displayName(context: android.content.Context, uri: android.net.Uri): String =
    context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) cursor.getString(0).orEmpty() else ""
    }.orEmpty()
