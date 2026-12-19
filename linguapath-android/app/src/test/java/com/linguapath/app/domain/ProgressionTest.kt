package com.linguapath.app.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class ProgressionTest {

    private val a1 = listOf(
        PathStep("a1-l1", 0, exam = false),
        PathStep("a1-l2", 0, exam = false),
        PathStep("a1-cp", 0, exam = false),
        PathStep("a1-exam", 0, exam = true),
    )
    private val a2 = listOf(
        PathStep("a2-l1", 1, exam = false),
        PathStep("a2-exam", 1, exam = true),
    )
    private val path = a1 + a2

    @Test
    fun atStartOnlyFirstLessonAndFirstLevelExamAreOpen() {
        assertEquals(setOf("a1-l1", "a1-exam"), Progression.unlocked(path, emptySet()))
    }

    @Test
    fun finishingALessonOpensTheNextOne() {
        assertEquals(
            setOf("a1-l1", "a1-l2", "a1-exam"),
            Progression.unlocked(path, setOf("a1-l1")),
        )
    }

    @Test
    fun passingTheExamOpensTheWholeLevelAndTheNextLevel() {
        assertEquals(
            setOf("a1-l1", "a1-l2", "a1-cp", "a1-exam", "a2-l1", "a2-exam"),
            Progression.unlocked(path, setOf("a1-exam")),
        )
    }

    @Test
    fun finishingLessonsWithoutPassingTheExamKeepsTheNextLevelLocked() {
        assertEquals(
            setOf("a1-l1", "a1-l2", "a1-cp", "a1-exam"),
            Progression.unlocked(path, setOf("a1-l1", "a1-l2", "a1-cp")),
        )
    }

    @Test
    fun completedLevelStaysOpenForReview() {
        val unlocked = Progression.unlocked(path, setOf("a1-l1", "a1-l2", "a1-cp", "a1-exam"))
        assertEquals(setOf("a1-l1", "a1-l2", "a1-cp", "a1-exam", "a2-l1", "a2-exam"), unlocked)
    }

    @Test
    fun levelWithoutExamOpensTheNextLevelWhenAllItsStepsAreDone() {
        val plain = listOf(
            PathStep("x-l1", 0, exam = false),
            PathStep("x-l2", 0, exam = false),
            PathStep("y-l1", 1, exam = false),
        )
        assertEquals(setOf("x-l1", "x-l2"), Progression.unlocked(plain, setOf("x-l1")))
        assertEquals(
            setOf("x-l1", "x-l2", "y-l1"),
            Progression.unlocked(plain, setOf("x-l1", "x-l2")),
        )
    }

    @Test
    fun nextReturnsFirstIncompleteStepAndNullWhenFinished() {
        assertEquals("a1-l1", Progression.next(path, emptySet())?.key)
        assertEquals("a2-l1", Progression.next(path, setOf("a1-l1", "a1-l2", "a1-cp", "a1-exam"))?.key)
        assertNull(Progression.next(path, path.map { it.key }.toSet()))
    }
}
