package com.linguapath.app.domain

/** One subtitle line with its timing, in milliseconds. */
data class SubtitleCue(
    val index: Int,
    val startMs: Long,
    val endMs: Long,
    val text: String,
)

/**
 * Parser for SubRip (.srt) subtitle files. Strips basic markup such as
 * `<i>` tags and ASS positioning blocks like `{\an8}` so the text is clean
 * enough to use in exercises.
 */
object SrtParser {

    private val timing = Regex(
        "(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{1,3})\\s*-->\\s*(\\d{1,2}):(\\d{2}):(\\d{2})[,.](\\d{1,3})",
    )
    private val htmlTags = Regex("<[^>]+>")
    private val assTags = Regex("\\{\\\\[^}]*}")

    fun parse(raw: String, maxCueChars: Int = 140): List<SubtitleCue> {
        val text = raw.removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
        val cues = mutableListOf<SubtitleCue>()
        for (block in text.split(Regex("\\n\\s*\\n"))) {
            val lines = block.lines().map { it.trim() }.filter { it.isNotEmpty() }
            val timingIndex = lines.indexOfFirst { timing.containsMatchIn(it) }
            if (timingIndex < 0) continue
            val match = timing.find(lines[timingIndex]) ?: continue
            val start = toMillis(match.groupValues, 1)
            val end = toMillis(match.groupValues, 5)
            val body = lines.drop(timingIndex + 1)
                .joinToString(" ") { clean(it) }
                .replace(Regex("\\s+"), " ")
                .trim()
            if (body.isBlank() || body.length > maxCueChars || end <= start) continue
            cues += SubtitleCue(index = cues.size + 1, startMs = start, endMs = end, text = body)
        }
        return cues
    }

    private fun clean(line: String): String =
        line.replace(assTags, "")
            .replace(htmlTags, "")
            .replace("&amp;", "&")
            .replace("&#39;", "'")
            .replace("&quot;", "\"")
            .trim()

    private fun toMillis(groups: List<String>, offset: Int): Long {
        val hours = groups[offset].toLong()
        val minutes = groups[offset + 1].toLong()
        val seconds = groups[offset + 2].toLong()
        // Fractions may have 1-3 digits: "5" -> 500ms, "50" -> 500ms, "500" -> 500ms.
        val fraction = groups[offset + 3].padEnd(3, '0').take(3).toLong()
        return ((hours * 60 + minutes) * 60 + seconds) * 1000 + fraction
    }
}
