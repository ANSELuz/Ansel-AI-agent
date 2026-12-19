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

/**
 * The worldwide ranking. Joining creates an anonymous player for this device with a nickname.
 * Lesson results are sent whenever they change; the server keeps the best result per lesson,
 * so sending everything again is always safe.
 *
 * [api] is null in builds without a backend. The rest of the app works without it.
 */
class LeaderboardRepository(
    private val db: AppDatabase,
    private val store: PlayerStore,
    private val api: LeaderboardApi?,
) {
    val isConfigured: Boolean get() = api != null

    /** The nickname on this device, or null when the player has not joined the ranking. */
    fun joinedNickname(): String? = store.nickname()?.takeIf { store.token() != null }

    suspend fun join(nickname: String): ApiResult<PlayerProfile> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val name = Nickname.clean(nickname)
        Nickname.problem(name)?.let { return ApiResult.Failed(it.name.lowercase()) }
        val token = store.ensureToken() ?: return ApiResult.Failed("storage")
        val result = client.upsertPlayer(token, name)
        if (result is ApiResult.Ok) {
            store.saveNickname(result.value.nickname)
            syncProgress()
        }
        return result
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
    suspend fun syncIfJoined() {
        if (joinedNickname() != null) syncProgress()
    }

    suspend fun profile(): ApiResult<PlayerProfile>? {
        val client = api ?: return null
        val token = store.token() ?: return null
        val result = client.myProfile(token)
        if (result is ApiResult.Ok) store.saveNickname(result.value.nickname)
        return result
    }

    suspend fun leaderboard(): ApiResult<Leaderboard> {
        val client = api ?: return ApiResult.Failed("not_configured")
        return client.leaderboard()
    }

    suspend fun reportPlayer(nickname: String, reason: String): ApiResult<Unit> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val token = store.token() ?: return ApiResult.Failed("not_registered")
        return client.reportPlayer(token, nickname, reason)
    }

    /** Removes the player from the worldwide ranking and forgets it on this device. */
    suspend fun deleteProfile(): ApiResult<Unit> {
        val client = api ?: return ApiResult.Failed("not_configured")
        val token = store.token() ?: return ApiResult.Failed("not_registered")
        val result = client.deletePlayer(token)
        val gone = result is ApiResult.Ok ||
            (result is ApiResult.Failed && result.code == "not_registered")
        if (gone) store.clear()
        return result
    }
}
