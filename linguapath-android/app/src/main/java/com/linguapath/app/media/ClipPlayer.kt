package com.linguapath.app.media

import android.net.Uri
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.currentCoroutineContext

/**
 * Plays only the [startMs]..[endMs] window of a user-owned media file.
 * Each time [playToken] changes, the segment is played once from the start.
 */
@Composable
fun ClipPlayer(
    mediaUri: String,
    isVideo: Boolean,
    startMs: Long,
    endMs: Long,
    playToken: Int,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val player = remember(mediaUri) {
        ExoPlayer.Builder(context).build().apply {
            setMediaItem(MediaItem.fromUri(Uri.parse(mediaUri)))
            prepare()
        }
    }

    DisposableEffect(player) {
        onDispose { player.release() }
    }

    LaunchedEffect(playToken) {
        if (playToken == 0) return@LaunchedEffect
        player.seekTo(startMs)
        player.play()
        // Stop exactly at the end of the subtitle line. The loop also ends on a playback
        // error or after the line length plus a few seconds, so a broken or revoked file
        // can never keep it running forever.
        val deadline = System.currentTimeMillis() + (endMs - startMs).coerceAtLeast(0L) + 5_000L
        while (currentCoroutineContext().isActive) {
            val finished = player.playerError != null ||
                player.playbackState == Player.STATE_ENDED ||
                player.currentPosition >= endMs ||
                System.currentTimeMillis() > deadline
            if (finished) {
                player.pause()
                break
            }
            delay(50)
        }
    }

    if (isVideo) {
        Box(modifier = modifier.fillMaxWidth().height(200.dp)) {
            AndroidView(
                factory = { ctx ->
                    PlayerView(ctx).apply {
                        this.player = player
                        useController = false
                    }
                },
                modifier = Modifier.fillMaxWidth().height(200.dp),
            )
        }
    }
}
