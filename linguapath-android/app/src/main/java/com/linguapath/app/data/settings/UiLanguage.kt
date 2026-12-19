package com.linguapath.app.data.settings

import android.content.Context
import android.content.res.Configuration
import java.util.Locale

/**
 * The interface language follows the learner's own language. The value is also kept
 * in a plain SharedPreferences file, so the activity can read it synchronously before
 * the first frame (DataStore is asynchronous).
 */
object UiLanguage {
    private const val PREFS = "ui_prefs"
    private const val KEY_NATIVE = "native_language"

    fun store(context: Context, native: String) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_NATIVE, native).apply()
    }

    /** A context whose resources use the stored interface language, or [base] when none is stored yet. */
    fun wrap(base: Context): Context {
        val native = base.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_NATIVE, null)
            ?: return base
        val configuration = Configuration(base.resources.configuration)
        configuration.setLocale(Locale.forLanguageTag(native))
        return base.createConfigurationContext(configuration)
    }
}
