package com.linguapath.app.smoke

import android.app.Application
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.linguapath.app.LinguaPathApp
import com.linguapath.app.MainActivity
import com.linguapath.app.data.settings.PlayerStore
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * Starts the real app under Robolectric: application container, Room, DataStore,
 * navigation and every bottom-bar tab. It catches startup and navigation crashes
 * that unit tests cannot see. Device-only features (speech, TTS, ExoPlayer) are not
 * covered here and still need a manual check on a phone.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AppSmokeTest {

    @get:Rule
    val rule = createAndroidComposeRule<MainActivity>()

    @Test
    fun firstLaunchShowsTheWelcomeScreen() {
        rule.waitForIdle()
        // The button may sit below the fold on a small screen, so check that the welcome screen is composed.
        assertEquals(1, rule.onAllNodes(hasText("Start learning")).fetchSemanticsNodes().size)
    }

    @Test
    fun everyBottomTabOpensWithoutCrashing() {
        rule.waitForIdle()
        // Finish the welcome screen the way its button does, but without rebuilding the activity.
        val app = ApplicationProvider.getApplicationContext<Application>() as LinguaPathApp
        runBlocking { app.container.settings.completeOnboarding("en", "uz") }
        rule.waitUntil(timeoutMillis = 10_000) {
            rule.onAllNodes(hasText("Learn") and hasClickAction()).fetchSemanticsNodes().isNotEmpty()
        }
        rule.waitForIdle()
        listOf("Learn", "Read", "Play", "AI Tutor", "Profile").forEach { label ->
            rule.onNode(hasText(label) and hasClickAction()).performClick()
            rule.waitForIdle()
        }
    }

    @Test
    fun playerStoreNeverThrowsEvenWhenSecureStorageIsUnavailable() {
        val store = PlayerStore(ApplicationProvider.getApplicationContext<Application>())
        // Under Robolectric the Keystore may be unavailable; the store must degrade, not crash.
        store.clear()
        assertNull(store.token())
    }
}
