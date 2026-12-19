package com.linguapath.app.data.repo

import android.content.Context
import com.linguapath.app.data.model.CourseFile
import com.linguapath.app.data.model.CourseMeta
import com.linguapath.app.data.model.LessonDef
import com.linguapath.app.data.model.LevelDef
import com.linguapath.app.data.model.LinguaJson
import com.linguapath.app.data.model.Story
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

    suspend fun course(language: String): CourseFile = mutex.withLock {
        cache.getOrPut(language) {
            withContext(Dispatchers.IO) { loadCourse(language) }
        }
    }

    private fun loadCourse(language: String): CourseFile {
        fun read(path: String): String =
            context.assets.open("courses/$language/$path").bufferedReader().use { it.readText() }

        val meta = LinguaJson.decodeFromString(CourseMeta.serializer(), read("meta.json"))
        val levels = CEFR_LEVELS.mapNotNull { cefr ->
            val file = "${cefr.lowercase()}.json"
            if (file in context.assets.list("courses/$language").orEmpty()) {
                LinguaJson.decodeFromString(LevelDef.serializer(), read(file))
            } else {
                null
            }
        }
        val stories = if ("stories.json" in context.assets.list("courses/$language").orEmpty()) {
            LinguaJson.decodeFromString(ListSerializer(Story.serializer()), read("stories.json"))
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
    suspend fun learningPath(language: String): List<LessonRef> {
        val course = course(language)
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
        }
        return result
    }

    /**
     * A lesson is open only when every lesson before it is completed.
     * The first lesson of the path is always open.
     */
    fun unlockedKeys(path: List<LessonRef>, completedKeys: Set<String>): Set<String> {
        val unlocked = mutableSetOf<String>()
        for ((index, ref) in path.withIndex()) {
            if (index == 0 || path[index - 1].key in completedKeys) {
                unlocked += ref.key
            } else {
                break
            }
        }
        return unlocked
    }

    /** The lesson the learner should do next, or null when the path is finished. */
    fun nextLesson(path: List<LessonRef>, completedKeys: Set<String>): LessonRef? =
        path.firstOrNull { it.key !in completedKeys }

    suspend fun stories(language: String, cefr: String?): List<Story> =
        course(language).stories.filter { cefr == null || it.cefr == cefr }
}
