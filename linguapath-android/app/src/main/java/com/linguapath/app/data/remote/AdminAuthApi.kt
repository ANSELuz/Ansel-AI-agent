package com.linguapath.app.data.remote

import com.linguapath.app.data.model.LinguaJson
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

data class AdminTokens(val accessToken: String, val refreshToken: String)

/**
 * Supabase Auth for the administrator only (email and password). Players never sign in:
 * they are identified by their device secret. The password is sent once, over HTTPS, and
 * is not stored on the device; only the session tokens are kept.
 */
class AdminAuthApi(
    private val baseUrl: String,
    private val anonKey: String,
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .build(),
) {
    suspend fun signIn(email: String, password: String): ApiResult<AdminTokens> =
        exchange(
            grant = "password",
            body = buildJsonObject {
                put("email", email)
                put("password", password)
            },
        )

    suspend fun refresh(refreshToken: String): ApiResult<AdminTokens> =
        exchange(
            grant = "refresh_token",
            body = buildJsonObject { put("refresh_token", refreshToken) },
        )

    private suspend fun exchange(grant: String, body: JsonObject): ApiResult<AdminTokens> =
        withContext(Dispatchers.IO) {
            val request = Request.Builder()
                .url("$baseUrl/auth/v1/token?grant_type=$grant")
                .header("apikey", anonKey)
                .post(body.toString().toRequestBody(JSON_MEDIA))
                .build()
            try {
                http.newCall(request).execute().use { response ->
                    val text = response.body?.string().orEmpty()
                    if (!response.isSuccessful) {
                        // Supabase answers 400 for a wrong email or password.
                        val code = if (response.code == 400) "invalid_login" else "http_${response.code}"
                        return@withContext ApiResult.Failed(code)
                    }
                    val reply = LinguaJson.parseToJsonElement(text).jsonObject
                    val access = reply["access_token"]?.jsonPrimitive?.contentOrNull
                    val refresh = reply["refresh_token"]?.jsonPrimitive?.contentOrNull
                    if (access.isNullOrBlank() || refresh.isNullOrBlank()) {
                        return@withContext ApiResult.Failed("bad_response")
                    }
                    ApiResult.Ok(AdminTokens(access, refresh))
                }
            } catch (error: IOException) {
                ApiResult.Failed("network")
            } catch (error: IllegalArgumentException) {
                ApiResult.Failed("bad_response")
            }
        }

    private companion object {
        val JSON_MEDIA = "application/json; charset=utf-8".toMediaType()
    }
}
