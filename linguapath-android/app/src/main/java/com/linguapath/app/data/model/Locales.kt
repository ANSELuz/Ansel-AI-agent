package com.linguapath.app.data.model

/** Languages a learner can study. Each one needs a course folder under assets/courses. */
val courseLanguages = listOf("en", "de", "ru")

/** Languages a learner can pick as their own: the interface and the explanations use it. */
val nativeLanguages = listOf("uz", "ru")

/** Own-language choices for a learning language. A learner never studies a language in itself. */
fun nativeOptionsFor(learning: String): List<String> = nativeLanguages.filter { it != learning }

/** Each language written in its own name, for the pickers. */
val languageSelfNames: Map<String, String> = mapOf(
    "en" to "English",
    "de" to "Deutsch",
    "ru" to "Русский",
    "uz" to "O‘zbekcha",
)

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
    "uz" -> "Uzbek"
    "es" -> "Spanish"
    else -> "English"
}
