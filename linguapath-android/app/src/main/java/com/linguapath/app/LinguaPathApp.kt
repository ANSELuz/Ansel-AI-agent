package com.linguapath.app

import android.app.Application
import com.linguapath.app.BuildConfig
import com.linguapath.app.ai.TutorApi
import com.linguapath.app.data.db.AppDatabase
import com.linguapath.app.data.remote.AdminApi
import com.linguapath.app.data.remote.AdminAuthApi
import com.linguapath.app.data.remote.LeaderboardApi
import com.linguapath.app.data.repo.AdminRepository
import com.linguapath.app.data.repo.CourseRepository
import com.linguapath.app.data.repo.Economy
import com.linguapath.app.data.repo.LeaderboardRepository
import com.linguapath.app.data.repo.LocalEconomy
import com.linguapath.app.data.repo.ProgressRepository
import com.linguapath.app.data.repo.ServerEconomy
import com.linguapath.app.data.settings.AdminStore
import com.linguapath.app.data.settings.ApiKeyStore
import com.linguapath.app.data.settings.DataStoreEnergyStorage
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

    private val backend = backendConfig()
    private val remote = backend?.let { LeaderboardApi(it.url, it.anonKey) }
    val leaderboard = LeaderboardRepository(database, PlayerStore(app), remote)
    val admin = AdminRepository(
        auth = backend?.let { AdminAuthApi(it.url, it.anonKey) },
        api = remote?.let { AdminApi(it) },
        store = AdminStore(app),
    )

    /** Energy on this device. Also the fallback when no backend is configured. */
    val localEnergy = LocalEconomy(DataStoreEnergyStorage(app))

    /** The energy rules the app uses: on the server once it is connected, otherwise on this device. */
    val economy: Economy = if (backend != null) ServerEconomy(leaderboard) else localEnergy
    val tts: TtsEngine by lazy { TtsEngine(app) }
}

private data class Backend(val url: String, val anonKey: String)

/** Null when the build has no backend (see README: supabase.url / supabase.anonKey). */
private fun backendConfig(): Backend? {
    val url = BuildConfig.SUPABASE_URL.trimEnd('/')
    val key = BuildConfig.SUPABASE_ANON_KEY
    return if (url.startsWith("https://") && key.isNotBlank()) Backend(url, key) else null
}

class LinguaPathApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}
