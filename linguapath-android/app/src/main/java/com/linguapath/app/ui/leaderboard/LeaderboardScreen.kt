package com.linguapath.app.ui.leaderboard

import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.remote.LeaderboardRow
import com.linguapath.app.data.remote.PlayerProfile
import com.linguapath.app.data.remote.WorldStats
import com.linguapath.app.ui.components.EmptyState
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.theme.LinguaColors
import com.linguapath.app.ui.vmFactory

private val REPORT_REASONS = listOf("spam", "offensive_name", "impersonation")

/** Worldwide ranking: totals for all players, the learner's own place, and the top players. */
@Composable
fun LeaderboardScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: LeaderboardViewModel = viewModel(
        factory = vmFactory { LeaderboardViewModel(container.leaderboard) },
    )
    val state by viewModel.state.collectAsState()
    val messages = rememberRankingMessages()
    val context = LocalContext.current
    var reportTarget by remember { mutableStateOf<LeaderboardRow?>(null) }

    val reportResult = state.reportResult
    LaunchedEffect(reportResult) {
        val result = reportResult ?: return@LaunchedEffect
        val text = if (result == "ok") messages.reported else messages.forCode(result)
        Toast.makeText(context, text, Toast.LENGTH_SHORT).show()
        viewModel.reportHandled()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.rank_back))
            }
            Text(
                stringResource(R.string.rank_title),
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = viewModel::refresh, enabled = state.configured && !state.loading) {
                Icon(Icons.Filled.Refresh, contentDescription = stringResource(R.string.rank_refresh))
            }
        }

        val board = state.board
        when {
            !state.configured -> EmptyState(stringResource(R.string.rank_not_configured))
            board == null && state.loading -> Box(
                modifier = Modifier.fillMaxSize(),
                contentAlignment = Alignment.Center,
            ) { CircularProgressIndicator() }
            board == null -> Column(
                modifier = Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                EmptyState(messages.forCode(state.error.orEmpty()))
                PrimaryButton(text = stringResource(R.string.rank_retry), onClick = viewModel::refresh)
            }
            else -> RankingList(
                stats = board.stats,
                rows = board.rows,
                me = state.me,
                onReport = { reportTarget = it },
            )
        }
    }

    reportTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { reportTarget = null },
            title = { Text(stringResource(R.string.rank_report_title, target.nickname)) },
            text = {
                Column {
                    Text(stringResource(R.string.rank_report_body))
                    Spacer(Modifier.height(8.dp))
                    REPORT_REASONS.forEach { reason ->
                        val label = when (reason) {
                            "spam" -> stringResource(R.string.rank_reason_spam)
                            "offensive_name" -> stringResource(R.string.rank_reason_offensive)
                            else -> stringResource(R.string.rank_reason_impersonation)
                        }
                        TextButton(onClick = {
                            viewModel.report(target.nickname, reason)
                            reportTarget = null
                        }) { Text(label) }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { reportTarget = null }) { Text(stringResource(R.string.rank_cancel)) }
            },
        )
    }
}

@Composable
private fun RankingList(
    stats: WorldStats,
    rows: List<LeaderboardRow>,
    me: PlayerProfile?,
    onReport: (LeaderboardRow) -> Unit,
) {
    LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item {
            Card(
                colors = CardDefaults.cardColors(containerColor = Color.White),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(vertical = 14.dp),
                    horizontalArrangement = Arrangement.SpaceAround,
                ) {
                    StatItem(stats.players.toString(), stringResource(R.string.rank_players))
                    StatItem(stats.totalXp.toString(), stringResource(R.string.rank_total_xp))
                    StatItem(stats.lessonsCompleted.toString(), stringResource(R.string.rank_lessons))
                }
            }
        }
        if (me != null) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = LinguaColors.Violet.copy(alpha = 0.12f)),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(14.dp)) {
                        Text(stringResource(R.string.rank_you_are, me.nickname), fontWeight = FontWeight.Bold)
                        Text(stringResource(R.string.rank_your_stats, me.rank.toString(), me.xp), color = LinguaColors.Muted)
                    }
                }
            }
        }
        item { SectionTitle(stringResource(R.string.rank_top)) }
        if (rows.isEmpty()) {
            item { EmptyState(stringResource(R.string.rank_empty)) }
        }
        items(rows, key = { it.rank.toString() + it.nickname }) { row ->
            RankRow(row = row, isMe = me?.nickname == row.nickname, onReport = { onReport(row) })
            HorizontalDivider(color = LinguaColors.Locked)
        }
    }
}

@Composable
private fun StatItem(value: String, label: String) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        Text(value, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        Text(label, color = LinguaColors.Muted, fontSize = 12.sp)
    }
}

@Composable
private fun RankRow(row: LeaderboardRow, isMe: Boolean, onReport: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            medal(row.rank),
            fontSize = 16.sp,
            fontWeight = FontWeight.Bold,
            modifier = Modifier.width(48.dp),
        )
        Text(
            row.nickname + if (isMe) " · ${stringResource(R.string.rank_you)}" else "",
            fontWeight = if (isMe) FontWeight.Bold else FontWeight.Normal,
            modifier = Modifier.weight(1f),
        )
        Text("${row.xp} XP", fontWeight = FontWeight.SemiBold)
        if (!isMe) {
            IconButton(onClick = onReport) {
                Icon(Icons.Filled.Flag, contentDescription = stringResource(R.string.rank_report), tint = LinguaColors.Muted)
            }
        }
    }
}

private fun medal(rank: Int): String = when (rank) {
    1 -> "🥇"
    2 -> "🥈"
    3 -> "🥉"
    else -> "#$rank"
}
