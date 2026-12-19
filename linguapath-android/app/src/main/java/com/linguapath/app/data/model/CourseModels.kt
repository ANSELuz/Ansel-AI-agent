package com.linguapath.app.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/**
 * Layout of one course in assets:
 *   courses/<language>/meta.json      -> CourseMeta
 *   courses/<language>/a1.json ... c2.json -> LevelDef (one file per CEFR level)
 *   courses/<language>/stories.json   -> List<Story>
 * Levels are ordered A1 -> C2 and lessons are strictly sequential.
 */
@Serializable
data class CourseMeta(
    val language: String,
    val displayName: String,
    val locale: String,
)

/** Assembled in memory by CourseRepository from the files above. */
data class CourseFile(
    val language: String,
    val displayName: String,
    val locale: String,
    val levels: List<LevelDef>,
    val stories: List<Story>,
)

@Serializable
data class LevelDef(
    val cefr: String,
    val title: String,
    val units: List<UnitDef>,
    /**
     * Level exam. It is open as soon as the level is open, so a learner who already knows the level
     * can pass it and skip ahead. Passing it completes the level and opens the next one.
     */
    val exam: LessonDef? = null,
)

@Serializable
data class UnitDef(
    val id: String,
    val title: String,
    val theme: String,
    val lessons: List<LessonDef>,
)

@Serializable
data class LessonDef(
    val id: String,
    val title: String,
    val exercises: List<Exercise>,
    val kind: LessonKind = LessonKind.LESSON,
    /** Accuracy needed to pass a checkpoint or an exam. Lessons always count as done. */
    val passPercent: Int = 70,
)

@Serializable
enum class LessonKind {
    /** Ordinary lesson: finishing it is enough. */
    @SerialName("lesson") LESSON,
    /** Unit check at the end of a unit: must be passed before the next unit. */
    @SerialName("checkpoint") CHECKPOINT,
    /** Level exam: passing it completes the level. */
    @SerialName("exam") EXAM,
}

@Serializable
data class Story(
    val id: String,
    val cefr: String,
    val title: String,
    val text: String,
    val glossary: Map<String, String> = emptyMap(),
    val questions: List<Question>,
)

@Serializable
data class Question(
    val prompt: String,
    val options: List<String>,
    val answer: Int,
)

/**
 * Every exercise type the lesson engine understands. The `type` field in JSON
 * selects the subtype. The AI tutor produces the same schema, so generated
 * lessons go through the same validation and grading.
 */
@Serializable
sealed interface Exercise {
    /** Text shown to the learner as the instruction. */
    val instruction: String
}

@Serializable
@SerialName("choice")
data class MultipleChoice(
    override val instruction: String,
    val prompt: String,
    val options: List<String>,
    val answer: Int,
) : Exercise

@Serializable
@SerialName("translate")
data class Translate(
    override val instruction: String,
    val prompt: String,
    val accepted: List<String>,
) : Exercise

@Serializable
@SerialName("fill")
data class FillBlank(
    override val instruction: String,
    /** Sentence with the blank written as ___ */
    val sentence: String,
    val options: List<String>,
    val answer: Int,
) : Exercise

@Serializable
@SerialName("reorder")
data class Reorder(
    override val instruction: String,
    val words: List<String>,
    val answer: String,
) : Exercise

@Serializable
@SerialName("listen")
data class Listen(
    override val instruction: String,
    /** Text spoken by the text-to-speech engine; the learner types it. */
    val audio: String,
    val accepted: List<String>,
) : Exercise

@Serializable
@SerialName("speak")
data class Speak(
    override val instruction: String,
    val target: String,
    val translation: String,
) : Exercise

@Serializable
@SerialName("match")
data class Match(
    override val instruction: String,
    val pairs: List<MatchPair>,
) : Exercise

@Serializable
data class MatchPair(
    val left: String,
    val right: String,
)
