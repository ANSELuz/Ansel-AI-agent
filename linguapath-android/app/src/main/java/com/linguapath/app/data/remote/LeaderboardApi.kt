package com.linguapath.app.data.remote

import com.linguapath.app.data.model.LinguaJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Outcome of one server call. [Failed.code] is a server error code such as "nickname_taken". */
sealed interface ApiResult<out T> {
    data class Ok<out T>(val value: T) : ApiResult<T>
    data class Failed(val code: String) : ApiResult<Nothing>
}

/**
 * This device's player as the server reports it. Energy and VIP are decided on the server;
 * the app only displays them. The defaults match the server's rules.
 */
data class PlayerProfile(
    val nickname: String,
    val xp: Int,
    val lessonsDone: Int,
    val rank: Int,
    val energy: Int = ENERGY_MAX,
    val energyMax: Int = ENERGY_MAX,
    val vip: Boolean = false,
    val vipUntil: String? = null,
    val lessonCost: Int = LESSON_COST,
    val aiCost: Int = AI_COST,
    /** Energy taken by the call that returned this profile (0 for VIP or other calls). */
    val charged: Int = 0,
) {
    companion object {
        const val ENERGY_MAX = 45
        const val LESSON_COST = 15
        const val AI_COST = 5
    }
}

data class SyncSummary(val xp: Int, val lessonsDone: Int, val rank: Int)
data class LeaderboardRow(val rank: Int, val nickname: String, val xp: Int, val lessonsDone: Int)
data class WorldStats(val players: Long, val totalXp: Long, val lessonsCompleted: Long)
data class Leaderboard(val rows: List<LeaderboardRow>, val stats: WorldStats)

/**
 * Client for the backend. Every call is one POST to a database function (PostgREST RPC)
 * over HTTPS. Players are identified by their device secret, sent as a function argument.
 * The administrator calls ([AdminApi]) pass a Supabase Auth session token instead.
 */
class LeaderboardApi(
    private val baseUrl: String,
    private val anonKey: String,
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build(),
) {
    suspend fun ensurePlayer(token: String): ApiResult<PlayerProfile> =
        call("ensure_player", buildJsonObject { put("p_token", token) }) { profile(it) }

    suspend fun upsertPlayer(token: String, nickname: String): ApiResult<PlayerProfile> =
        call("upsert_player", buildJsonObject {
            put("p_token", token)
            put("p_nickname", nickname)
        }) { profile(it) }

    suspend fun startLesson(token: String, lessonKey: String): ApiResult<PlayerProfile> =
        call("start_lesson", buildJsonObject {
            put("p_token", token)
            put("p_lesson_key", lessonKey)
        }) { profile(it) }

    suspend fun spendAiMessage(token: String): ApiResult<PlayerProfile> =
        call("spend_ai_message", buildJsonObject { put("p_token", token) }) { profile(it) }

    suspend fun submitResults(token: String, results: JsonArray): ApiResult<SyncSummary> =
        call("submit_results", buildJsonObject {
            put("p_token", token)
            put("p_results", results)
        }) { obj ->
            SyncSummary(obj.int("xp"), obj.int("lessons_done"), obj.int("rank"))
        }

    suspend fun myProfile(token: String): ApiResult<PlayerProfile> =
        call("my_profile", buildJsonObject { put("p_token", token) }) { profile(it) }

    suspend fun leaderboard(limit: Int = 100): ApiResult<Leaderboard> =
        call("leaderboard", buildJsonObject { put("p_limit", limit) }) { obj ->
            val rows = obj["players"]?.jsonArray.orEmpty().map { element ->
                val row = element.jsonObject
                LeaderboardRow(row.int("rank"), row.text("nickname"), row.int("xp"), row.int("lessons_done"))
            }
            val stats = obj["stats"]?.jsonObject ?: JsonObject(emptyMap())
            Leaderboard(
                rows = rows,
                stats = WorldStats(stats.long("players"), stats.long("total_xp"), stats.long("lessons_completed")),
            )
        }

    suspend fun deletePlayer(token: String): ApiResult<Unit> =
        call("delete_player", buildJsonObject { put("p_token", token) }) { Unit }

    suspend fun reportPlayer(token: String, nickname: String, reason: String): ApiResult<Unit> =
        call("report_player", buildJsonObject {
            put("p_token", token)
            put("p_nickname", nickname)
            put("p_reason", reason)
        }) { Unit }

    /**
     * One RPC call. [bearer] is the caller's credential: the anon key for players (default),
     * or an administrator's session token.
     */
    internal suspend fun <T> call(
        function: String,
        body: JsonObject,
        bearer: String = anonKey,
        parse: (JsonObject) -> T,
    ): ApiResult<T> = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$baseUrl/rest/v1/rpc/$function")
            .header("apikey", anonKey)
            .header("Authorization", "Bearer $bearer")
            .post(body.toString().toRequestBody(JSON_MEDIA))
            .build()
        try {
            http.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                if (!response.isSuccessful) return@withContext ApiResult.Failed("http_${response.code}")
                val reply = LinguaJson.parseToJsonElement(text).jsonObject
                if (reply["ok"]?.jsonPrimitive?.booleanOrNull != true) {
                    return@withContext ApiResult.Failed(reply["error"]?.jsonPrimitive?.contentOrNull ?: "unknown")
                }
                ApiResult.Ok(parse(reply))
            }
        } catch (error: IOException) {
            ApiResult.Failed("network")
        } catch (error: IllegalArgumentException) {
            // Malformed JSON or an unexpected shape: never shown to the learner as-is.
            ApiResult.Failed("bad_response")
        }
    }

    private companion object {
        val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}

private fun profile(obj: JsonObject) = PlayerProfile(
    nickname = obj.text("nickname"),
    xp = obj.int("xp"),
    lessonsDone = obj.int("lessons_done"),
    rank = obj.int("rank"),
    energy = obj.intOr("energy", PlayerProfile.ENERGY_MAX),
    energyMax = obj.intOr("energy_max", PlayerProfile.ENERGY_MAX),
    vip = obj["vip"]?.jsonPrimitive?.booleanOrNull == true,
    vipUntil = obj["vip_until"]?.jsonPrimitive?.contentOrNull,
    lessonCost = obj.intOr("lesson_cost", PlayerProfile.LESSON_COST),
    aiCost = obj.intOr("ai_cost", PlayerProfile.AI_COST),
    charged = obj.intOr("charged", 0),
)

private fun JsonObject.text(key: String): String = this[key]?.jsonPrimitive?.contentOrNull.orEmpty()

private fun JsonObject.int(key: String): Int = this[key]?.jsonPrimitive?.intOrNull ?: 0

private fun JsonObject.intOr(key: String, default: Int): Int = this[key]?.jsonPrimitive?.intOrNull ?: default

private fun JsonObject.long(key: String): Long = this[key]?.jsonPrimitive?.longOrNull ?: 0L
