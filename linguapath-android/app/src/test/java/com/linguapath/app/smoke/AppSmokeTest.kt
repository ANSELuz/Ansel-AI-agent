package com.linguapath.app.smoke

import android.app.Application
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.linguapath.app.MainActivity
import com.linguapath.app.data.settings.ApiKeyStore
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
    fun everyBottomTabOpensWithoutCrashing() {
        rule.waitForIdle()
        listOf("Learn", "Read", "Play", "AI Tutor", "Profile").forEach { label ->
            rule.onNode(hasText(label) and hasClickAction()).performClick()
            rule.waitForIdle()
        }
    }

    @Test
    fun apiKeyStoreNeverThrowsEvenWhenSecureStorageIsUnavailable() {
        val store = ApiKeyStore(ApplicationProvider.getApplicationContext<Application>())
        // Under Robolectric the Keystore may be unavailable; the store must degrade, not crash.
        store.clear()
        assertNull(store.get())
    }
}
