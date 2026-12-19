package com.linguapath.app

import android.app.Application
import com.linguapath.app.BuildConfig
import com.linguapath.app.ai.TutorApi
import com.linguapath.app.data.db.AppDatabase
import com.linguapath.app.data.remote.LeaderboardApi
import com.linguapath.app.data.repo.CourseRepository
import com.linguapath.app.data.repo.LeaderboardRepository
import com.linguapath.app.data.repo.ProgressRepository
import com.linguapath.app.data.settings.ApiKeyStore
import com.linguapath.app.data.settings.AppSettings
import com.linguapath.app.data.settings.PlayerStore
import com.linguapath.app.media.TtsEngine

/** Manual dependency container: small app, no DI framework needed. */
class AppContainer(app: Application) {
    val database: AppDatabase = AppDatabase.create(app)
    val settings = AppSettings(app)
    val apiKeys = ApiKeyStore(app)
    val courses = CourseRepository(app)
    val progress = ProgressRepository(database, settings)
    val tutor = TutorApi(apiKeys)
    val leaderboard = LeaderboardRepository(database, PlayerStore(app), remoteApi())
    val tts: TtsEngine by lazy { TtsEngine(app) }
}

/** Null when the build has no ranking backend (see README: supabase.url / supabase.anonKey). */
private fun remoteApi(): LeaderboardApi? {
    val url = BuildConfig.SUPABASE_URL.trimEnd('/')
    val key = BuildConfig.SUPABASE_ANON_KEY
    return if (url.startsWith("https://") && key.isNotBlank()) LeaderboardApi(url, key) else null
}

class LinguaPathApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
