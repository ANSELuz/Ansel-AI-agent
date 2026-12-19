package com.linguapath.app.data.remote

import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

data class AdminPlayer(
    val id: String,
    val nickname: String,
    val xp: Int,
    val lessonsDone: Int,
    val energy: Int,
    val vip: Boolean,
    val vipUntil: String?,
    val reports: Int,
    val createdAt: String,
)

data class AdminPlayers(val total: Int, val players: List<AdminPlayer>)

data class AdminReport(
    val id: Long,
    val createdAt: String,
    val reason: String,
    val reportedPlayerId: String,
    val reportedNickname: String,
    val reporterNickname: String,
)

/**
 * Administrator functions. Each call carries the administrator's Supabase Auth session
 * token; the server refuses it unless that user is listed in admin_users.
 */
class AdminApi(private val api: LeaderboardApi) {

    suspend fun listPlayers(session: String, search: String, offset: Int, limit: Int = 50): ApiResult<AdminPlayers> =
        api.call("admin_list_players", buildJsonObject {
            put("p_search", search)
            put("p_limit", limit)
            put("p_offset", offset)
        }, bearer = session) { obj ->
            AdminPlayers(
                total = obj.int("total"),
                players = obj["players"]?.jsonArray.orEmpty().map { element ->
                    val row = element.jsonObject
                    AdminPlayer(
                        id = row.text("id"),
                        nickname = row.text("nickname"),
                        xp = row.int("xp"),
                        lessonsDone = row.int("lessons_done"),
                        energy = row.int("energy"),
                        vip = row["vip"]?.jsonPrimitive?.booleanOrNull == true,
                        vipUntil = row["vip_until"]?.jsonPrimitive?.contentOrNull,
                        reports = row.int("reports"),
                        createdAt = row.text("created_at"),
                    )
                },
            )
        }

    /** Returns the new VIP end date (ISO timestamp). */
    suspend fun grantVip(session: String, playerId: String, days: Int): ApiResult<String?> =
        api.call("admin_grant_vip", buildJsonObject {
            put("p_player_id", playerId)
            put("p_days", days)
        }, bearer = session) { obj -> obj["vip_until"]?.jsonPrimitive?.contentOrNull }

    suspend fun revokeVip(session: String, playerId: String): ApiResult<Unit> =
        api.call("admin_revoke_vip", buildJsonObject { put("p_player_id", playerId) }, bearer = session) { Unit }

    suspend fun listReports(session: String, limit: Int = 50): ApiResult<List<AdminReport>> =
        api.call("admin_list_reports", buildJsonObject { put("p_limit", limit) }, bearer = session) { obj ->
            obj["reports"]?.jsonArray.orEmpty().map { element ->
                val row = element.jsonObject
                AdminReport(
                    id = row["id"]?.jsonPrimitive?.longOrNull ?: 0L,
                    createdAt = row.text("created_at"),
                    reason = row.text("reason"),
                    reportedPlayerId = row.text("reported_player_id"),
                    reportedNickname = row.text("reported_nickname"),
                    reporterNickname = row.text("reporter_nickname"),
                )
            }
        }
}

private fun JsonObject.text(key: String): String = this[key]?.jsonPrimitive?.contentOrNull.orEmpty()

private fun JsonObject.int(key: String): Int = this[key]?.jsonPrimitive?.intOrNull ?: 0
