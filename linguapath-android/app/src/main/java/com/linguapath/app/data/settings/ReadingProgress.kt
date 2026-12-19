package com.linguapath.app.data.settings

import android.content.Context

/**
 * Reading progress for stories, kept on this device.
 * Progress is the share of the story the learner has scrolled through. A story counts as finished
 * once its questions have been checked.
 */
object ReadingProgress {
    private const val PREFS = "reading"
    private const val KEY_FINISHED = "finished"
    private const val KEY_LAST = "last_opened"

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun progress(context: Context, storyId: String): Float = prefs(context).getFloat("p:$storyId", 0f)

    fun setProgress(context: Context, storyId: String, value: Float) {
        prefs(context).edit().putFloat("p:$storyId", value.coerceIn(0f, 1f)).apply()
    }

    fun isFinished(context: Context, storyId: String): Boolean = storyId in finished(context)

    fun markFinished(context: Context, storyId: String) {
        // Copy the set: SharedPreferences hands back a set that must not be modified in place.
        val updated = finished(context) + storyId
        prefs(context).edit().putStringSet(KEY_FINISHED, updated).apply()
    }

    fun lastOpened(context: Context): String? = prefs(context).getString(KEY_LAST, null)

    fun setLastOpened(context: Context, storyId: String) {
        prefs(context).edit().putString(KEY_LAST, storyId).apply()
    }

    private fun finished(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_FINISHED, emptySet()).orEmpty().toSet()
}
