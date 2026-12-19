package com.linguapath.app.content

import com.linguapath.app.data.model.CourseMeta
import com.linguapath.app.data.model.FillBlank
import com.linguapath.app.data.model.courseLanguages
import com.linguapath.app.data.model.languageNameFor
import com.linguapath.app.data.model.localeFor
import com.linguapath.app.data.model.Listen
import com.linguapath.app.data.model.LevelDef
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.model.Match
import com.linguapath.app.data.model.MultipleChoice
import com.linguapath.app.data.model.Reorder
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Story
import com.linguapath.app.data.model.Translate
import com.linguapath.app.domain.TextMatching
import kotlinx.serialization.builtins.ListSerializer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Validates every shipped course file. Runs on the JVM and reads the assets
 * directly, so broken content fails the build before it reaches a learner.
 */
class CourseContentTest {

    private val coursesDir = File("src/main/assets/courses")
    private val cefrLevels = listOf("A1", "A2", "B1", "B2", "C1", "C2")

    @Test
    fun everyCourseHasMetaAndAllSixLevels() {
        for (language in courseLanguages) {
            val dir = File(coursesDir, language)
            assertTrue("missing course folder $language", dir.isDirectory)
            val meta = LinguaJson.decodeFromString(CourseMeta.serializer(), File(dir, "meta.json").readText())
            assertEquals(language, meta.language)
            for (cefr in cefrLevels) {
                assertTrue("$language is missing ${cefr.lowercase()}.json", File(dir, "${cefr.lowercase()}.json").exists())
            }
        }
    }

    @Test
    fun levelsAreOrderedAndLessonIdsAreUnique() {
        for (language in courseLanguages) {
            val ids = mutableListOf<String>()
            for (cefr in cefrLevels) {
                val level = readLevel(language, cefr)
                assertEquals("file name and cefr field must match", cefr, level.cefr)
                assertTrue("$cefr has no units", level.units.isNotEmpty())
                level.units.forEach { unit ->
                    assertTrue("unit ${unit.id} has no lessons", unit.lessons.isNotEmpty())
                    unit.lessons.forEach { ids += it.id }
                }
            }
            assertEquals("duplicate lesson ids in $language", ids.size, ids.toSet().size)
        }
    }

    @Test
    fun everyExerciseIsWellFormed() {
        for (language in courseLanguages) {
            for (cefr in cefrLevels) {
                readLevel(language, cefr).units.forEach { unit ->
                    unit.lessons.forEach { lesson ->
                        assertTrue("${lesson.id} has no exercises", lesson.exercises.isNotEmpty())
                        lesson.exercises.forEach { exercise ->
                            val where = "${lesson.id}: ${exercise.instruction}"
                            assertTrue("empty instruction in $where", exercise.instruction.isNotBlank())
                            when (exercise) {
                                is MultipleChoice -> {
                                    assertTrue("bad answer index in $where", exercise.answer in exercise.options.indices)
                                    assertEquals("duplicate options in $where", exercise.options.size, exercise.options.toSet().size)
                                }
                                is FillBlank -> {
                                    assertTrue("bad answer index in $where", exercise.answer in exercise.options.indices)
                                    assertTrue("sentence without blank in $where", exercise.sentence.contains("___"))
                                }
                                is Reorder -> {
                                    // The learner must be able to build the answer from exactly these words.
                                    val poolTokens = exercise.words.flatMap { TextMatching.normalize(it).split(' ') }
                                        .filter { it.isNotEmpty() }.sorted()
                                    val answerTokens = TextMatching.normalize(exercise.answer).split(' ')
                                        .filter { it.isNotEmpty() }.sorted()
                                    assertEquals("words do not build the answer in $where", answerTokens, poolTokens)
                                }
                                is Match -> {
                                    assertTrue("too few pairs in $where", exercise.pairs.size >= 2)
                                    assertEquals("duplicate left items in $where",
                                        exercise.pairs.size, exercise.pairs.map { it.left }.toSet().size)
                                    assertEquals("duplicate right items in $where",
                                        exercise.pairs.size, exercise.pairs.map { it.right }.toSet().size)
                                }
                                is Translate -> assertTrue("no accepted answers in $where", exercise.accepted.any { it.isNotBlank() })
                                is Listen -> {
                                    assertTrue("no audio in $where", exercise.audio.isNotBlank())
                                    assertTrue("no accepted answers in $where", exercise.accepted.any { it.isNotBlank() })
                                }
                                is Speak -> {
                                    assertTrue("no target in $where", exercise.target.isNotBlank())
                                    assertTrue("no translation in $where", exercise.translation.isNotBlank())
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    @Test
    fun storiesReferenceValidLevelsAndAnswers() {
        for (language in courseLanguages) {
            val file = File(coursesDir, "$language/stories.json")
            assertTrue("stories.json missing for $language", file.exists())
            val stories = LinguaJson.decodeFromString(ListSerializer(Story.serializer()), file.readText())
            // Every level has at least one story; a level may have more than one (the Read tab shows them as rows).
            cefrLevels.forEach { level ->
                assertTrue("no story for level $level in $language", stories.any { it.cefr == level })
            }
            assertEquals("story ids must be unique in $language", stories.size, stories.map { it.id }.toSet().size)
            for (story in stories) {
                assertTrue("bad cefr in ${story.id}", story.cefr in cefrLevels)
                assertTrue("story ${story.id} has no questions", story.questions.isNotEmpty())
                story.questions.forEach { q ->
                    assertTrue("bad answer index in ${story.id}", q.answer in q.options.indices)
                }
                story.glossary.keys.forEach { key ->
                    assertEquals("glossary key must be lowercase in ${story.id}", key.lowercase(), key)
                }
                assertFalse("empty text in ${story.id}", story.text.isBlank())
            }
        }
    }

    @Test
    fun everyCourseLanguageHasSpeechLocaleAndName() {
        for (language in courseLanguages) {
            assertTrue("no speech locale mapped for $language", localeFor(language).matches(Regex("[a-z]{2}-[A-Z]{2}")))
            assertFalse("no tutor name mapped for $language", languageNameFor(language) == "English" && language != "en")
        }
    }

    private fun readLevel(language: String, cefr: String): LevelDef {
        val file = File(coursesDir, "$language/${cefr.lowercase()}.json")
        return LinguaJson.decodeFromString(LevelDef.serializer(), file.readText())
    }
}
