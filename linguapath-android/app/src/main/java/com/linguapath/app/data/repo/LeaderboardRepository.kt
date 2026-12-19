package com.linguapath.app.data.repo

import com.linguapath.app.data.db.AppDatabase
import com.linguapath.app.data.remote.ApiResult
import com.linguapath.app.data.remote.Leaderboard
import com.linguapath.app.data.remote.LeaderboardApi
import com.linguapath.app.data.remote.PlayerProfile
import com.linguapath.app.data.remote.RankingPayload
import com.linguapath.app.data.remote.SyncSummary
import com.linguapath.app.data.settings.PlayerStore
import com.linguapath.app.domain.Nickname
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Whether the server lets the learner start a lesson or send an AI tutor message. */
sealed interface EnergyGate {
    data object Allowed : EnergyGate
    data class NoEnergy(val energy: Int, val cost: Int) : EnergyGate
    /** The server could not be reached (or the device is not registered yet). */
    data class Unavailable(val code: String) : EnergyGate
}

/**
 * This device's player on the server and the worldwide ranking.
 *
 * Every device is a player from its first launch ([refreshAccount]). The server decides
 * energy and VIP; the app asks before each lesson ([startLesson]) and AI message
 * ([spendAiMessage]). Lesson results are sent after each finished lesson; the server keeps
 * the best result per lesson, so sending everything again is always safe.
 *
 * [api] is null in builds without a backend: then nothing is charged and nothing is sent.
 */
class LeaderboardRepository(
    private val db: AppDatabase,
    private val store: PlayerStore,
    private val api: LeaderboardApi?,
) {
    val isConfigured: Boolean get() = api != null

    private val _account = MutableStateFlow<PlayerProfile?>(null)

    /** This device's player: nickname, XP, energy and VIP. Null until the first successful refresh. */
    val account: StateFlow<PlayerProfile?> = _account.asStateFlow()

    /** Creates this device's player on the server if needed, then returns its current state. */
    suspend fun refreshAccount(): ApiResult<PlayerProfile>? {
        val client = api ?: return null
        val token = store.ensureToken() ?: return ApiResult.Failed("storage")
        val result = client.ensurePlayer(token)
        if (result is ApiResult.Ok) remember(result.value)
        return result
    }

    /** Changes the nickname shown in the ranking. */
    suspend fun rename(nickname: String): ApiResult<PlayerProfile> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val name = Nickname.clean(nickname)
        Nickname.problem(name)?.let { return ApiResult.Failed(it.name.lowercase()) }
        val token = store.ensureToken() ?: return ApiResult.Failed("storage")
        val result = client.upsertPlayer(token, name)
        if (result is ApiResult.Ok) {
            remember(result.value)
            syncProgress()
        }
        return result
    }

    /** Asks the server for permission to start [lessonKey]. Charges the lesson cost when allowed. */
    suspend fun startLesson(lessonKey: String): EnergyGate =
        charge(costOf = { it?.lessonCost ?: PlayerProfile.LESSON_COST }) { client, token ->
            client.startLesson(token, lessonKey)
        }

    /** Charges one AI tutor message. */
    suspend fun spendAiMessage(): EnergyGate =
        charge(costOf = { it?.aiCost ?: PlayerProfile.AI_COST }) { client, token ->
            client.spendAiMessage(token)
        }

    /** Sends this device's lesson results. Returns null when there is nothing to send. */
    suspend fun syncProgress(): ApiResult<SyncSummary>? {
        val client = api ?: return null
        val token = store.token() ?: return null
        val rows = db.lessonProgress().all().map { it.lessonKey to it.accuracy }
        if (rows.isEmpty()) return null
        return client.submitResults(token, RankingPayload.build(rows))
    }

    /** Called after every finished lesson. Failures are ignored: the next sync sends everything again. */
    suspend fun syncAfterLesson() {
        if (api != null) syncProgress()
    }

    /** Current state of this device's player, refreshed from the server. */
    suspend fun profile(): ApiResult<PlayerProfile>? = refreshAccount()

    suspend fun leaderboard(): ApiResult<Leaderboard> {
        val client = api ?: return ApiResult.Failed("not_configured")
        return client.leaderboard()
    }

    suspend fun reportPlayer(nickname: String, reason: String): ApiResult<Unit> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val token = store.token() ?: return ApiResult.Failed("not_registered")
        return client.reportPlayer(token, nickname, reason)
    }

    /** Deletes this player and its ranking data, and forgets it on this device. Lessons are not affected. */
    suspend fun deleteProfile(): ApiResult<Unit> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val token = store.token() ?: return ApiResult.Failed("not_registered")
        val result = client.deletePlayer(token)
        val gone = result is ApiResult.Ok ||
            (result is ApiResult.Failed && result.code == "not_registered")
        if (gone) {
            store.clear()
            _account.value = null
        }
        return result
    }

    private suspend fun charge(
        costOf: (PlayerProfile?) -> Int,
        call: suspend (LeaderboardApi, String) -> ApiResult<PlayerProfile>,
    ): EnergyGate {
        val client = api ?: return EnergyGate.Allowed
        val token = store.ensureToken() ?: return EnergyGate.Unavailable("storage")
        return when (val result = call(client, token)) {
            is ApiResult.Ok -> {
                remember(result.value)
                EnergyGate.Allowed
            }
            is ApiResult.Failed -> when (result.code) {
                "not_enough_energy" -> {
                    // Re-read the server's numbers so the message is accurate.
                    refreshAccount()
                    val me = _account.value
                    EnergyGate.NoEnergy(energy = me?.energy ?: 0, cost = costOf(me))
                }
                else -> EnergyGate.Unavailable(result.code)
            }
        }
    }

    private fun remember(profile: PlayerProfile) {
        _account.value = profile
        store.saveNickname(profile.nickname)
    }
}
