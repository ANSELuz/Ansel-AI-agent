package com.linguapath.app.data.remote

import kotlinx.coroutines.runBlocking
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class AdminAuthApiTest {

    private lateinit var server: MockWebServer
    private lateinit var auth: AdminAuthApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        auth = AdminAuthApi(server.url("/").toString().trimEnd('/'), "anon-key")
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun signInExchangesThePasswordForASession() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"access_token":"a1","refresh_token":"r1","expires_in":3600,"token_type":"bearer"}"""))

        assertEquals(ApiResult.Ok(AdminTokens("a1", "r1")), auth.signIn("admin@example.test", "pw"))

        val request = server.takeRequest()
        assertEquals("/auth/v1/token?grant_type=password", request.path)
        assertEquals("anon-key", request.getHeader("apikey"))
        val body = request.body.readUtf8()
        assertTrue(body.contains("\"email\":\"admin@example.test\""))
        assertTrue(body.contains("\"password\":\"pw\""))
    }

    @Test
    fun aWrongPasswordIsInvalidLogin() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"error":"invalid_grant"}"""))

        assertEquals(ApiResult.Failed("invalid_login"), auth.signIn("admin@example.test", "bad"))
    }

    @Test
    fun refreshExchangesTheRefreshToken() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"access_token":"a2","refresh_token":"r2"}"""))

        assertEquals(ApiResult.Ok(AdminTokens("a2", "r2")), auth.refresh("r1"))
        assertEquals("/auth/v1/token?grant_type=refresh_token", server.takeRequest().path)
    }

    @Test
    fun aReplyWithoutTokensIsBadResponse() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"msg":"hi"}"""))

        assertEquals(ApiResult.Failed("bad_response"), auth.signIn("admin@example.test", "pw"))
    }
}
