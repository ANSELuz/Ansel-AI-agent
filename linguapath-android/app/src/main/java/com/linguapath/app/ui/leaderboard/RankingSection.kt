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

/** The ranking part of the Profile screen: join with a nickname, change it, leave the ranking. */
@Composable
fun RankingSection(container: AppContainer, onOpenLeaderboard: () -> Unit) {
    val scope = rememberCoroutineScope()
    val messages = rememberRankingMessages()
    val repo = container.leaderboard

    var joined by remember { mutableStateOf(repo.joinedNickname()) }
    var me by remember { mutableStateOf<PlayerProfile?>(null) }
    var nicknameInput by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }
    var noticeIsError by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    LaunchedEffect(joined) {
        if (joined != null) {
            (repo.profile() as? ApiResult.Ok)?.let { me = it.value }
        }
    }

    fun submitName() {
        val name = nicknameInput
        busy = true
        notice = null
        scope.launch {
            val result = repo.join(name)
            busy = false
            when (result) {
                is ApiResult.Ok -> {
                    joined = result.value.nickname
                    me = result.value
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

    val name = joined
    if (name == null) {
        NicknameField(nicknameInput, enabled = !busy) { nicknameInput = it }
        PrimaryButton(
            text = stringResource(R.string.rank_join),
            enabled = nicknameInput.isNotBlank() && !busy,
            color = LinguaColors.Green,
            onClick = ::submitName,
        )
    } else {
        Text(stringResource(R.string.rank_you_are, name), fontWeight = FontWeight.SemiBold)
        Text(
            stringResource(R.string.rank_your_stats, me?.rank?.toString() ?: "–", me?.xp ?: 0),
            color = LinguaColors.Muted,
        )
        PrimaryButton(
            text = stringResource(R.string.rank_open),
            onClick = onOpenLeaderboard,
        )
        Spacer(Modifier.height(4.dp))
        NicknameField(nicknameInput, enabled = !busy) { nicknameInput = it }
        PrimaryButton(
            text = stringResource(R.string.rank_save),
            enabled = nicknameInput.isNotBlank() && !busy,
            onClick = ::submitName,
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
                                joined = null
                                me = null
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

@Composable
private fun NicknameField(value: String, enabled: Boolean, onChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = Modifier.fillMaxWidth(),
        enabled = enabled,
        singleLine = true,
        placeholder = { Text(stringResource(R.string.rank_nickname_hint)) },
    )
}
