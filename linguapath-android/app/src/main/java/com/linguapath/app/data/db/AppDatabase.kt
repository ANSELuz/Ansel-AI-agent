package com.linguapath.app.data.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        LessonProgressEntity::class,
        DailyStatEntity::class,
        VocabCardEntity::class,
        ClipEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class AppDatabase : RoomDatabase() {
    abstract fun lessonProgress(): LessonProgressDao
    abstract fun dailyStats(): DailyStatDao
    abstract fun vocab(): VocabDao
    abstract fun clips(): ClipDao

    companion object {
        fun create(context: Context): AppDatabase =
            Room.databaseBuilder(context, AppDatabase::class.java, "linguapath.db")
                .build()
    }
}
