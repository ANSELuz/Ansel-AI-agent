package com.linguapath.app.data.model

/** BCP-47 tag used by TextToSpeech and SpeechRecognizer for each course language. */
fun localeFor(language: String): String = when (language) {
    "en" -> "en-US"
    "de" -> "de-DE"
    "es" -> "es-ES"
    else -> "en-US"
}
