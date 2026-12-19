package com.linguapath.app.data.model

import kotlinx.serialization.json.Json

/** Shared JSON configuration for course files and AI-generated exercises. */
val LinguaJson: Json = Json {
    ignoreUnknownKeys = true
    classDiscriminator = "type"
    isLenient = true
    prettyPrint = false
}
