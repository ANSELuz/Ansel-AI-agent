package com.linguapath.app.ui.admin

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.linguapath.app.data.remote.AdminPlayers
import com.linguapath.app.data.remote.AdminReport
import com.linguapath.app.data.remote.ApiResult
import com.linguapath.app.data.repo.AdminRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class AdminUiState(
    val configured: Boolean = true,
    val signedIn: Boolean = false,
    val email: String? = null,
    val busy: Boolean = false,
    /** Error code of the last sign-in attempt, or null. */
    val loginError: String? = null,
    val search: String = "",
    val players: AdminPlayers? = null,
    val reports: List<AdminReport> = emptyList(),
    /** Error code of the last player list load, or null. */
    val listError: String? = null,
    /** "ok" or the error code of the last VIP change. Null when nothing happened. */
    val notice: String? = null,
)

/** Administrator screen state. The server enforces every permission; this only shows results. */
class AdminViewModel(private val repo: AdminRepository) : ViewModel() {

    private val _state = MutableStateFlow(
        AdminUiState(
            configured = repo.isConfigured,
            signedIn = repo.isSignedIn(),
            email = repo.signedInEmail(),
        ),
    )
    val state: StateFlow<AdminUiState> = _state.asStateFlow()

    init {
        if (_state.value.signedIn) load()
    }

    fun signIn(email: String, password: String) {
        viewModelScope.launch {
            _state.update { it.copy(busy = true, loginError = null) }
            when (val result = repo.signIn(email, password)) {
                is ApiResult.Ok -> {
                    _state.update { it.copy(busy = false, signedIn = true, email = repo.signedInEmail()) }
                    load()
                }
                is ApiResult.Failed -> _state.update { it.copy(busy = false, loginError = result.code) }
            }
        }
    }

    fun signOut() {
        repo.signOut()
        _state.value = AdminUiState(configured = repo.isConfigured, signedIn = false)
    }

    fun setSearch(text: String) {
        _state.update { it.copy(search = text) }
    }

    fun load() {
        viewModelScope.launch {
            _state.update { it.copy(busy = true, listError = null) }
            val players = repo.players(_state.value.search)
            val reports = repo.reports()
            _state.update { current ->
                when (players) {
                    is ApiResult.Ok -> current.copy(
                        busy = false,
                        players = players.value,
                        reports = (reports as? ApiResult.Ok)?.value ?: current.reports,
                        listError = null,
                    )
                    is ApiResult.Failed -> expireIfNeeded(
                        current.copy(busy = false, listError = players.code),
                        players.code,
                    )
                }
            }
        }
    }

    fun grantVip(playerId: String, days: Int) {
        act { repo.grantVip(playerId, days) }
    }

    fun revokeVip(playerId: String) {
        act { repo.revokeVip(playerId) }
    }

    private fun act(block: suspend () -> ApiResult<*>) {
        viewModelScope.launch {
            val result = block()
            val code = when (result) {
                is ApiResult.Ok -> "ok"
                is ApiResult.Failed -> result.code
            }
            _state.update { expireIfNeeded(it.copy(notice = code), code) }
            if (result is ApiResult.Ok) load()
        }
    }

    /** A lost session sends the administrator back to the sign-in form. */
    private fun expireIfNeeded(state: AdminUiState, code: String): AdminUiState =
        if (code == "session_expired" || code == "not_signed_in") {
            state.copy(signedIn = false, email = null, busy = false)
        } else {
            state
        }
}
