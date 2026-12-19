package com.linguapath.app.ai

import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.settings.ApiKeyStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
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

class TutorException(message: String) : Exception(message)

/**
 * Thin client for the Anthropic Messages API. The API key comes from
 * [ApiKeyStore]; requests go straight from the device to api.anthropic.com.
 */
class TutorApi(private val keys: ApiKeyStore) {

    private val http = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(90, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    fun hasKey(): Boolean = keys.get() != null

    suspend fun chat(model: String, system: String, turns: List<ChatTurn>): String {
        val body = buildJsonObject {
            put("model", model)
            put("max_tokens", 1024)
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
        return send(body)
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

    private suspend fun send(body: JsonObject): String = withContext(Dispatchers.IO) {
        val apiKey = keys.get() ?: throw TutorException("API key missing")
        val request = Request.Builder()
            .url(ENDPOINT)
            .header("x-api-key", apiKey)
            .header("anthropic-version", API_VERSION)
            .header("content-type", "application/json")
            .post(body.toString().toRequestBody(jsonMedia))
            .build()

        http.newCall(request).execute().use { response ->
            val payload = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                val message = runCatching {
                    Json.parseToJsonElement(payload).jsonObject["error"]
                        ?.jsonObject?.get("message")?.jsonPrimitive?.content
                }.getOrNull() ?: "HTTP ${response.code}"
                throw TutorException(message)
            }
            val root = Json.parseToJsonElement(payload).jsonObject
            val content: JsonArray = root["content"]?.jsonArray
                ?: throw TutorException("Empty response")
            content.mapNotNull { block ->
                val obj = block.jsonObject
                if (obj["type"]?.jsonPrimitive?.content == "text") obj["text"]?.jsonPrimitive?.content else null
            }.joinToString("\n").ifBlank { throw TutorException("Empty response") }
        }
    }

    private companion object {
        const val ENDPOINT = "https://api.anthropic.com/v1/messages"
        const val API_VERSION = "2023-06-01"
    }
}
