package com.linguapath.app.data.remote

import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.put
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class LeaderboardApiTest {

    private val token = "t".repeat(40)
    private lateinit var server: MockWebServer
    private lateinit var api: LeaderboardApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        api = LeaderboardApi(server.url("/").toString().trimEnd('/'), "anon-key")
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun upsertSendsProjectKeyAndParsesTheProfile() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":true,"nickname":"Ali","xp":25,"lessons_done":1,"rank":3}"""))

        val result = api.upsertPlayer(token, "Ali")

        assertEquals(ApiResult.Ok(PlayerProfile("Ali", 25, 1, 3)), result)
        val request = server.takeRequest()
        assertEquals("/rest/v1/rpc/upsert_player", request.path)
        assertEquals("anon-key", request.getHeader("apikey"))
        assertEquals("Bearer anon-key", request.getHeader("Authorization"))
        assertTrue(request.body.readUtf8().contains("\"p_nickname\":\"Ali\""))
    }

    @Test
    fun serverErrorCodeIsPassedOn() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":false,"error":"nickname_taken"}"""))
        assertEquals(ApiResult.Failed("nickname_taken"), api.upsertPlayer(token, "Ali"))
    }

    @Test
    fun resultsAreSentAndSummaryParsed() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"ok":true,"accepted":1,"rejected":0,"xp":18,"lessons_done":1,"rank":2}"""))
        val payload = buildJsonArray {
            addJsonObject {
                put("k", "en/en-a1-u1-l1")
                put("a", 80)
            }
        }

        assertEquals(ApiResult.Ok(SyncSummary(18, 1, 2)), api.submitResults(token, payload))
        assertTrue(server.takeRequest().body.readUtf8().contains("\"p_results\":[{\"k\":\"en/en-a1-u1-l1\",\"a\":80}]"))
    }

    @Test
    fun leaderboardParsesRowsAndWorldTotals() = runBlocking {
        server.enqueue(
            MockResponse().setBody(
                """{"ok":true,"players":[
                    {"rank":1,"nickname":"Ali","xp":120,"lessons_done":4},
                    {"rank":2,"nickname":"Dilshod","xp":90,"lessons_done":3}],
                   "stats":{"players":42,"total_xp":5000,"lessons_completed":300}}""",
            ),
        )

        val board = (api.leaderboard(50) as ApiResult.Ok).value

        assertEquals(
            listOf(LeaderboardRow(1, "Ali", 120, 4), LeaderboardRow(2, "Dilshod", 90, 3)),
            board.rows,
        )
        assertEquals(WorldStats(players = 42, totalXp = 5000, lessonsCompleted = 300), board.stats)
        assertTrue(server.takeRequest().body.readUtf8().contains("\"p_limit\":50"))
    }

    @Test
    fun httpErrorBecomesAnErrorCode() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(500))
        assertEquals(ApiResult.Failed("http_500"), api.myProfile(token))
    }

    @Test
    fun unreadableReplyIsReportedWithoutCrashing() = runBlocking {
        server.enqueue(MockResponse().setBody("<html>maintenance</html>"))
        assertEquals(ApiResult.Failed("bad_response"), api.myProfile(token))
    }

    @Test
    fun unreachableServerIsANetworkError() = runBlocking {
        val offline = LeaderboardApi("http://127.0.0.1:1", "anon-key")
        assertEquals(ApiResult.Failed("network"), offline.deletePlayer(token))
    }
}
