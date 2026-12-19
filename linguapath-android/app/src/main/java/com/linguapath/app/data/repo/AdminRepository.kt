package com.linguapath.app.data.repo

import com.linguapath.app.data.remote.AdminApi
import com.linguapath.app.data.remote.AdminAuthApi
import com.linguapath.app.data.remote.AdminPlayers
import com.linguapath.app.data.remote.AdminReport
import com.linguapath.app.data.remote.ApiResult
import com.linguapath.app.data.settings.AdminStore

/**
 * The administrator's side of the app: sign in with email and password, then list players,
 * grant or revoke VIP, and read reports. The server checks every call; this class only
 * keeps the session alive.
 */
class AdminRepository(
    private val auth: AdminAuthApi?,
    private val api: AdminApi?,
    private val store: AdminStore,
) {
    val isConfigured: Boolean get() = auth != null && api != null

    fun isSignedIn(): Boolean = store.accessToken() != null

    fun signedInEmail(): String? = store.email()

    suspend fun signIn(email: String, password: String): ApiResult<Unit> {
        val client = auth ?: return ApiResult.Failed("not_configured")
        val address = email.trim()
        return when (val result = client.signIn(address, password)) {
            is ApiResult.Ok -> {
                store.save(result.value.accessToken, result.value.refreshToken, address)
                ApiResult.Ok(Unit)
            }
            is ApiResult.Failed -> result
        }
    }

    fun signOut() = store.clear()

    suspend fun players(search: String, offset: Int = 0): ApiResult<AdminPlayers> =
        withSession { admin, session -> admin.listPlayers(session, search, offset) }

    /** Returns the new VIP end date (ISO timestamp). */
    suspend fun grantVip(playerId: String, days: Int): ApiResult<String?> =
        withSession { admin, session -> admin.grantVip(session, playerId, days) }

    suspend fun revokeVip(playerId: String): ApiResult<Unit> =
        withSession { admin, session -> admin.revokeVip(session, playerId) }

    suspend fun reports(): ApiResult<List<AdminReport>> =
        withSession { admin, session -> admin.listReports(session) }

    private suspend fun <T> withSession(block: suspend (AdminApi, String) -> ApiResult<T>): ApiResult<T> {
        val admin = api ?: return ApiResult.Failed("not_configured")
        val session = store.accessToken() ?: return ApiResult.Failed("not_signed_in")
        val first = block(admin, session)
        if (first !is ApiResult.Failed || first.code != "http_401") return first

        // The access token expires after about an hour: exchange the refresh token once and retry.
        val refresh = store.refreshToken()
        val authClient = auth
        if (refresh == null || authClient == null) return expired()
        return when (val renewed = authClient.refresh(refresh)) {
            is ApiResult.Ok -> {
                store.updateTokens(renewed.value.accessToken, renewed.value.refreshToken)
                block(admin, renewed.value.accessToken)
            }
            is ApiResult.Failed -> expired()
        }
    }

    private fun <T> expired(): ApiResult<T> {
        store.clear()
        return ApiResult.Failed("session_expired")
    }
}
