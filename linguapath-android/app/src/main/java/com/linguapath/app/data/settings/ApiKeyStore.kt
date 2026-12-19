package com.linguapath.app.data.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Stores the user's Anthropic API key encrypted with an AES-256 key held in
 * the Android Keystore. The key never leaves the device and is never logged.
 *
 * Encrypted preferences can become unreadable, for example after a device
 * restore when the Keystore key no longer matches the stored data. Reading
 * the key must never crash the screens that use it: if the store cannot be
 * opened it is reset, and the learner simply enters the key again.
 */
class ApiKeyStore(private val context: Context) {

    private val prefs: SharedPreferences? by lazy { openOrReset() }

    fun get(): String? = read { getString(KEY_ANTHROPIC, null) }?.takeIf { it.isNotBlank() }

    /** Returns false when the key could not be written to secure storage. */
    fun save(apiKey: String): Boolean {
        val store = prefs ?: return false
        return runCatching {
            store.edit().putString(KEY_ANTHROPIC, apiKey.trim()).commit()
        }.getOrDefault(false)
    }

    fun clear() {
        runCatching { prefs?.edit()?.remove(KEY_ANTHROPIC)?.commit() }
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
        const val FILE_NAME = "secure_keys"
        const val KEY_ANTHROPIC = "anthropic_api_key"
    }
}
