package com.linguapath.app.domain

/** One step of the learning path, as far as unlocking is concerned. */
data class PathStep(val key: String, val levelIndex: Int, val exam: Boolean)

/**
 * Which steps of the path are open.
 *  - Inside a level, lessons and unit checks open one after another.
 *  - The level exam is open as soon as its level is. Passing it completes the level, so a learner
 *    who already knows the level can skip ahead.
 *  - A level opens when the exam of the level before it has been passed.
 *  - A completed level stays fully open, so it can be reviewed.
 */
object Progression {

    fun unlocked(steps: List<PathStep>, completed: Set<String>): Set<String> {
        val open = mutableSetOf<String>()
        var levelOpen = true
        for ((_, levelSteps) in steps.groupBy { it.levelIndex }.toSortedMap()) {
            if (!levelOpen) break
            // A level is done when its exam is passed. A level without an exam is done when all its steps are.
            val hasExam = levelSteps.any { it.exam }
            val levelDone = if (hasExam) {
                levelSteps.any { it.exam && it.key in completed }
            } else {
                levelSteps.all { it.key in completed }
            }
            var previousDone = true
            for (step in levelSteps) {
                if (step.exam || levelDone || previousDone) open += step.key
                if (!step.exam) previousDone = step.key in completed
            }
            levelOpen = levelDone
        }
        return open
    }

    /** The first step that is not completed yet, or null when the path is finished. */
    fun next(steps: List<PathStep>, completed: Set<String>): PathStep? =
        steps.firstOrNull { it.key !in completed }
}
