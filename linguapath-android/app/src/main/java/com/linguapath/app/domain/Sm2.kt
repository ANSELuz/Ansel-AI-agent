package com.linguapath.app.domain

import kotlin.math.max
import kotlin.math.roundToInt

/**
 * SuperMemo-2 spaced repetition. Days are epoch days so the scheduler is
 * deterministic and easy to unit test.
 */
data class SrsState(
    val ease: Double = 2.5,
    val intervalDays: Int = 0,
    val repetitions: Int = 0,
    val dueDay: Long = 0L,
)

enum class ReviewGrade(val quality: Int) {
    AGAIN(1),
    HARD(3),
    GOOD(4),
    EASY(5),
}

object Sm2 {
    private const val MIN_EASE = 1.3

    fun review(state: SrsState, grade: ReviewGrade, today: Long): SrsState {
        val q = grade.quality
        if (q < 3) {
            // Failed recall: relearn tomorrow, keep ease but penalise a little.
            return state.copy(
                ease = max(MIN_EASE, state.ease - 0.2),
                repetitions = 0,
                intervalDays = 1,
                dueDay = today + 1,
            )
        }

        val repetitions = state.repetitions + 1
        val ease = max(
            MIN_EASE,
            state.ease + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)),
        )
        val interval = when (repetitions) {
            1 -> if (grade == ReviewGrade.EASY) 4 else 1
            2 -> if (grade == ReviewGrade.EASY) 10 else 6
            else -> (state.intervalDays * ease * if (grade == ReviewGrade.HARD) 0.8 else 1.0).roundToInt()
        }.coerceAtLeast(1)

        return SrsState(
            ease = ease,
            intervalDays = interval,
            repetitions = repetitions,
            dueDay = today + interval,
        )
    }
}
