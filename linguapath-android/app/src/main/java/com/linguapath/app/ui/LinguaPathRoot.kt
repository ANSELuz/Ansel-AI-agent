package com.linguapath.app.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.School
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.linguapath.app.AppContainer
import com.linguapath.app.R
import com.linguapath.app.data.settings.Settings
import com.linguapath.app.ui.admin.AdminScreen
import com.linguapath.app.ui.clips.ClipsScreen
import com.linguapath.app.ui.leaderboard.LeaderboardScreen
import com.linguapath.app.ui.learn.LearnScreen
import com.linguapath.app.ui.lesson.LessonScreen
import com.linguapath.app.ui.onboarding.OnboardingScreen
import com.linguapath.app.ui.play.PlayScreen
import com.linguapath.app.ui.profile.ProfileScreen
import com.linguapath.app.ui.read.ReadScreen
import com.linguapath.app.ui.theme.LinguaTheme
import com.linguapath.app.ui.tutor.TutorScreen

object Routes {
    const val LEARN = "learn"
    const val READ = "read"
    const val PLAY = "play"
    const val TUTOR = "tutor"
    const val PROFILE = "profile"
    const val CLIPS = "clips"
    const val RANKING = "ranking"
    const val ADMIN = "admin"
    const val LESSON = "lesson/{language}/{lessonId}"

    fun lesson(language: String, lessonId: String) = "lesson/$language/$lessonId"
}

private enum class Tab(val route: String, val label: Int) {
    LEARN(Routes.LEARN, R.string.nav_learn),
    READ(Routes.READ, R.string.nav_read),
    PLAY(Routes.PLAY, R.string.nav_play),
    TUTOR(Routes.TUTOR, R.string.nav_tutor),
    PROFILE(Routes.PROFILE, R.string.nav_profile),
}

@Composable
fun LinguaPathRoot(container: AppContainer) {
    // Null until the saved settings are read, so a returning learner never sees the welcome screen.
    val settings by container.settings.settings.collectAsState(initial = null)
    LinguaTheme {
        val current = settings
        when {
            current == null -> Box(Modifier.fillMaxSize())
            !current.onboarded -> OnboardingScreen(container = container, initial = current)
            else -> LinguaApp(container = container, settings = current)
        }
    }
}

@Composable
private fun LinguaApp(container: AppContainer, settings: Settings) {
    val navController = rememberNavController()
    // Load today's energy (with the daily refill) on launch. With a server this also creates the player.
    LaunchedEffect(Unit) { container.economy.refresh() }
    val backStack by navController.currentBackStackEntryAsState()
    val currentDestination = backStack?.destination
    val showBottomBar = Tab.entries.any { tab ->
        currentDestination?.hierarchy?.any { it.route == tab.route } == true
    }

    Scaffold(
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    Tab.entries.forEach { tab ->
                        val selected = currentDestination?.hierarchy?.any { it.route == tab.route } == true
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) { saveState = true }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                Icon(
                                    imageVector = when (tab) {
                                        Tab.LEARN -> Icons.Filled.School
                                        Tab.READ -> Icons.AutoMirrored.Filled.MenuBook
                                        Tab.PLAY -> Icons.Filled.SportsEsports
                                        Tab.TUTOR -> Icons.Filled.AutoAwesome
                                        Tab.PROFILE -> Icons.Filled.Person
                                    },
                                    contentDescription = null,
                                )
                            },
                            label = { Text(stringResource(tab.label)) },
                        )
                    }
                }
            }
        },
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = Routes.LEARN,
            modifier = Modifier.padding(padding),
        ) {
            composable(Routes.LEARN) {
                LearnScreen(
                    container = container,
                    settings = settings,
                    onOpenLesson = { language, lessonId ->
                        navController.navigate(Routes.lesson(language, lessonId))
                    },
                )
            }
            composable(Routes.LESSON) { entry ->
                LessonScreen(
                    container = container,
                    language = entry.arguments?.getString("language").orEmpty(),
                    lessonId = entry.arguments?.getString("lessonId").orEmpty(),
                    nativeLanguage = settings.nativeLanguage,
                    onExit = { navController.popBackStack() },
                )
            }
            composable(Routes.READ) {
                ReadScreen(container = container, settings = settings)
            }
            composable(Routes.PLAY) {
                PlayScreen(
                    container = container,
                    settings = settings,
                    onOpenClips = { navController.navigate(Routes.CLIPS) },
                )
            }
            composable(Routes.CLIPS) {
                ClipsScreen(
                    container = container,
                    settings = settings,
                    onBack = { navController.popBackStack() },
                )
            }
            composable(Routes.TUTOR) {
                TutorScreen(container = container, settings = settings)
            }
            composable(Routes.PROFILE) {
                ProfileScreen(
                    container = container,
                    settings = settings,
                    onOpenLeaderboard = { navController.navigate(Routes.RANKING) },
                    onOpenAdmin = { navController.navigate(Routes.ADMIN) },
                )
            }
            composable(Routes.RANKING) {
                LeaderboardScreen(container = container, onBack = { navController.popBackStack() })
            }
            composable(Routes.ADMIN) {
                AdminScreen(container = container, onBack = { navController.popBackStack() })
            }
        }
    }
}
