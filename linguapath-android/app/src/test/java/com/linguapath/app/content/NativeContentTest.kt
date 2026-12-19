package com.linguapath.app.content

import com.linguapath.app.data.model.ClipOverlay
import com.linguapath.app.data.model.CourseFile
import com.linguapath.app.data.model.ExercisePatch
import com.linguapath.app.data.model.LessonDef
import com.linguapath.app.data.model.LevelDef
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.model.Match
import com.linguapath.app.data.model.MatchPair
import com.linguapath.app.data.model.NativeLocalizer
import com.linguapath.app.data.model.NativeOverlay
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Story
import com.linguapath.app.data.model.TitleOverlay
import com.linguapath.app.data.model.Translate
import com.linguapath.app.data.model.UnitDef
import com.linguapath.app.data.model.courseLanguages
import com.linguapath.app.data.model.nativeOptionsFor
import com.linguapath.app.data.model.parseClipCatalog
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Checks that every translation file matches the course it translates. */
class NativeContentTest {
    private val courses = File("src/main/assets/courses")
    private val res = File("src/main/res")

    private fun levels(language: String): List<LevelDef> =
        listOf("a1", "a2", "b1", "b2", "c1", "c2").map { cefr ->
            LinguaJson.decodeFromString(LevelDef.serializer(), File(courses, "$language/$cefr.json").readText())
        }

    /** Every lesson of the course, including each level's checkpoints and exam. */
    private fun lessons(language: String): List<LessonDef> =
        levels(language).flatMap { level -> level.units.flatMap { it.lessons } + listOfNotNull(level.exam) }

    private fun stories(language: String): List<Story> =
        LinguaJson.decodeFromString(ListSerializer(Story.serializer()), File(courses, "$language/stories.json").readText())

    private fun overlay(language: String, native: String): NativeOverlay =
        LinguaJson.decodeFromString(NativeOverlay.serializer(), File(courses, "$language/native-$native.json").readText())

    private fun titles(language: String, native: String): TitleOverlay =
        LinguaJson.decodeFromString(TitleOverlay.serializer(), File(courses, "$language/titles-$native.json").readText())

