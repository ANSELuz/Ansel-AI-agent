package com.linguapath.app.data.remote

import org.junit.Assert.assertEquals
import org.junit.Test

class RankingPayloadTest {

    @Test
    fun buildsOneObjectPerLessonWithKeyAndAccuracy() {
        val json = RankingPayload.build(listOf("en/en-a1-u1-l1" to 80, "de/de-a1-u1-l1" to 100)).toString()
        assertEquals("[{\"k\":\"en/en-a1-u1-l1\",\"a\":80},{\"k\":\"de/de-a1-u1-l1\",\"a\":100}]", json)
    }

    @Test
    fun noResultsIsAnEmptyArray() {
        assertEquals("[]", RankingPayload.build(emptyList()).toString())
    }
}
