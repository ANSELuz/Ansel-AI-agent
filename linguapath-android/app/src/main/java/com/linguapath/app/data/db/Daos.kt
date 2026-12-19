package com.linguapath.app.data.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Update
import kotlinx.coroutines.flow.Flow

@Dao
interface LessonProgressDao {
    @Query("SELECT * FROM lesson_progress WHERE language = :language")
    fun observeForLanguage(language: String): Flow<List<LessonProgressEntity>>

    @Query("SELECT * FROM lesson_progress WHERE lessonKey = :key")
    suspend fun find(key: String): LessonProgressEntity?

    @Query("SELECT * FROM lesson_progress")
    suspend fun all(): List<LessonProgressEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: LessonProgressEntity)
}

@Dao
interface DailyStatDao {
    @Query("SELECT * FROM daily_stats WHERE epochDay = :day")
    suspend fun find(day: Long): DailyStatEntity?

    @Query("SELECT * FROM daily_stats ORDER BY epochDay DESC")
    fun observeAll(): Flow<List<DailyStatEntity>>

    @Query("SELECT * FROM daily_stats ORDER BY epochDay DESC")
    suspend fun all(): List<DailyStatEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: DailyStatEntity)
}

@Dao
interface VocabDao {
    @Query("SELECT * FROM vocab_cards WHERE language = :language AND dueDay <= :today ORDER BY dueDay ASC LIMIT :limit")
    suspend fun due(language: String, today: Long, limit: Int): List<VocabCardEntity>

    @Query("SELECT COUNT(*) FROM vocab_cards WHERE language = :language AND dueDay <= :today")
    fun observeDueCount(language: String, today: Long): Flow<Int>

    @Query("SELECT COUNT(*) FROM vocab_cards WHERE language = :language")
    suspend fun count(language: String): Int

    @Insert(onConflict = OnConflictStrategy.IGNORE)
    suspend fun insertIgnore(card: VocabCardEntity): Long

    @Update
    suspend fun update(card: VocabCardEntity)
}

@Dao
interface ClipDao {
    @Query("SELECT * FROM clips WHERE language = :language ORDER BY id DESC")
    fun observeForLanguage(language: String): Flow<List<ClipEntity>>

    @Insert
    suspend fun insertAll(clips: List<ClipEntity>)

    @Query("DELETE FROM clips WHERE sourceTitle = :sourceTitle")
    suspend fun deleteSource(sourceTitle: String)
}
