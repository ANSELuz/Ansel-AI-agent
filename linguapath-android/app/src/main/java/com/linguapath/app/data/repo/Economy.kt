package com.linguapath.app.data.repo

import com.linguapath.app.data.settings.EnergyStorage
import com.linguapath.app.data.settings.LocalEnergy
import com.linguapath.app.domain.Energy
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Instant
import java.time.OffsetDateTime

/** Whether a lesson or an AI tutor message may go ahead. */
sealed interface EnergyGate {
    data object Allowed : EnergyGate
    data class NoEnergy(val energy: Int, val cost: Int) : EnergyGate

    /** The energy could not be checked (no connection, or the server refused for another reason). */
    data class Unavailable(val code: String) : EnergyGate
}

/** What the learner sees about their energy. */
data class EnergyState(
    val energy: Int,
    val max: Int = Energy.MAX,
    val vip: Boolean,
    val vipUntil: Instant?,
)

/**
 * Energy rules behind one interface, so the rest of the app does not care where they run:
 * [LocalEconomy] on the device now, [ServerEconomy] once the backend is connected.
 */
interface Economy {
    /** Null until the first load. */
    val state: Flow<EnergyState?>

    /** Loads the current energy (and the daily refill) from wherever it is kept. */
    suspend fun refresh()

    suspend fun startLesson(lessonKey: String): EnergyGate

    suspend fun spendAiMessage(): EnergyGate
}

/**
 * Energy kept on this device. Used while there is no server. A reinstall or a cleared app
 * starts again at 45, so this is a convenience, not a guarantee.
 */
class LocalEconomy(
    private val storage: EnergyStorage,
    private val clock: () -> Instant = Instant::now,
) : Economy {

    private val mutex = Mutex()
    private val _state = MutableStateFlow<EnergyState?>(null)
    override val state: Flow<EnergyState?> = _state.asStateFlow()

    override suspend fun refresh() {
        mutex.withLock { current(clock()) }
    }

    override suspend fun startLesson(lessonKey: String): EnergyGate = pay(Energy.LESSON_COST)

    override suspend fun spendAiMessage(): EnergyGate = pay(Energy.AI_COST)

    /** Gives VIP for [days] days, extending an active period. Used by debug builds to test VIP. */
    suspend fun grantVip(days: Int) {
        mutex.withLock {
            val now = clock()
            val value = current(now)
            val running = value.vipUntil?.takeIf { it.isAfter(now) } ?: now
            val updated = value.copy(vipUntil = running.plusSeconds(days * SECONDS_PER_DAY))
            storage.save(updated)
            publish(updated, now)
        }
    }

    private suspend fun pay(cost: Int): EnergyGate = mutex.withLock {
        val now = clock()
        val value = current(now)
        if (Energy.isVip(value.vipUntil, now)) return@withLock EnergyGate.Allowed
        val left = Energy.pay(value.energy, cost)
            ?: return@withLock EnergyGate.NoEnergy(energy = value.energy, cost = cost)
        val updated = value.copy(energy = left)
        storage.save(updated)
        publish(updated, now)
        EnergyGate.Allowed
    }

    /** Reads the stored energy, applies the daily refill, saves it if it changed, and publishes it. */
    private suspend fun current(now: Instant): LocalEnergy {
        val today = Energy.today(now)
        val stored = storage.load() ?: LocalEnergy(energy = Energy.MAX, day = today, vipUntil = null)
        val refreshed = stored.copy(
            energy = Energy.refilled(stored.energy, stored.day, today),
            day = today,
        )
        if (refreshed != stored) storage.save(refreshed)
        publish(refreshed, now)
        return refreshed
    }

    private fun publish(value: LocalEnergy, now: Instant) {
        _state.value = EnergyState(
            energy = value.energy,
            vip = Energy.isVip(value.vipUntil, now),
            vipUntil = value.vipUntil,
        )
    }

    private companion object {
        const val SECONDS_PER_DAY = 86_400L
    }
}

/** Energy decided by the server (see linguapath-backend). Used once the backend is configured. */
class ServerEconomy(private val repo: LeaderboardRepository) : Economy {

    override val state: Flow<EnergyState?> = repo.account.map { profile ->
        profile?.let {
            EnergyState(
                energy = it.energy,
                max = it.energyMax,
                vip = it.vip,
                vipUntil = it.vipUntil?.let { text ->
                    runCatching { OffsetDateTime.parse(text).toInstant() }.getOrNull()
                },
            )
        }
    }

    override suspend fun refresh() {
        repo.refreshAccount()
    }

    override suspend fun startLesson(lessonKey: String): EnergyGate = repo.startLesson(lessonKey)

    override suspend fun spendAiMessage(): EnergyGate = repo.spendAiMessage()
}
