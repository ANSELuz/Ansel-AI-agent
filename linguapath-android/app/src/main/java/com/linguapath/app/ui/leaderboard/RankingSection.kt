package com.linguapath.app.ui.leaderboard

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.remote.ApiResult
import com.linguapath.app.data.remote.PlayerProfile
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.components.SectionTitle
import com.linguapath.app.ui.theme.LinguaColors
import kotlinx.coroutines.launch

/**
 * The ranking part of the Profile screen. Every learner already has a player; here they
 * see their energy or VIP status, change the nickname, open the worldwide ranking, or
 * delete their ranking data.
 */
@Composable
fun RankingSection(container: AppContainer, onOpenLeaderboard: () -> Unit) {
    val scope = rememberCoroutineScope()
    val messages = rememberRankingMessages()
    val repo = container.leaderboard
    val me by repo.account.collectAsState()

    var nicknameInput by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }
    var noticeIsError by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    LaunchedEffect(repo.isConfigured) {
        if (repo.isConfigured) repo.refreshAccount()
    }

    fun saveName() {
        val name = nicknameInput
        busy = true
        notice = null
        scope.launch {
            val result = repo.rename(name)
            busy = false
            when (result) {
                is ApiResult.Ok -> {
                    nicknameInput = ""
                    notice = messages.saved
                    noticeIsError = false
                }
                is ApiResult.Failed -> {
                    notice = messages.forCode(result.code)
                    noticeIsError = true
                }
            }
        }
    }

    SectionTitle(stringResource(R.string.rank_section))
    Text(stringResource(R.string.rank_explain), color = LinguaColors.Muted, fontSize = 13.sp)

    if (!repo.isConfigured) {
        Text(stringResource(R.string.rank_not_configured), color = LinguaColors.Muted, fontSize = 13.sp)
        return
    }

    val profile = me
    if (profile == null) {
        Text(stringResource(R.string.rank_loading), color = LinguaColors.Muted)
    } else {
        Text(stringResource(R.string.rank_you_are, profile.nickname), fontWeight = FontWeight.SemiBold)
        Text(
            stringResource(R.string.rank_your_stats, profile.rank.toString(), profile.xp),
            color = LinguaColors.Muted,
        )
        EnergyLine(profile)
        PrimaryButton(
            text = stringResource(R.string.rank_open),
            onClick = onOpenLeaderboard,
        )
        Spacer(Modifier.height(4.dp))
        OutlinedTextField(
            value = nicknameInput,
            onValueChange = { nicknameInput = it },
            modifier = Modifier.fillMaxWidth(),
            enabled = !busy,
            singleLine = true,
            placeholder = { Text(stringResource(R.string.rank_nickname_hint)) },
        )
        PrimaryButton(
            text = stringResource(R.string.rank_save),
            enabled = nicknameInput.isNotBlank() && !busy,
            onClick = ::saveName,
        )
        TextButton(onClick = { confirmDelete = true }) {
            Text(stringResource(R.string.rank_delete), color = LinguaColors.Red)
        }
    }

    notice?.let { text ->
        Text(text, color = if (noticeIsError) LinguaColors.Red else LinguaColors.GreenDark, fontWeight = FontWeight.SemiBold)
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text(stringResource(R.string.rank_delete_title)) },
            text = { Text(stringResource(R.string.rank_delete_body)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    scope.launch {
                        when (val result = repo.deleteProfile()) {
                            is ApiResult.Ok -> {
                                // A new, empty player for this device; lessons on the phone are kept.
                                repo.refreshAccount()
                                notice = messages.deleted
                                noticeIsError = false
                            }
                            is ApiResult.Failed -> {
                                notice = messages.forCode(result.code)
                                noticeIsError = true
                            }
                        }
                    }
                }) { Text(stringResource(R.string.rank_delete_confirm), color = LinguaColors.Red) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text(stringResource(R.string.rank_cancel)) }
            },
        )
    }
}

/** Energy and VIP status, as the server reports them. */
@Composable
fun EnergyLine(profile: PlayerProfile) {
    if (profile.vip) {
        Text(
            stringResource(R.string.energy_vip, profile.vipUntil.orEmpty().take(10)),
            color = LinguaColors.GreenDark,
            fontWeight = FontWeight.SemiBold,
        )
    } else {
        Text(
            stringResource(R.string.energy_label, profile.energy, profile.energyMax),
            fontWeight = FontWeight.SemiBold,
        )
    }
}
