package com.linguapath.app.data.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

data class Settings(
    /** Language the learner studies: en, de or ru. */
    val language: String = "en",
    val targetCefr: String = "C2",
    val dailyGoalMinutes: Int = 15,
    val speechRate: Float = 0.9f,
    val tutorModel: String = DEFAULT_TUTOR_MODEL,
    val gems: Int = 0,
    /** The learner's own language: uz or ru. Drives the interface and every explanation. */
    val nativeLanguage: String = "uz",
    /** False until the welcome screen has been completed once. */
    val onboarded: Boolean = false,
)

/** Model used by the AI tutor. Change here if you want a different Claude model. */
const val DEFAULT_TUTOR_MODEL = "claude-haiku-5-5"

class AppSettings(private val context: Context) {

    private object Keys {
        val language = stringPreferencesKey("language")
        val targetCefr = stringPreferencesKey("target_cefr")
        val dailyGoal = intPreferencesKey("daily_goal_minutes")
        val speechRate = floatPreferencesKey("speech_rate")
        val tutorModel = stringPreferencesKey("tutor_model")
        val gems = intPreferencesKey("gems")
        val nativeLanguage = stringPreferencesKey("native_language")
        val onboarded = booleanPreferencesKey("onboarded")
    }

    val settings: Flow<Settings> = context.dataStore.data.map { prefs ->
        Settings(
            language = prefs[Keys.language] ?: "en",
            targetCefr = prefs[Keys.targetCefr] ?: "C2",
            dailyGoalMinutes = prefs[Keys.dailyGoal] ?: 15,
            speechRate = prefs[Keys.speechRate] ?: 0.9f,
            tutorModel = prefs[Keys.tutorModel] ?: DEFAULT_TUTOR_MODEL,
            gems = prefs[Keys.gems] ?: 0,
            nativeLanguage = prefs[Keys.nativeLanguage] ?: "uz",
            onboarded = prefs[Keys.onboarded] ?: false,
        )
    }

    suspend fun setLanguage(code: String) = context.dataStore.edit { it[Keys.language] = code }

    /** First run: stores the learner's choices and marks the welcome screen as done. */
    suspend fun completeOnboarding(learning: String, native: String) {
        context.dataStore.edit {
            it[Keys.language] = learning
            it[Keys.nativeLanguage] = native
            it[Keys.onboarded] = true
        }
        UiLanguage.store(context, native)
    }

    suspend fun setNativeLanguage(native: String) {
        context.dataStore.edit { it[Keys.nativeLanguage] = native }
        UiLanguage.store(context, native)
    }

    suspend fun setTargetCefr(level: String) = context.dataStore.edit { it[Keys.targetCefr] = level }

    suspend fun setDailyGoal(minutes: Int) = context.dataStore.edit { it[Keys.dailyGoal] = minutes }

    suspend fun setSpeechRate(rate: Float) = context.dataStore.edit { it[Keys.speechRate] = rate }

    suspend fun setTutorModel(model: String) = context.dataStore.edit { it[Keys.tutorModel] = model }

    suspend fun addGems(amount: Int) = context.dataStore.edit {
        it[Keys.gems] = (it[Keys.gems] ?: 0) + amount
    }
}
