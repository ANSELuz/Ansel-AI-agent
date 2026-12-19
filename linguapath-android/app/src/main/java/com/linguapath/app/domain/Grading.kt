package com.linguapath.app.domain

import com.linguapath.app.data.model.Exercise
import com.linguapath.app.data.model.FillBlank
import com.linguapath.app.data.model.Listen
import com.linguapath.app.data.model.Match
import com.linguapath.app.data.model.MultipleChoice
import com.linguapath.app.data.model.Reorder
import com.linguapath.app.data.model.Speak
import com.linguapath.app.data.model.Translate

/** What the learner did on screen, independent of the exercise type. */
sealed interface Answer {
    data class Choice(val index: Int) : Answer
    data class Text(val value: String) : Answer
    data class Words(val words: List<String>) : Answer
    /** left -> right as chosen by the learner */
    data class Pairs(val map: Map<String, String>) : Answer
    data class Speech(val heard: String) : Answer
}

object Grading {

    fun isCorrect(exercise: Exercise, answer: Answer): Boolean = when (exercise) {
        is MultipleChoice -> answer is Answer.Choice && answer.index == exercise.answer
        is FillBlank -> answer is Answer.Choice && answer.index == exercise.answer
        is Translate -> answer is Answer.Text &&
            TextMatching.matchesAny(answer.value, exercise.accepted, threshold = 0.85)
        is Listen -> answer is Answer.Text &&
            TextMatching.matchesAny(answer.value, exercise.accepted, threshold = 0.85)
        is Reorder -> answer is Answer.Words &&
            TextMatching.normalize(answer.words.joinToString(" ")) == TextMatching.normalize(exercise.answer)
        is Speak -> answer is Answer.Speech && isSpokenGood(answer.heard, exercise.target)
        is Match -> answer is Answer.Pairs && exercise.pairs.all { pair ->
            answer.map[pair.left]?.let { it == pair.right } == true
        }
    }

    /** A spoken attempt passes when the whole sentence is close, or most words are present. */
    fun isSpokenGood(heard: String, target: String): Boolean {
        if (heard.isBlank()) return false
        return TextMatching.similarity(heard, target) >= 0.8 ||
            TextMatching.wordOverlap(heard, target) >= 0.75
    }

    /** Human-readable correct answer, shown under wrong answers. */
    fun correctAnswerText(exercise: Exercise): String = when (exercise) {
        is MultipleChoice -> exercise.options.getOrElse(exercise.answer) { "" }
        is FillBlank -> exercise.options.getOrElse(exercise.answer) { "" }
        is Translate -> exercise.accepted.firstOrNull().orEmpty()
        is Listen -> exercise.accepted.firstOrNull() ?: exercise.audio
        is Reorder -> exercise.answer
        is Speak -> exercise.target
        is Match -> exercise.pairs.joinToString(" · ") { "${it.left} = ${it.right}" }
    }
}

/** XP and star rules for finished lessons. */
object Rewards {

    fun accuracyPercent(correct: Int, total: Int): Int =
        if (total == 0) 0 else (correct * 100) / total

    /** 1 star for finishing, +1 at 80% accuracy, +1 at a perfect run. */
    fun stars(correct: Int, total: Int): Int {
        val accuracy = accuracyPercent(correct, total)
        return when {
            total == 0 -> 0
            accuracy == 100 -> 3
            accuracy >= 80 -> 2
            else -> 1
        }
    }

    fun xp(correct: Int, total: Int): Int = 10 + correct * 2 + if (accuracyPercent(correct, total) == 100) 5 else 0

    /** Gems are earned per finished lesson and bonus for perfect runs. */
    fun gems(stars: Int): Int = when (stars) {
        3 -> 5
        2 -> 3
        1 -> 2
        else -> 0
    }
}
