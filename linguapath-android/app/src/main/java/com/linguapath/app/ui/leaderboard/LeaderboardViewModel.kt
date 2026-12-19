package com.linguapath.app.ui.leaderboard

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.linguapath.app.data.remote.ApiResult
import com.linguapath.app.data.remote.Leaderboard
import com.linguapath.app.data.remote.PlayerProfile
import com.linguapath.app.data.repo.LeaderboardRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class LeaderboardUiState(
    val configured: Boolean = true,
    val loading: Boolean = true,
    val board: Leaderboard? = null,
    val me: PlayerProfile? = null,
    /** Error code of the last failed load; null when the list is shown. */
    val error: String? = null,
    /** "ok" after a successful report, otherwise the error code. Null when nothing was reported. */
    val reportResult: String? = null,
)

class LeaderboardViewModel(private val repo: LeaderboardRepository) : ViewModel() {

    private val _state = MutableStateFlow(LeaderboardUiState(configured = repo.isConfigured))
    val state: StateFlow<LeaderboardUiState> = _state.asStateFlow()

    init {
        refresh()
    }

    /** Sends any new lesson results first, so the rank shown includes the latest lesson. */
    fun refresh() {
        if (!repo.isConfigured) {
            _state.value = LeaderboardUiState(configured = false, loading = false)
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null) }
            repo.syncProgress()
            val board = repo.leaderboard()
            val me = repo.profile()
            _state.update { current ->
                when (board) {
                    is ApiResult.Ok -> current.copy(
                        loading = false,
                        board = board.value,
                        me = (me as? ApiResult.Ok)?.value ?: current.me,
                        error = null,
                    )
                    is ApiResult.Failed -> current.copy(loading = false, error = board.code)
                }
            }
        }
    }

    fun report(nickname: String, reason: String) {
        viewModelScope.launch {
            val result = repo.reportPlayer(nickname, reason)
            val code = when (result) {
                is ApiResult.Ok -> "ok"
                is ApiResult.Failed -> result.code
            }
            _state.update { it.copy(reportResult = code) }
        }
    }

    fun reportHandled() {
        _state.update { it.copy(reportResult = null) }
    }
}
