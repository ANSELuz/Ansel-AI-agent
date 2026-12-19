package com.linguapath.app.domain

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

/**
 * Energy rules for learners: 45 energy a day, 15 to start a lesson, 5 per AI tutor message,
 * unlimited for VIP. The same numbers are used on the device now and on the server later.
 */
object Energy {
    const val MAX = 45
    const val LESSON_COST = 15
    const val AI_COST = 5

    /** The day boundary for the daily refill. */
    val ZONE: ZoneId = ZoneId.of("Asia/Tashkent")

    fun today(now: Instant): LocalDate = now.atZone(ZONE).toLocalDate()

    /** Once per day energy goes back up to [MAX]. A higher value (for example a gift) is kept. */
    fun refilled(energy: Int, lastDay: LocalDate, today: LocalDate): Int =
        if (lastDay.isBefore(today)) maxOf(energy, MAX) else energy

    fun isVip(vipUntil: Instant?, now: Instant): Boolean = vipUntil != null && vipUntil.isAfter(now)

    /** Energy left after paying [cost], or null when there is not enough. */
    fun pay(energy: Int, cost: Int): Int? = if (energy >= cost) energy - cost else null
}
