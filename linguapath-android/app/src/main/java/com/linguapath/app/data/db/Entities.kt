package com.linguapath.app.data.db

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

/** Best result for one lesson of one language. [lessonKey] is "<language>/<lessonId>". */
@Entity(tableName = "lesson_progress")
data class LessonProgressEntity(
    @PrimaryKey val lessonKey: String,
    val language: String,
    val stars: Int,
    val accuracy: Int,
    val completedAt: Long,
)

/** Activity per calendar day (epoch day). Drives XP totals and the streak. */
@Entity(tableName = "daily_stats")
data class DailyStatEntity(
    @PrimaryKey val epochDay: Long,
    val xp: Int,
    val minutes: Int,
    val lessons: Int,
)

/** Spaced-repetition flashcard built from lesson vocabulary or imported clips. */
@Entity(
    tableName = "vocab_cards",
    indices = [Index(value = ["language", "front"], unique = true)],
)
data class VocabCardEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val language: String,
    val front: String,
    val back: String,
    val ease: Double = 2.5,
    val intervalDays: Int = 0,
    val repetitions: Int = 0,
    val dueDay: Long = 0,
)

/**
 * A short line cut from a user-imported movie or cartoon. Only the URI of the
 * file the user already owns is stored; no media is bundled with the app.
 */
@Entity(tableName = "clips")
data class ClipEntity(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val language: String,
    val sourceTitle: String,
    val mediaUri: String,
    val isVideo: Boolean,
    val startMs: Long,
    val endMs: Long,
    val text: String,
)
