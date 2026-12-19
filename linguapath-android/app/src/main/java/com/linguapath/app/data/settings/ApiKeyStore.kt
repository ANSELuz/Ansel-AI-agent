package com.linguapath.app.data.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Stores the user's Anthropic API key encrypted with an AES-256 key held in
 * the Android Keystore. The key never leaves the device and is never logged.
 */
class ApiKeyStore(context: Context) {

    private val prefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "secure_keys",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    fun get(): String? = prefs.getString(KEY_ANTHROPIC, null)?.takeIf { it.isNotBlank() }

    fun save(apiKey: String) {
        prefs.edit().putString(KEY_ANTHROPIC, apiKey.trim()).apply()
    }

    fun clear() {
        prefs.edit().remove(KEY_ANTHROPIC).apply()
    }

    private companion object {
        const val KEY_ANTHROPIC = "anthropic_api_key"
    }
}
