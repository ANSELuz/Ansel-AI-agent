package com.linguapath.app.domain

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate

class EnergyTest {

    private val monday = LocalDate.of(2026, 12, 21)
    private val tuesday = LocalDate.of(2026, 12, 22)

    @Test
    fun sameDayKeepsTheEnergyAsItIs() {
        assertEquals(12, Energy.refilled(12, lastDay = monday, today = monday))
    }

    @Test
    fun aNewDayRefillsToTheMaximum() {
        assertEquals(Energy.MAX, Energy.refilled(0, lastDay = monday, today = tuesday))
        assertEquals(Energy.MAX, Energy.refilled(30, lastDay = monday, today = tuesday))
    }

    @Test
    fun aNewDayNeverLowersAHigherValue() {
        assertEquals(60, Energy.refilled(60, lastDay = monday, today = tuesday))
    }

    @Test
    fun paymentTakesTheCostOrRefuses() {
        assertEquals(30, Energy.pay(45, Energy.LESSON_COST))
        assertEquals(0, Energy.pay(15, Energy.LESSON_COST))
        assertNull(Energy.pay(14, Energy.LESSON_COST))
        assertEquals(40, Energy.pay(45, Energy.AI_COST))
    }

    @Test
    fun vipIsActiveOnlyBeforeItsEnd() {
        val now = Instant.parse("2026-12-19T10:00:00Z")
        assertTrue(Energy.isVip(now.plusSeconds(60), now))
        assertFalse(Energy.isVip(now, now))
        assertFalse(Energy.isVip(now.minusSeconds(60), now))
        assertFalse(Energy.isVip(null, now))
    }

    @Test
    fun theDayBoundaryIsTashkentTime() {
        // 19:30 UTC on 21 Dec is already 00:30 on 22 Dec in Tashkent (UTC+5).
        val lateUtc = Instant.parse("2026-12-21T19:30:00Z")
        assertEquals(tuesday, Energy.today(lateUtc))
    }
}
