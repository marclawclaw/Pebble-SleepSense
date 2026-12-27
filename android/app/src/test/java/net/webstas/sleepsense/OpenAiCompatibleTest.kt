package net.webstas.sleepsense

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OpenAiCompatibleTest {
    @Test fun addresses() {
        val venice = "https://api.venice.ai/api/v1/chat/completions"
        assertEquals(venice, OpenAiCompatible.chatUrl("https://api.venice.ai/api/v1"))
        assertEquals(venice, OpenAiCompatible.chatUrl(" https://api.venice.ai/api/v1/ "))
        assertEquals(venice, OpenAiCompatible.chatUrl(venice))
        assertEquals("http://127.0.0.1:8080/v1/chat/completions", OpenAiCompatible.chatUrl("http://127.0.0.1:8080/v1"))
        for (bad in listOf("", "api.venice.ai/api/v1", "http://api.venice.ai/api/v1", "http://127.0.0.1.example.com/v1",
            "https://user:pass@example.com/v1", "https://example.com/v1?key=1", "ftp://example.com")) {
            assertNull(bad, OpenAiCompatible.chatUrl(bad))
        }
    }

    @Test fun keyStaysWithItsServer() {
        assertTrue(OpenAiCompatible.sameServer("https://api.venice.ai/api/v1", "https://API.venice.ai/api/v2/"))
        assertFalse(OpenAiCompatible.sameServer("https://api.venice.ai/api/v1", "https://api.openai.com/v1"))
        assertFalse(OpenAiCompatible.sameServer("http://127.0.0.1:8080/v1", "http://127.0.0.1:9090/v1"))
        assertFalse(OpenAiCompatible.sameServer("", ""))
    }

    @Test fun veniceParametersOnlyForVenice() {
        fun has(endpoint: String) = OpenAiCompatible.body(OpenAiCompatible.chatUrl(endpoint)!!, "m", "s", "u").has("venice_parameters")
        assertTrue(has("https://api.venice.ai/api/v1"))
        assertFalse(has("https://api.openai.com/v1"))
        assertFalse(has("https://notvenice.ai/v1"))
    }

    @Test fun thinkingIsLeftOut() {
        assertEquals("{\"a\":1}", OpenAiCompatible.withoutThinking("<think>maybe {\"a\":2}\n</think>\n{\"a\":1}"))
        assertEquals("yes", OpenAiCompatible.withoutThinking("no opening tag</think>yes"))
        assertEquals("plain", OpenAiCompatible.withoutThinking("plain"))
    }

    @Test fun errors() {
        assertEquals("no such model", OpenAiCompatible.errorText(404, """{"error":{"message":"no such model"}}"""))
        assertEquals("Invalid request", OpenAiCompatible.errorText(400, """{"error":"Invalid request"}"""))
        assertEquals("HTTP 502", OpenAiCompatible.errorText(502, "<html>"))
    }

    @Test fun roundTrip() {
        var auth: String? = null
        var sent = JSONObject()
        var status = 200
        var reply = """{"choices":[{"message":{"role":"assistant","content":"Slept well."}}]}"""
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/v1/chat/completions") { x ->
            auth = x.requestHeaders.getFirst("Authorization")
            sent = JSONObject(x.requestBody.reader().readText())
            if (status == 302) x.responseHeaders.add("Location", "http://127.0.0.1:1/elsewhere")
            x.sendResponseHeaders(status, reply.toByteArray().size.toLong())
            x.responseBody.use { it.write(reply.toByteArray()) }
        }
        server.start()
        try {
            val url = OpenAiCompatible.chatUrl("http://127.0.0.1:${server.address.port}/v1")!!
            assertEquals("Slept well.", OpenAiCompatible.ask(url, "k1", "some-model", "sys", "usr").text)
            assertEquals("Bearer k1", auth)
            assertEquals("some-model", sent.getString("model"))
            assertEquals("sys", sent.getJSONArray("messages").getJSONObject(0).getString("content"))
            assertEquals("usr", sent.getJSONArray("messages").getJSONObject(1).getString("content"))

            status = 401; reply = """{"error":"Authentication failed"}"""
            OpenAiCompatible.ask(url, "k1", "m", "s", "u").let { assertEquals(401, it.code); assertEquals("Authentication failed", it.error) }
            status = 302
            assertEquals(302, OpenAiCompatible.ask(url, "k1", "m", "s", "u").code)
        } finally {
            server.stop(0)
        }
    }
}
