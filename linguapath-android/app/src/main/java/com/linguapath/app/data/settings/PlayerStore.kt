package com.linguapath.app.data.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import java.security.SecureRandom
import java.util.Base64

/**
 * Keeps this device's ranking identity: a random secret (the "token") and the nickname.
 * Stored encrypted, like the API key. The server only keeps a hash of the token, so
 * losing the token means losing the ranking profile, not the lessons.
 *
 * Like [ApiKeyStore], an unreadable store is reset instead of crashing the screen.
 */
class PlayerStore(private val context: Context) {

    private val prefs: SharedPreferences? by lazy { openOrReset() }

    fun token(): String? = read { getString(KEY_TOKEN, null) }?.takeIf { it.length >= MIN_TOKEN_LENGTH }

    fun nickname(): String? = read { getString(KEY_NICKNAME, null) }?.takeIf { it.isNotBlank() }

    /** The device secret, created on first use. Null when secure storage is unavailable. */
    fun ensureToken(): String? {
        token()?.let { return it }
        val store = prefs ?: return null
        val fresh = newToken()
        val saved = runCatching { store.edit().putString(KEY_TOKEN, fresh).commit() }.getOrDefault(false)
        return if (saved) fresh else null
    }

    fun saveNickname(nickname: String) {
        runCatching { prefs?.edit()?.putString(KEY_NICKNAME, nickname)?.commit() }
    }

    /** Forgets the ranking identity on this device. Lessons are not affected. */
    fun clear() {
        runCatching { prefs?.edit()?.clear()?.commit() }
    }

    private fun newToken(): String {
        val bytes = ByteArray(32)
        SecureRandom().nextBytes(bytes)
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)
    }

    private fun read(block: SharedPreferences.() -> String?): String? {
        val store = prefs ?: return null
        return runCatching { store.block() }.getOrNull()
    }

    private fun openOrReset(): SharedPreferences? =
        runCatching { open() }
            .recoverCatching {
                context.deleteSharedPreferences(FILE_NAME)
                open()
            }
            .getOrNull()

    private fun open(): SharedPreferences {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        return EncryptedSharedPreferences.create(
            context,
            FILE_NAME,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    private companion object {
        const val FILE_NAME = "secure_player"
        const val KEY_TOKEN = "player_token"
        const val KEY_NICKNAME = "player_nickname"
        const val MIN_TOKEN_LENGTH = 32
    }
}
