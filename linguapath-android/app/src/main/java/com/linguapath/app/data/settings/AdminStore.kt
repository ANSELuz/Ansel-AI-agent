package com.linguapath.app.data.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * The administrator's Supabase session (access and refresh tokens) and the email used to
 * sign in. Encrypted like [PlayerStore]. The password is never stored.
 */
class AdminStore(private val context: Context) {

    private val prefs: SharedPreferences? by lazy { openOrReset() }

    fun accessToken(): String? = read { getString(KEY_ACCESS, null) }?.takeIf { it.isNotBlank() }

    fun refreshToken(): String? = read { getString(KEY_REFRESH, null) }?.takeIf { it.isNotBlank() }

    fun email(): String? = read { getString(KEY_EMAIL, null) }?.takeIf { it.isNotBlank() }

    fun save(accessToken: String, refreshToken: String, email: String) {
        runCatching {
            prefs?.edit()
                ?.putString(KEY_ACCESS, accessToken)
                ?.putString(KEY_REFRESH, refreshToken)
                ?.putString(KEY_EMAIL, email)
                ?.commit()
        }
    }

    fun updateTokens(accessToken: String, refreshToken: String) {
        runCatching {
            prefs?.edit()
                ?.putString(KEY_ACCESS, accessToken)
                ?.putString(KEY_REFRESH, refreshToken)
                ?.commit()
        }
    }

    fun clear() {
        runCatching { prefs?.edit()?.clear()?.commit() }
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
        const val FILE_NAME = "secure_admin"
        const val KEY_ACCESS = "admin_access_token"
        const val KEY_REFRESH = "admin_refresh_token"
        const val KEY_EMAIL = "admin_email"
    }
}
