package com.linguapath.app.ui.leaderboard

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import com.linguapath.app.R

/** Learner-facing texts for ranking results. Build once in composition, then use anywhere. */
class RankingMessages internal constructor(
    private val network: String,
    private val taken: String,
    private val invalidNickname: String,
    private val reserved: String,
    private val tooShort: String,
    private val tooLong: String,
    private val badCharacters: String,
    private val storage: String,
    private val notFound: String,
    private val notConfigured: String,
    private val generic: String,
    val saved: String,
    val deleted: String,
    val reported: String,
) {
    fun forCode(code: String): String = when (code) {
        "network" -> network
        "nickname_taken" -> taken
        "invalid_nickname" -> invalidNickname
        "reserved", "reserved_nickname" -> reserved
        "too_short" -> tooShort
        "too_long" -> tooLong
        "bad_characters" -> badCharacters
        "storage" -> storage
        "not_found" -> notFound
        "not_configured" -> notConfigured
        else -> generic
    }
}

@Composable
fun rememberRankingMessages(): RankingMessages = RankingMessages(
    network = stringResource(R.string.rank_err_network),
    taken = stringResource(R.string.rank_err_nickname_taken),
    invalidNickname = stringResource(R.string.rank_err_invalid_nickname),
    reserved = stringResource(R.string.rank_err_reserved),
    tooShort = stringResource(R.string.rank_err_too_short),
    tooLong = stringResource(R.string.rank_err_too_long),
    badCharacters = stringResource(R.string.rank_err_bad_characters),
    storage = stringResource(R.string.rank_err_storage),
    notFound = stringResource(R.string.rank_err_not_found),
    notConfigured = stringResource(R.string.rank_not_configured),
    generic = stringResource(R.string.rank_err_generic),
    saved = stringResource(R.string.rank_saved),
    deleted = stringResource(R.string.rank_deleted),
    reported = stringResource(R.string.rank_reported),
)
