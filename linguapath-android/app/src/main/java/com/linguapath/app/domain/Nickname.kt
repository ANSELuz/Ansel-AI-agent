package com.linguapath.app.domain

/**
 * Rules for public nicknames shown in the worldwide ranking. The server enforces the same
 * rules; this check gives the learner an answer before anything is sent.
 */
object Nickname {
    const val MIN_LENGTH = 3
    const val MAX_LENGTH = 20

    private val allowedCharacters = Regex("[\\p{L}\\p{Nd}_ ]+")
    private val reserved = setOf(
        "admin", "administrator", "moderator", "support", "system", "linguapath",
        "anthropic", "claude", "null", "undefined",
    )

    enum class Problem { TOO_SHORT, TOO_LONG, BAD_CHARACTERS, RESERVED }

    /** The nickname as it is stored: surrounding spaces removed. */
    fun clean(raw: String): String = raw.trim()

    /** The first rule the name breaks, or null when it is acceptable. */
    fun problem(raw: String): Problem? {
        val name = clean(raw)
        return when {
            name.length < MIN_LENGTH -> Problem.TOO_SHORT
            name.length > MAX_LENGTH -> Problem.TOO_LONG
            !allowedCharacters.matches(name) -> Problem.BAD_CHARACTERS
            name.lowercase() in reserved -> Problem.RESERVED
            else -> null
        }
    }
}
