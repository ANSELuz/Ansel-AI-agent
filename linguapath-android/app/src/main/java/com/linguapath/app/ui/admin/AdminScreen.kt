package com.linguapath.app.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.remote.AdminPlayer
import com.linguapath.app.data.remote.AdminReport
import com.linguapath.app.ui.components.PrimaryButton
import com.linguapath.app.ui.theme.LinguaColors
import com.linguapath.app.ui.vmFactory

/**
 * Administrator screen, opened from the hidden entry in Profile. Only the administrator's
 * own account can do anything here: the server refuses every other session.
 */
@Composable
fun AdminScreen(container: AppContainer, onBack: () -> Unit) {
    val viewModel: AdminViewModel = viewModel(factory = vmFactory { AdminViewModel(container.admin) })
    val state by viewModel.state.collectAsState()

    Column(
        modifier = Modifier
            .fillMaxSize()
            .systemBarsPadding()
            .background(LinguaColors.Background)
            .padding(horizontal = 12.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = stringResource(R.string.rank_back))
            }
            Text(
                stringResource(R.string.admin_title),
                fontWeight = FontWeight.ExtraBold,
                fontSize = 22.sp,
            )
        }

        when {
            !state.configured -> Text(stringResource(R.string.admin_not_configured), color = LinguaColors.Muted)
            !state.signedIn -> SignInForm(
                busy = state.busy,
                error = state.loginError,
                onSignIn = viewModel::signIn,
            )
            else -> Dashboard(state = state, viewModel = viewModel)
        }
    }
}

@Composable
private fun SignInForm(busy: Boolean, error: String?, onSignIn: (String, String) -> Unit) {
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(stringResource(R.string.admin_sign_in_hint), color = LinguaColors.Muted, fontSize = 13.sp)
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            modifier = Modifier.fillMaxWidth(),
            enabled = !busy,
            singleLine = true,
            label = { Text(stringResource(R.string.admin_email)) },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
        )
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            modifier = Modifier.fillMaxWidth(),
            enabled = !busy,
            singleLine = true,
            label = { Text(stringResource(R.string.admin_password)) },
            visualTransformation = PasswordVisualTransformation(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
        )
        PrimaryButton(
            text = stringResource(R.string.admin_sign_in),
            enabled = email.isNotBlank() && password.isNotEmpty() && !busy,
            onClick = { onSignIn(email, password) },
        )
        if (busy) CircularProgressIndicator()
        error?.let { Text(errorText(it), color = LinguaColors.Red, fontWeight = FontWeight.SemiBold) }
    }
}

@Composable
private fun Dashboard(state: AdminUiState, viewModel: AdminViewModel) {
    Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.admin_signed_in_as, state.email.orEmpty()),
                color = LinguaColors.Muted,
                fontSize = 13.sp,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = viewModel::signOut) {
                Text(stringResource(R.string.admin_sign_out), color = LinguaColors.Red)
            }
        }

        OutlinedTextField(
            value = state.search,
            onValueChange = viewModel::setSearch,
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            label = { Text(stringResource(R.string.admin_search)) },
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PrimaryButton(
                text = stringResource(R.string.admin_refresh),
                enabled = !state.busy,
                onClick = viewModel::load,
            )
        }

        if (state.busy) CircularProgressIndicator()
        state.listError?.let { Text(errorText(it), color = LinguaColors.Red, fontWeight = FontWeight.SemiBold) }
        state.notice?.let { code ->
            Text(
                errorText(code),
                color = if (code == "ok") LinguaColors.GreenDark else LinguaColors.Red,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(vertical = 2.dp),
            )
        }

        val players = state.players
        LazyColumn(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            if (players != null) {
                item {
                    Text(
                        stringResource(R.string.admin_players_count, players.total),
                        fontWeight = FontWeight.Bold,
                    )
                }
                items(players.players, key = { it.id }) { player ->
                    PlayerRow(player = player, onGrant = { days -> viewModel.grantVip(player.id, days) }, onRevoke = {
                        viewModel.revokeVip(player.id)
                    })
                }
            }

            item {
                Spacer(Modifier.height(8.dp))
                Text(stringResource(R.string.admin_reports_title), fontWeight = FontWeight.Bold)
            }
            if (state.reports.isEmpty()) {
                item { Text(stringResource(R.string.admin_no_reports), color = LinguaColors.Muted) }
            }
            items(state.reports, key = { it.id }) { report -> ReportRow(report) }
        }
    }
}

@Composable
private fun PlayerRow(player: AdminPlayer, onGrant: (Int) -> Unit, onRevoke: () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(LinguaColors.Surface)
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(player.nickname, fontWeight = FontWeight.SemiBold)
        Text(
            stringResource(R.string.admin_player_stats, player.energy, player.xp, player.reports),
            color = LinguaColors.Muted,
            fontSize = 13.sp,
        )
        Text(
            if (player.vip) {
                stringResource(R.string.admin_vip_until, player.vipUntil.orEmpty().take(10))
            } else {
                stringResource(R.string.admin_vip_none)
            },
            color = if (player.vip) LinguaColors.GreenDark else LinguaColors.Muted,
            fontSize = 13.sp,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            OutlinedButton(onClick = { onGrant(7) }) { Text(stringResource(R.string.admin_grant_7)) }
            OutlinedButton(onClick = { onGrant(30) }) { Text(stringResource(R.string.admin_grant_30)) }
            if (player.vip) {
                OutlinedButton(onClick = onRevoke) { Text(stringResource(R.string.admin_revoke), color = LinguaColors.Red) }
            }
        }
    }
}

@Composable
private fun ReportRow(report: AdminReport) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(LinguaColors.Surface)
            .padding(10.dp),
    ) {
        Text(
            stringResource(R.string.admin_report_line, report.reporterNickname, report.reportedNickname, report.reason),
            fontSize = 14.sp,
        )
        Text(report.createdAt.take(16).replace('T', ' '), color = LinguaColors.Muted, fontSize = 12.sp)
    }
}

@Composable
private fun errorText(code: String): String = when (code) {
    "ok" -> stringResource(R.string.admin_done)
    "invalid_login" -> stringResource(R.string.admin_err_invalid_login)
    "forbidden" -> stringResource(R.string.admin_err_forbidden)
    "session_expired", "not_signed_in" -> stringResource(R.string.admin_err_session)
    "network" -> stringResource(R.string.admin_err_network)
    "not_configured" -> stringResource(R.string.admin_not_configured)
    else -> stringResource(R.string.admin_err_generic)
}
