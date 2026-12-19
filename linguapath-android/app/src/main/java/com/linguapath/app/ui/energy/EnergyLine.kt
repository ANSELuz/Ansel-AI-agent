package com.linguapath.app.ui.energy

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import com.linguapath.app.R
import com.linguapath.app.data.repo.EnergyState
import com.linguapath.app.domain.Energy
import com.linguapath.app.ui.theme.LinguaColors

/** Energy and VIP status: "⚡ 30 / 45", or the VIP end date. */
@Composable
fun EnergyLine(state: EnergyState) {
    if (state.vip) {
        val until = state.vipUntil?.atZone(Energy.ZONE)?.toLocalDate()?.toString().orEmpty()
        Text(
            stringResource(R.string.energy_vip, until),
            color = LinguaColors.GreenDark,
            fontWeight = FontWeight.SemiBold,
        )
    } else {
        Text(
            stringResource(R.string.energy_label, state.energy, state.max),
            fontWeight = FontWeight.SemiBold,
        )
    }
}
