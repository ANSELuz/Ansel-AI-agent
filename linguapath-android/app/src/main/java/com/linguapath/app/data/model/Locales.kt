package com.linguapath.app.data.model

/** Languages a learner can study. Each one needs a course folder under assets/courses. */
val courseLanguages = listOf("en", "de", "ru")

/** BCP-47 tag used by TextToSpeech and SpeechRecognizer for each course language. */
fun localeFor(language: String): String = when (language) {
    "en" -> "en-US"
    "de" -> "de-DE"
    "ru" -> "ru-RU"
    "es" -> "es-ES"
    else -> "en-US"
}

/** English name of a language, used in AI tutor and exercise-generation prompts. */
fun languageNameFor(language: String): String = when (language) {
    "en" -> "English"
    "de" -> "German"
    "ru" -> "Russian"
    "es" -> "Spanish"
    else -> "English"
}
