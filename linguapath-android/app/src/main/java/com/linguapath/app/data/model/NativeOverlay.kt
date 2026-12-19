package com.linguapath.app.data.model

import kotlinx.serialization.Serializable

/*
 * Translations of a course into the learner's own language. Every file is optional:
 *   courses/<learning>/native-<own>.json  -> NativeOverlay (instructions, lesson text, glossaries)
 *   courses/<learning>/titles-<own>.json  -> TitleOverlay (level, unit and lesson titles)
 *   clips/<learning>-<own>.json           -> ClipOverlay (translations of catalog lines)
 * A missing file keeps the base content, so a new language never breaks a course.
 */

@Serializable
data class NativeOverlay(
    val native: String = "",
    /** English instruction text -> translated instruction. */
    val instructions: Map<String, String> = emptyMap(),
    /** lesson id -> exercise index (as text) -> the translated fields of that exercise. */
    val lessons: Map<String, Map<String, ExercisePatch>> = emptyMap(),
    /** story id -> translated glossary. */
    val stories: Map<String, StoryPatch> = emptyMap(),
)

@Serializable
data class ExercisePatch(
    /** The sentence to translate (translate exercises). */
    val prompt: String? = null,
    /** Translation of the target sentence (speak exercises). */
    val translation: String? = null,
    /** Translation of each right-hand word or phrase of a match exercise, in pair order. */
    val rights: List<String>? = null,
)

@Serializable
data class StoryPatch(
    /** Word of the story -> meaning. Keys must match the base glossary. */
    val glossary: Map<String, String>? = null,
)

@Serializable
data class TitleOverlay(
    /** CEFR level -> title, for example "A1" -> "Начальный". */
    val levels: Map<String, String> = emptyMap(),
    /** unit id -> title. */
    val units: Map<String, String> = emptyMap(),
    /** lesson id -> title. */
    val lessons: Map<String, String> = emptyMap(),
)

@Serializable
data class ClipOverlay(
    val native: String = "",
    /** title id -> episode id -> one translation per practice line, in order. */
    val titles: Map<String, Map<String, List<String>>> = emptyMap(),
)

/** Applies overlays to content. Pure functions: nothing here touches Android or the disk. */
object NativeLocalizer {

    fun localizeCourse(course: CourseFile, overlay: NativeOverlay): CourseFile = course.copy(
        levels = course.levels.map { level ->
            level.copy(
                units = level.units.map { unit ->
                    unit.copy(lessons = unit.lessons.map { lesson -> localizeLesson(lesson, overlay) })
                },
                exam = level.exam?.let { localizeLesson(it, overlay) },
            )
        },
        stories = course.stories.map { story -> localizeStory(story, overlay) },
    )

    fun localizeTitles(course: CourseFile, titles: TitleOverlay): CourseFile = course.copy(
        levels = course.levels.map { level ->
            level.copy(
                title = titles.levels[level.cefr] ?: level.title,
                exam = level.exam?.let { exam -> exam.copy(title = titles.lessons[exam.id] ?: exam.title) },
                units = level.units.map { unit ->
                    unit.copy(
                        title = titles.units[unit.id] ?: unit.title,
                        lessons = unit.lessons.map { lesson ->
                            lesson.copy(title = titles.lessons[lesson.id] ?: lesson.title)
                        },
                    )
                },
            )
        },
    )

    /** Translates the instruction line of exercises that are not stored in a course, such as AI-made ones. */
    fun localizeInstructions(exercises: List<Exercise>, instructions: Map<String, String>): List<Exercise> =
        exercises.map { it.localized(instructions, patch = null) }

    fun localizeCatalog(catalog: ClipCatalog, overlay: ClipOverlay): ClipCatalog = catalog.copy(
        titles = catalog.titles.map { title ->
            val episodes = overlay.titles[title.id] ?: return@map title
            title.copy(
                episodes = title.episodes.map { episode ->
                    val translations = episodes[episode.id] ?: return@map episode
                    episode.copy(
                        lines = episode.lines.mapIndexed { index, line ->
                            line.copy(tr = translations.getOrNull(index) ?: line.tr)
                        },
                    )
                },
            )
        },
    )

    private fun localizeLesson(lesson: LessonDef, overlay: NativeOverlay): LessonDef {
        val patches = overlay.lessons[lesson.id].orEmpty()
        return lesson.copy(
            exercises = lesson.exercises.mapIndexed { index, exercise ->
                exercise.localized(overlay.instructions, patches[index.toString()])
            },
        )
    }

    private fun localizeStory(story: Story, overlay: NativeOverlay): Story {
        val glossary = overlay.stories[story.id]?.glossary ?: return story
        return story.copy(glossary = story.glossary.mapValues { (word, base) -> glossary[word] ?: base })
    }

    private fun Exercise.localized(instructions: Map<String, String>, patch: ExercisePatch?): Exercise {
        val text = instructions[instruction] ?: instruction
        return when (this) {
            is MultipleChoice -> copy(instruction = text, prompt = patch?.prompt ?: prompt)
            is Translate -> copy(instruction = text, prompt = patch?.prompt ?: prompt)
            is FillBlank -> copy(instruction = text)
            is Reorder -> copy(instruction = text)
            is Listen -> copy(instruction = text)
            is Speak -> copy(instruction = text, translation = patch?.translation ?: translation)
            is Match -> copy(
                instruction = text,
                pairs = pairs.mapIndexed { index, pair ->
                    pair.copy(right = patch?.rights?.getOrNull(index) ?: pair.right)
                },
            )
        }
    }
}
