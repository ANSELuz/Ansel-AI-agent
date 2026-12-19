package com.linguapath.app.data.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "settings")

data class Settings(
    val language: String = "en",
    val targetCefr: String = "C2",
    val dailyGoalMinutes: Int = 15,
    val speechRate: Float = 0.9f,
    val tutorModel: String = DEFAULT_TUTOR_MODEL,
    val gems: Int = 0,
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
    }

    val settings: Flow<Settings> = context.dataStore.data.map { prefs ->
        Settings(
            language = prefs[Keys.language] ?: "en",
            targetCefr = prefs[Keys.targetCefr] ?: "C2",
            dailyGoalMinutes = prefs[Keys.dailyGoal] ?: 15,
            speechRate = prefs[Keys.speechRate] ?: 0.9f,
            tutorModel = prefs[Keys.tutorModel] ?: DEFAULT_TUTOR_MODEL,
            gems = prefs[Keys.gems] ?: 0,
        )
    }

    suspend fun setLanguage(code: String) = context.dataStore.edit { it[Keys.language] = code }

    suspend fun setTargetCefr(level: String) = context.dataStore.edit { it[Keys.targetCefr] = level }

    suspend fun setDailyGoal(minutes: Int) = context.dataStore.edit { it[Keys.dailyGoal] = minutes }

    suspend fun setSpeechRate(rate: Float) = context.dataStore.edit { it[Keys.speechRate] = rate }

    suspend fun setTutorModel(model: String) = context.dataStore.edit { it[Keys.tutorModel] = model }

    suspend fun addGems(amount: Int) = context.dataStore.edit {
        it[Keys.gems] = (it[Keys.gems] ?: 0) + amount
    }
}
