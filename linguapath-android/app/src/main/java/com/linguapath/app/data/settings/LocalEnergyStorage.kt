package com.linguapath.app.data.settings

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first
import java.time.Instant
import java.time.LocalDate

/** Energy kept on this device while there is no server: the amount, the day it was refilled, VIP end. */
data class LocalEnergy(val energy: Int, val day: LocalDate, val vipUntil: Instant?)

interface EnergyStorage {
    /** Null when nothing was saved yet (a new install). */
    suspend fun load(): LocalEnergy?
    suspend fun save(value: LocalEnergy)
}

private val Context.energyStore: DataStore<Preferences> by preferencesDataStore(name = "energy")

class DataStoreEnergyStorage(private val context: Context) : EnergyStorage {

    private object Keys {
        val energy = intPreferencesKey("energy")
        val day = stringPreferencesKey("energy_day")
        val vipUntil = longPreferencesKey("vip_until_millis")
    }

    override suspend fun load(): LocalEnergy? {
        val prefs = context.energyStore.data.first()
        val energy = prefs[Keys.energy] ?: return null
        val day = prefs[Keys.day]?.let { runCatching { LocalDate.parse(it) }.getOrNull() } ?: return null
        val vipUntil = prefs[Keys.vipUntil]?.let { Instant.ofEpochMilli(it) }
        return LocalEnergy(energy, day, vipUntil)
    }

    override suspend fun save(value: LocalEnergy) {
        context.energyStore.edit { prefs ->
            prefs[Keys.energy] = value.energy
            prefs[Keys.day] = value.day.toString()
            val vip = value.vipUntil
            if (vip != null) prefs[Keys.vipUntil] = vip.toEpochMilli() else prefs.remove(Keys.vipUntil)
        }
    }
}
