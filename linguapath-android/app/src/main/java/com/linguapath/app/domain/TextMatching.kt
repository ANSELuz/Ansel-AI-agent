package com.linguapath.app.domain

import java.text.Normalizer
import kotlin.math.max

/**
 * Lenient text comparison used by typed answers and speech practice.
 *
 * - case-insensitive, punctuation-insensitive, whitespace-insensitive
 * - German umlauts are accepted in their ASCII form (müde == muede)
 * - small typos are tolerated through a normalised Levenshtein similarity
 */
object TextMatching {

    private val apostrophes = Regex("['’`]")
    private val punctuation = Regex("[\\p{Punct}¡¿“”‘’«»…—–]")
    private val whitespace = Regex("\\s+")

    fun normalize(input: String): String {
        var text = input.lowercase()
            .replace("ß", "ss")
            .replace("ä", "ae")
            .replace("ö", "oe")
            .replace("ü", "ue")
        text = Normalizer.normalize(text, Normalizer.Form.NFD)
            .replace(Regex("\\p{M}+"), "")
        // Apostrophes are dropped, not spaced: "don't" == "dont", "I'd" == "id".
        text = text.replace(apostrophes, "")
        text = text.replace(punctuation, " ")
        return text.replace(whitespace, " ").trim()
    }

    /** 1.0 = identical after normalisation, 0.0 = nothing in common. */
    fun similarity(a: String, b: String): Double {
        val left = normalize(a)
        val right = normalize(b)
        if (left.isEmpty() && right.isEmpty()) return 1.0
        val longest = max(left.length, right.length)
        if (longest == 0) return 1.0
        return 1.0 - levenshtein(left, right).toDouble() / longest
    }

    /** True when [answer] matches any accepted string closely enough. */
    fun matchesAny(answer: String, accepted: List<String>, threshold: Double = 0.88): Boolean =
        accepted.any { similarity(answer, it) >= threshold }

    /** Word-level overlap, useful for long spoken sentences. 0.0..1.0 */
    fun wordOverlap(spoken: String, target: String): Double {
        val targetWords = normalize(target).split(' ').filter { it.isNotEmpty() }
        if (targetWords.isEmpty()) return 1.0
        val spokenWords = normalize(spoken).split(' ').filter { it.isNotEmpty() }.toMutableList()
        var hits = 0
        for (word in targetWords) {
            val index = spokenWords.indexOfFirst { similarity(it, word) >= 0.8 }
            if (index >= 0) {
                hits++
                spokenWords.removeAt(index)
            }
        }
        return hits.toDouble() / targetWords.size
    }

    fun levenshtein(a: String, b: String): Int {
        if (a == b) return 0
        if (a.isEmpty()) return b.length
        if (b.isEmpty()) return a.length
        var previous = IntArray(b.length + 1) { it }
        var current = IntArray(b.length + 1)
        for (i in 1..a.length) {
            current[0] = i
            for (j in 1..b.length) {
                val cost = if (a[i - 1] == b[j - 1]) 0 else 1
                current[j] = minOf(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost)
            }
            val swap = previous
            previous = current
            current = swap
        }
        return previous[b.length]
    }
}