    private fun stringKeys(file: File): Set<String> =
        Regex("""<string name="([^"]+)"""").findAll(file.readText()).map { it.groupValues[1] }.toSet()

    @Test
    fun every_own_language_choice_has_its_translation_files() {
        assertEquals(listOf("uz"), nativeOptionsFor("ru"))
        assertEquals(listOf("uz", "ru"), nativeOptionsFor("en"))
        courseLanguages.forEach { learning ->
            nativeOptionsFor(learning).forEach { native ->
                assertTrue("missing native-$native.json for $learning", File(courses, "$learning/native-$native.json").exists())
                assertTrue("missing titles-$native.json for $learning", File(courses, "$learning/titles-$native.json").exists())
            }
        }
    }

    @Test
    fun every_instruction_is_translated_for_every_own_language() {
        courseLanguages.forEach { learning ->
            val used = lessons(learning).flatMap { it.exercises }.map { it.instruction }.toSet()
            nativeOptionsFor(learning).forEach { native ->
                val missing = used - overlay(learning, native).instructions.keys
                assertTrue("$learning/$native has no translation for: $missing", missing.isEmpty())
            }
        }
    }

    @Test
    fun russian_lessons_translate_each_prompt_translation_and_match_pair() {
        listOf("en", "de").forEach { learning ->
            val byId = lessons(learning).associateBy { it.id }
            val patches = overlay(learning, "ru").lessons
            patches.keys.forEach { id -> assertNotNull("$learning: unknown lesson $id", byId[id]) }

            byId.values.forEach { lesson ->
                lesson.exercises.forEachIndexed { index, exercise ->
                    val patch = patches[lesson.id]?.get(index.toString())
                    val where = "$learning ${lesson.id}#$index"
                    when (exercise) {
                        is Translate -> assertNotNull("$where needs a Russian prompt", patch?.prompt)
                        is Speak -> assertNotNull("$where needs a Russian translation", patch?.translation)
                        is Match -> {
                            val rights = patch?.rights
                            assertNotNull("$where needs Russian pairs", rights)
                            assertEquals("$where: one Russian word per pair", exercise.pairs.size, rights!!.size)
                        }
                        else -> Unit
                    }
                }
            }

            // Every patch must sit on the exercise type it translates.
            patches.forEach { (id, byIndex) ->
                byIndex.forEach { (index, patch) ->
                    val exercise = byId.getValue(id).exercises.getOrNull(index.toInt())
                    assertNotNull("$learning $id#$index does not exist", exercise)
                    if (patch.prompt != null) assertTrue("$id#$index: prompt on ${exercise!!::class.simpleName}", exercise is Translate)
                    if (patch.translation != null) assertTrue("$id#$index: translation on ${exercise!!::class.simpleName}", exercise is Speak)
                    if (patch.rights != null) assertTrue("$id#$index: rights on ${exercise!!::class.simpleName}", exercise is Match)
                }
            }
        }
    }

    @Test
    fun russian_glossaries_use_exactly_the_stored_words() {
        listOf("en", "de").forEach { learning ->
            val base = stories(learning).associateBy { it.id }
            val overlayStories = overlay(learning, "ru").stories
            assertEquals("$learning: one Russian glossary per story", base.keys, overlayStories.keys)
            overlayStories.forEach { (id, patch) ->
                val words = patch.glossary.orEmpty()
                assertEquals("$id: glossary words", base.getValue(id).glossary.keys, words.keys)
                assertTrue("$id: blank meaning", words.values.all { it.isNotBlank() })
            }
        }
    }

    @Test
    fun every_level_unit_and_lesson_has_a_title_in_each_own_language() {
        courseLanguages.forEach { learning ->
            nativeOptionsFor(learning).forEach { native ->
                val titled = titles(learning, native)
                levels(learning).forEach { level ->
                    assertTrue("$learning/$native level ${level.cefr}", titled.levels[level.cefr].isNullOrBlank().not())
                    level.units.forEach { unit ->
                        assertTrue("$learning/$native unit ${unit.id}", titled.units[unit.id].isNullOrBlank().not())
                        unit.lessons.forEach { lesson ->
                            assertTrue("$learning/$native lesson ${lesson.id}", titled.lessons[lesson.id].isNullOrBlank().not())
                        }
                    }
                    level.exam?.let { exam ->
                        assertTrue("$learning/$native exam ${exam.id}", titled.lessons[exam.id].isNullOrBlank().not())
                    }
                }
            }
        }
    }

    @Test
    fun every_clip_line_has_a_russian_translation() {
        val catalog = parseClipCatalog(File("src/main/assets/clips/en.json").readText())
        val overlay = LinguaJson.decodeFromString(
            ClipOverlay.serializer(),
            File("src/main/assets/clips/en-ru.json").readText(),
        )
        catalog.titles.forEach { title ->
            val episodes = overlay.titles[title.id]
            assertNotNull("no Russian lines for ${title.id}", episodes)
            title.episodes.forEach { episode ->
                val lines = episodes!![episode.id]
                assertNotNull("no Russian lines for ${episode.id}", lines)
                assertEquals("${episode.id}: one translation per line", episode.lines.size, lines!!.size)
                assertTrue("${episode.id}: blank translation", lines.all { it.isNotBlank() })
            }
        }
    }

    @Test
    fun russian_and_uzbek_resources_define_every_string() {
        val base = stringKeys(File(res, "values/strings.xml"))
        assertEquals("values-ru", base, stringKeys(File(res, "values-ru/strings.xml")))
        assertEquals("values-uz", base, stringKeys(File(res, "values-uz/strings.xml")))
    }

    @Test
    fun overlay_changes_only_the_fields_it_names() {
        val course = CourseFile(
            language = "en",
            displayName = "English",
            locale = "en-US",
            levels = listOf(
                LevelDef(
                    cefr = "A1",
                    title = "Beginner",
                    units = listOf(
                        UnitDef(
                            id = "u",
                            title = "Unit",
                            theme = "people",
                            lessons = listOf(
                                LessonDef(
                                    id = "l",
                                    title = "Lesson",
                                    exercises = listOf(
                                        Translate("Translate into English", "Salom", listOf("Hello")),
                                        Match("Match the words", listOf(MatchPair("Hello", "Salom"), MatchPair("Bye", "Xayr"))),
                                        Speak("Say it out loud", "Hi", "Salom"),
                                    ),
                                ),
                            ),
                        ),
                    ),
                ),
            ),
            stories = emptyList(),
        )
        val overlay = NativeOverlay(
            native = "ru",
            instructions = mapOf("Translate into English" to "Переведите на английский"),
            lessons = mapOf(
                "l" to mapOf(
                    "0" to ExercisePatch(prompt = "Привет"),
                    "1" to ExercisePatch(rights = listOf("Привет", "Пока")),
                    "2" to ExercisePatch(translation = "Привет"),
                ),
            ),
        )

        val exercises = NativeLocalizer.localizeCourse(course, overlay).levels.single().units.single().lessons.single().exercises
        assertEquals("Переведите на английский", exercises[0].instruction)
        assertEquals("Привет", (exercises[0] as Translate).prompt)
        assertEquals("Match the words", exercises[1].instruction)
        val pairs = (exercises[1] as Match).pairs
        assertEquals(listOf("Hello", "Bye"), pairs.map { it.left })
        assertEquals(listOf("Привет", "Пока"), pairs.map { it.right })
        assertEquals("Привет", (exercises[2] as Speak).translation)
        assertEquals("Hi", (exercises[2] as Speak).target)
    }
}
