package com.linguapath.app.ui.clips

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.R
import com.linguapath.app.data.db.ClipEntity
import com.linguapath.app.data.model.CatalogEpisode
import com.linguapath.app.data.model.CatalogTitle
import com.linguapath.app.data.model.ClipCatalog
import com.linguapath.app.ui.theme.LinguaColors

/** Result of reading the bundled list. `catalog` is null when the language has no list. */
internal data class CatalogLoad(val catalog: ClipCatalog?)

/** A practice line. [translation] is set for lines from the built-in list. */
internal data class PracticeItem(val clip: ClipEntity, val translation: String?)

internal enum class CatalogFilter(val labelRes: Int) {
    ALL(R.string.clips_filter_all),
    CARTOON(R.string.clips_filter_cartoon),
    MOVIE(R.string.clips_filter_movie);

    fun matches(title: CatalogTitle): Boolean = when (this) {
        ALL -> true
        CARTOON -> title.kind == "cartoon"
        MOVIE -> title.kind == "movie"
    }
}

@Composable
internal fun SectionTitle(text: String) {
    Text(
        text,
        fontWeight = FontWeight.ExtraBold,
        fontSize = 17.sp,
        modifier = Modifier.padding(top = 6.dp),
    )
}

@Composable
internal fun CatalogTitleCard(title: CatalogTitle, onClick: () -> Unit) {
    val kind = if (title.kind == "movie") {
        stringResource(R.string.clips_kind_movie)
    } else {
        stringResource(R.string.clips_kind_cartoon)
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .border(2.dp, LinguaColors.Locked, RoundedCornerShape(14.dp))
            .background(Color.White)
            .clickable(onClick = onClick)
            .padding(14.dp),
    ) {
        Text("$kind · ${title.year}", color = LinguaColors.Orange, fontWeight = FontWeight.Bold, fontSize = 12.sp)
        Spacer(Modifier.height(4.dp))
        Text(title.title, fontWeight = FontWeight.ExtraBold, fontSize = 17.sp)
        Spacer(Modifier.height(4.dp))
        Text(title.summary, color = LinguaColors.Muted, fontSize = 13.sp)
        Spacer(Modifier.height(6.dp))
        Text(
            stringResource(R.string.clips_parts, title.episodes.size),
            color = LinguaColors.Muted,
            fontSize = 12.sp,
        )
    }
}

@Composable
internal fun CatalogHeader(text: String, onBack: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        IconButton(onClick = onBack) {
            Icon(Icons.Filled.ArrowBack, contentDescription = null)
        }
        Text(text, fontWeight = FontWeight.ExtraBold, fontSize = 18.sp, modifier = Modifier.weight(1f))
    }
}

/** Short episodes of one title. */
@Composable
internal fun CatalogEpisodes(
    title: CatalogTitle,
    onOpen: (CatalogEpisode) -> Unit,
    onBack: () -> Unit,
) {
    BackHandler(onBack = onBack)
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(LinguaColors.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { CatalogHeader(text = title.title, onBack = onBack) }
        item { Text(title.summary, color = LinguaColors.Muted, fontSize = 14.sp) }
        items(title.episodes, key = { it.id }) { episode ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .border(2.dp, LinguaColors.Locked, RoundedCornerShape(14.dp))
                    .background(Color.White)
                    .clickable { onOpen(episode) }
                    .padding(14.dp),
            ) {
                Text(episode.name, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text(
                    stringResource(R.string.clips_lines_count, episode.lines.size),
                    color = LinguaColors.Muted,
                    fontSize = 12.sp,
                )
            }
        }
    }
}

/** Practice lines of one episode. Each line opens the shared practice screen. */
@Composable
internal fun CatalogLines(
    title: CatalogTitle,
    episode: CatalogEpisode,
    language: String,
    onOpen: (PracticeItem) -> Unit,
    onBack: () -> Unit,
) {
    BackHandler(onBack = onBack)
    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(LinguaColors.Background)
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        item { CatalogHeader(text = "${title.title} · ${episode.name}", onBack = onBack) }
        items(episode.lines) { line ->
            val clip = ClipEntity(
                language = language,
                sourceTitle = "${title.title} · ${episode.name}",
                mediaUri = "",
                isVideo = false,
                startMs = 0L,
                endMs = 0L,
                text = line.text,
            )
            ClipRow(
                clip = clip,
                subtitle = line.tr,
                onClick = { onOpen(PracticeItem(clip = clip, translation = line.tr)) },
            )
        }
    }
}
