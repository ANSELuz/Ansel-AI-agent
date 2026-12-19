package com.linguapath.app.data.remote

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.put

/**
 * Builds the lesson results sent to the server: `[{"k": "en/en-a1-u1-l1", "a": 80}, ...]`
 * where "a" is the best accuracy (0-100) for that lesson. The server works out the XP
 * itself, so the app never sends an XP value.
 */
object RankingPayload {
    fun build(results: Collection<Pair<String, Int>>): JsonArray = buildJsonArray {
        for ((lessonKey, accuracy) in results) {
            addJsonObject {
                put("k", lessonKey)
                put("a", accuracy)
            }
        }
    }
}
