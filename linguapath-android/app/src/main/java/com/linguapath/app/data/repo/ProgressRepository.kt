package com.linguapath.app.data.repo

import com.linguapath.app.data.db.AppDatabase
import com.linguapath.app.data.db.DailyStatEntity
import com.linguapath.app.data.db.LessonProgressEntity
import com.linguapath.app.data.db.VocabCardEntity
import com.linguapath.app.data.model.LessonKind
import com.linguapath.app.data.settings.AppSettings
import com.linguapath.app.domain.ReviewGrade
import com.linguapath.app.domain.Rewards
import com.linguapath.app.domain.Sm2
import com.linguapath.app.domain.SrsState
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import java.time.LocalDate
import java.time.ZoneId

/** Result of finishing a lesson, shown on the completion screen. */
data class LessonOutcome(
    val stars: Int,
    val accuracy: Int,
    val xp: Int,
    val gems: Int,
    /** False for a checkpoint or exam below its pass mark. Nothing is recorded then. */
    val passed: Boolean = true,
    val passPercent: Int = 0,
    val isTest: Boolean = false,
    /** True when the finished test was a level exam. */
    val isExam: Boolean = false,
)

class ProgressRepository(
    private val db: AppDatabase,
    private val settings: AppSettings,
) {

    fun today(): Long = LocalDate.now(ZoneId.systemDefault()).toEpochDay()

    fun observeLessonProgress(language: String): Flow<Map<String, LessonProgressEntity>> =
        db.lessonProgress().observeForLanguage(language).map { list ->
            list.associateBy { it.lessonKey }
        }

    fun observeStats(): Flow<List<DailyStatEntity>> = db.dailyStats().observeAll()

    suspend fun completeLesson(
        language: String,
        lessonKey: String,
        correct: Int,
        total: Int,
        minutes: Int,
        kind: LessonKind = LessonKind.LESSON,
        passPercent: Int = 70,
    ): LessonOutcome {
        val accuracy = Rewards.accuracyPercent(correct, total)
        val isTest = kind != LessonKind.LESSON
        if (isTest && accuracy < passPercent) {
            // A failed checkpoint or exam is not recorded: the learner reviews and tries again.
            return LessonOutcome(
                stars = 0, accuracy = accuracy, xp = 0, gems = 0,
                passed = false, passPercent = passPercent, isTest = true, isExam = kind == LessonKind.EXAM,
            )
        }
        val stars = Rewards.stars(correct, total)
        val xp = Rewards.xp(correct, total)
        val gems = Rewards.gems(stars)
        val now = System.currentTimeMillis()

        val previous = db.lessonProgress().find(lessonKey)
        // Keep the best result, but always record that the lesson was completed.
        db.lessonProgress().upsert(
            LessonProgressEntity(
                lessonKey = lessonKey,
                language = language,
                stars = maxOf(stars, previous?.stars ?: 0),
                accuracy = maxOf(accuracy, previous?.accuracy ?: 0),
                completedAt = now,
            ),
        )

        val day = today()
        val existing = db.dailyStats().find(day)
        db.dailyStats().upsert(
            DailyStatEntity(
                epochDay = day,
                xp = (existing?.xp ?: 0) + xp,
                minutes = (existing?.minutes ?: 0) + minutes,
                lessons = (existing?.lessons ?: 0) + 1,
            ),
        )
        settings.addGems(gems)
        return LessonOutcome(
            stars = stars, accuracy = accuracy, xp = xp, gems = gems,
            passed = true, passPercent = passPercent, isTest = isTest, isExam = kind == LessonKind.EXAM,
        )
    }

    /** Adds vocabulary pairs (target -> translation) as spaced-repetition cards. */
    suspend fun addVocabulary(language: String, pairs: List<Pair<String, String>>) {
        val day = today()
        for ((front, back) in pairs) {
            if (front.isBlank() || back.isBlank()) continue
            db.vocab().insertIgnore(
                VocabCardEntity(
                    language = language,
                    front = front.trim(),
                    back = back.trim(),
                    dueDay = day,
                ),
            )
        }
    }

    fun observeDueCount(language: String): Flow<Int> =
        db.vocab().observeDueCount(language, today())

    suspend fun dueCards(language: String, limit: Int = 20): List<VocabCardEntity> =
        db.vocab().due(language, today(), limit)

    suspend fun reviewCard(card: VocabCardEntity, grade: ReviewGrade) {
        val next = Sm2.review(
            state = SrsState(card.ease, card.intervalDays, card.repetitions, card.dueDay),
            grade = grade,
            today = today(),
        )
        db.vocab().update(
            card.copy(
                ease = next.ease,
                intervalDays = next.intervalDays,
                repetitions = next.repetitions,
                dueDay = next.dueDay,
            ),
        )
    }

    /** Consecutive days with activity, counting today or yesterday as the head of the streak. */
    fun streakDays(stats: List<DailyStatEntity>, today: Long = today()): Int {
        val days = stats.filter { it.xp > 0 }.map { it.epochDay }.toSet()
        var cursor = if (today in days) today else today - 1
        var count = 0
        while (cursor in days) {
            count++
            cursor--
        }
        return count
    }
}
