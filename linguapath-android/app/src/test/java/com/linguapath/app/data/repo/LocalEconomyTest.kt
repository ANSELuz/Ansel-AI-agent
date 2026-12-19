package com.linguapath.app.data.repo

import com.linguapath.app.data.settings.EnergyStorage
import com.linguapath.app.data.settings.LocalEnergy
import com.linguapath.app.domain.Energy
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant

class LocalEconomyTest {

    /** In-memory stand-in for the DataStore storage. */
    private class MemoryStorage(var value: LocalEnergy? = null) : EnergyStorage {
        override suspend fun load(): LocalEnergy? = value
        override suspend fun save(value: LocalEnergy) {
            this.value = value
        }
    }

    // 10:00 UTC on 19 Dec 2026 is 15:00 in Tashkent.
    private var now: Instant = Instant.parse("2026-12-19T10:00:00Z")
    private val storage = MemoryStorage()
    private val economy = LocalEconomy(storage, clock = { now })

    @Test
    fun aNewPlayerHasFortyFiveEnergyAndThreeLessons() = runBlocking {
        economy.refresh()
        assertEquals(Energy.MAX, economy.state.first()!!.energy)

        assertEquals(EnergyGate.Allowed, economy.startLesson("en/en-a1-u1-l1"))
        assertEquals(30, economy.state.first()!!.energy)
        assertEquals(EnergyGate.Allowed, economy.startLesson("en/en-a1-u1-l2"))
        assertEquals(EnergyGate.Allowed, economy.startLesson("en/en-a1-u1-l3"))
        assertEquals(0, economy.state.first()!!.energy)

        assertEquals(
            EnergyGate.NoEnergy(energy = 0, cost = Energy.LESSON_COST),
            economy.startLesson("en/en-a1-u1-l4"),
        )
    }

    @Test
    fun anAiMessageCostsFiveEnergy() = runBlocking {
        economy.refresh()

        assertEquals(EnergyGate.Allowed, economy.spendAiMessage())
        assertEquals(40, economy.state.first()!!.energy)
    }

    @Test
    fun theNextDayRefillsEnergyOnce() = runBlocking {
        storage.value = LocalEnergy(energy = 0, day = Energy.today(now), vipUntil = null)
        economy.refresh()
        assertEquals(0, economy.state.first()!!.energy)

        now = Instant.parse("2026-12-20T08:00:00Z")
        economy.refresh()
        assertEquals(Energy.MAX, economy.state.first()!!.energy)

        economy.startLesson("en/en-a1-u1-l1")
        economy.refresh()
        assertEquals(30, economy.state.first()!!.energy)
    }

    @Test
    fun vipLessonsAndAiAreFree() = runBlocking {
        economy.refresh()
        economy.grantVip(days = 30)

        repeat(5) { economy.startLesson("en/en-a1-u1-l1") }
        repeat(5) { economy.spendAiMessage() }

        val state = economy.state.first()!!
        assertTrue(state.vip)
        assertEquals(Energy.MAX, state.energy)
    }

    @Test
    fun vipEndsWhenItsDateHasPassed() = runBlocking {
        economy.refresh()
        economy.grantVip(days = 1)
        now = now.plusSeconds(2 * 86_400L)

        economy.refresh()

        assertEquals(false, economy.state.first()!!.vip)
        assertEquals(EnergyGate.Allowed, economy.spendAiMessage())
        assertEquals(Energy.MAX - Energy.AI_COST, economy.state.first()!!.energy)
    }

    @Test
    fun grantingVipAgainExtendsTheCurrentPeriod() = runBlocking {
        economy.refresh()
        economy.grantVip(days = 10)
        val first = economy.state.first()!!.vipUntil!!

        economy.grantVip(days = 5)

        assertEquals(first.plusSeconds(5 * 86_400L), economy.state.first()!!.vipUntil)
    }
}
