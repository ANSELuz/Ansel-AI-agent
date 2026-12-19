package com.linguapath.app

import android.content.Context
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.linguapath.app.data.settings.UiLanguage
import com.linguapath.app.ui.LinguaPathRoot

class MainActivity : ComponentActivity() {

    /** Resources follow the learner's own language, set on the welcome screen or in Profile. */
    override fun attachBaseContext(newBase: Context) {
        super.attachBaseContext(UiLanguage.wrap(newBase))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as LinguaPathApp).container
        setContent {
            LinguaPathRoot(container)
        }
    }
}
