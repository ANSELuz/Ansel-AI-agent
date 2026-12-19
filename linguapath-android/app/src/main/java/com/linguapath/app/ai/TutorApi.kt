package com.linguapath.app.ai

import com.linguapath.app.Backend
import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.settings.PlayerStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

data class ChatTurn(val role: String, val content: String)

/**
 * A failed tutor call. [code] is the error code the server returned, when it gave one
 * (for example "not_enough_energy"), so the screen can explain it properly.
 */
class TutorException(
    message: String,
    val code: String? = null,
    val energy: Int = 0,
    val cost: Int = 0,
) : Exception(message)

/**
 * AI tutor client. The app holds no AI key: each request goes to the backend's `tutor`
 * edge function, which checks and charges the player's energy and then calls the model.
 * The function is described in linguapath-backend/supabase/functions/tutor.
 */
class TutorApi(private val backend: Backend?, private val players: PlayerStore) {

    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    /** False in a build without a backend: the tutor then says it is unavailable. */
    fun available(): Boolean = backend != null

    suspend fun chat(model: String, system: String, turns: List<ChatTurn>): String = withContext(Dispatchers.IO) {
        val config = backend ?: throw TutorException("AI tutor is not configured", code = "unavailable")
        val token = players.ensureToken() ?: throw TutorException("Secure storage is unavailable", code = "unavailable")
        val body = buildJsonObject {
            put("token", token)
            put("model", model)
            put("system", system)
            putJsonArray("messages") {
                for (turn in turns) {
                    addJsonObject {
                        put("role", turn.role)
                        put("content", turn.content)
                    }
                }
            }
        }
        val request = Request.Builder()
            .url("${config.url}/functions/v1/tutor")
            .header("apikey", config.anonKey)
            .header("Authorization", "Bearer ${config.anonKey}")
            .header("content-type", "application/json")
            .post(body.toString().toRequestBody(jsonMedia))
            .build()

        http.newCall(request).execute().use { response ->
            val payload = response.body?.string().orEmpty()
            val root = runCatching { Json.parseToJsonElement(payload).jsonObject }.getOrNull()
            if (!response.isSuccessful) {
                val code = root?.get("error")?.jsonPrimitive?.content
                throw TutorException(
                    message = code ?: "HTTP ${response.code}",
                    code = code,
                    energy = root?.get("energy")?.jsonPrimitive?.content?.toIntOrNull() ?: 0,
                    cost = root?.get("cost")?.jsonPrimitive?.content?.toIntOrNull() ?: 0,
                )
            }
            root?.get("reply")?.jsonPrimitive?.content?.takeIf { it.isNotBlank() }
                ?: throw TutorException("Empty response")
        }
    }

    /** Asks the tutor for new exercises in the app's own JSON schema, then validates them. */
    suspend fun generateExercises(
        model: String,
        language: String,
        cefr: String,
        topic: String,
        count: Int = 5,
    ): List<Exercise> {
        val prompt = TutorPrompts.exercisePrompt(language, cefr, topic, count)
        val text = chat(
            model = model,
            system = "You write language exercises as strict JSON. Output only a JSON array.",
            turns = listOf(ChatTurn("user", prompt)),
        )
        val cleaned = text.trim()
            .removePrefix("```json").removePrefix("```")
            .removeSuffix("```")
            .trim()
        return try {
            LinguaJson.decodeFromString(ListSerializer(Exercise.serializer()), cleaned)
        } catch (error: Exception) {
            throw TutorException("The generated lesson was not in the expected format")
        }
    }
}
