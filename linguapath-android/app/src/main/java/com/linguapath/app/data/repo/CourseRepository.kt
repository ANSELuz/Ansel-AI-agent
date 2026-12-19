package com.linguapath.app.data.repo

import android.content.Context
import com.linguapath.app.data.model.CourseFile
import com.linguapath.app.data.model.CourseMeta
import com.linguapath.app.data.model.LessonDef
import com.linguapath.app.data.model.LessonKind
import com.linguapath.app.data.model.LevelDef
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.model.NativeLocalizer
import com.linguapath.app.data.model.NativeOverlay
import com.linguapath.app.data.model.Story
import com.linguapath.app.data.model.TitleOverlay
import com.linguapath.app.domain.PathStep
import com.linguapath.app.domain.Progression
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.builtins.ListSerializer

/** A lesson placed on the global, strictly sequential learning path. */
data class LessonRef(
    val key: String,
    val lesson: LessonDef,
    val cefr: String,
    val levelIndex: Int,
    val unitId: String,
    val unitTitle: String,
    val unitTheme: String,
    val indexInUnit: Int,
    val globalIndex: Int,
)

class CourseRepository(private val context: Context) {

    private val cache = mutableMapOf<String, CourseFile>()
    private val mutex = Mutex()

    /**
     * The course as the learner sees it: lessons, stories and titles written in their own
     * language [native]. Progress keys stay the same for every own language.
     */
    suspend fun course(language: String, native: String): CourseFile = mutex.withLock {
        cache.getOrPut("$language|$native") {
            withContext(Dispatchers.IO) { loadLocalized(language, native) }
        }
    }

    /** English instruction text -> the learner's language, for exercises created at runtime. */
    suspend fun instructions(language: String, native: String): Map<String, String> =
        withContext(Dispatchers.IO) { readOverlay(language, native)?.instructions.orEmpty() }

    private fun loadLocalized(language: String, native: String): CourseFile {
        val base = loadCourse(language)
        val translated = readOverlay(language, native)?.let { NativeLocalizer.localizeCourse(base, it) } ?: base
        return readTitles(language, native)?.let { NativeLocalizer.localizeTitles(translated, it) } ?: translated
    }

    private fun assetsIn(language: String): List<String> =
        context.assets.list("courses/$language").orEmpty().toList()

    private fun readAsset(path: String): String = context.assets.open(path).bufferedReader().use { it.readText() }

    /** courses/<language>/native-<native>.json, or null when this pair has no translation file. */
    private fun readOverlay(language: String, native: String): NativeOverlay? {
        val name = "native-$native.json"
        if (name !in assetsIn(language)) return null
        return LinguaJson.decodeFromString(NativeOverlay.serializer(), readAsset("courses/$language/$name"))
    }

    /** courses/<language>/titles-<native>.json, or null when this pair has no title file. */
    private fun readTitles(language: String, native: String): TitleOverlay? {
        val name = "titles-$native.json"
        if (name !in assetsIn(language)) return null
        return LinguaJson.decodeFromString(TitleOverlay.serializer(), readAsset("courses/$language/$name"))
    }

    private fun loadCourse(language: String): CourseFile {
        val files = assetsIn(language)
        val meta = LinguaJson.decodeFromString(CourseMeta.serializer(), readAsset("courses/$language/meta.json"))
        val levels = CEFR_LEVELS.mapNotNull { cefr ->
            val file = "${cefr.lowercase()}.json"
            if (file in files) {
                LinguaJson.decodeFromString(LevelDef.serializer(), readAsset("courses/$language/$file"))
            } else {
                null
            }
        }
        val stories = if ("stories.json" in files) {
            LinguaJson.decodeFromString(ListSerializer(Story.serializer()), readAsset("courses/$language/stories.json"))
        } else {
            emptyList()
        }
        return CourseFile(
            language = meta.language,
            displayName = meta.displayName,
            locale = meta.locale,
            levels = levels,
            stories = stories,
        )
    }

    private companion object {
        val CEFR_LEVELS = listOf("A1", "A2", "B1", "B2", "C1", "C2")
    }

    /** Every lesson of the course in learning order (A1 unit 1 lesson 1 ... C2). */
    suspend fun learningPath(language: String, native: String): List<LessonRef> {
        val course = course(language, native)
        val result = mutableListOf<LessonRef>()
        for ((levelIndex, level) in course.levels.withIndex()) {
            for (unit in level.units) {
                for ((indexInUnit, lesson) in unit.lessons.withIndex()) {
                    result += LessonRef(
                        key = "$language/${lesson.id}",
                        lesson = lesson,
                        cefr = level.cefr,
                        levelIndex = levelIndex,
                        unitId = unit.id,
                        unitTitle = unit.title,
                        unitTheme = unit.theme,
                        indexInUnit = indexInUnit,
                        globalIndex = result.size,
                    )
                }
            }
            level.exam?.let { exam ->
                result += LessonRef(
                    key = "$language/${exam.id}",
                    lesson = exam,
                    cefr = level.cefr,
                    levelIndex = levelIndex,
                    unitId = "exam-${level.cefr}",
                    unitTitle = exam.title,
                    unitTheme = "exam",
                    indexInUnit = 0,
                    globalIndex = result.size,
                )
            }
        }
        return result
    }

    /**
     * A lesson is open only when every lesson before it is completed.
     * The first lesson of the path is always open.
     */
    fun unlockedKeys(path: List<LessonRef>, completedKeys: Set<String>): Set<String> =
        Progression.unlocked(
            path.map { PathStep(it.key, it.levelIndex, exam = it.lesson.kind == LessonKind.EXAM) },
            completedKeys,
        )

    /** The lesson the learner should do next, or null when the path is finished. */
    fun nextLesson(path: List<LessonRef>, completedKeys: Set<String>): LessonRef? =
        path.firstOrNull { it.key !in completedKeys }

    suspend fun stories(language: String, native: String, cefr: String?): List<Story> =
        course(language, native).stories.filter { cefr == null || it.cefr == cefr }
}
