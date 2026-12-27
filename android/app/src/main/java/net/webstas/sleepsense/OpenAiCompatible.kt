package net.webstas.sleepsense

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL
import org.json.JSONArray
import org.json.JSONObject

/**
 * Any service that speaks OpenAI's chat completions API: OpenAI, Venice, OpenRouter, Mistral, a server of your own.
 * No Android classes here, so it can be tested on a computer.
 */
object OpenAiCompatible {
    class Reply(val code: Int, val text: String, val error: String)

    /** The address to post to, or null if [endpoint] can't be used. Plain HTTP only reaches this phone itself. */
    fun chatUrl(endpoint: String): String? {
        val base = endpoint.trim().trimEnd('/')
        val uri = runCatching { URI(base) }.getOrNull() ?: return null
        if (uri.host.isNullOrBlank() || uri.userInfo != null || uri.query != null || uri.fragment != null) return null
        val allowed = uri.scheme.equals("https", true) || (uri.scheme.equals("http", true) && uri.host == "127.0.0.1")
        if (!allowed) return null
        return if (base.endsWith("/chat/completions")) base else "$base/chat/completions"
    }

    /** Whether a key entered for one endpoint may be sent to the other: only to the very same server. */
    fun sameServer(a: String, b: String): Boolean {
        fun server(endpoint: String) = chatUrl(endpoint)?.let(::URI)?.let { "${it.scheme}://${it.host}:${it.port}".lowercase() }
        return server(a) != null && server(a) == server(b)
    }

    private fun isVenice(url: String) = URI(url).host.lowercase().let { it == "venice.ai" || it.endsWith(".venice.ai") }

    fun body(url: String, model: String, system: String, user: String): JSONObject = JSONObject()
        .put("model", model)
        .put(
            "messages",
            JSONArray()
                .put(JSONObject().put("role", "system").put("content", system))
                .put(JSONObject().put("role", "user").put("content", user)),
        )
        // No length limit or answer format: services and models differ in which they accept
        .apply {
            // Venice adds instructions of its own otherwise
            if (isVenice(url)) put("venice_parameters", JSONObject().put("include_venice_system_prompt", false))
        }

    /** Some models write their thinking into the answer. */
    fun withoutThinking(text: String): String {
        val open = text.replace(Regex("<think>.*?</think>", RegexOption.DOT_MATCHES_ALL), "")
        return open.substringAfterLast("</think>").trim()
    }

    /** The answer's text, or "" if there is none. Some services send it in parts. */
    fun answer(body: String): String {
        val message = JSONObject(body).optJSONArray("choices")?.optJSONObject(0)?.optJSONObject("message") ?: return ""
        val text = when (val content = message.opt("content")) {
            is String -> content
            is JSONArray -> (0 until content.length()).joinToString("") { content.optJSONObject(it)?.optString("text") ?: "" }
            else -> ""
        }
        return withoutThinking(text)
    }

    /** {"error": {"message": ...}}, {"error": "..."} or just the HTTP code */
    fun errorText(code: Int, body: String): String {
        val error = runCatching { JSONObject(body).opt("error") }.getOrNull()
        val text = (error as? JSONObject)?.optString("message") ?: error as? String
        return if (text.isNullOrBlank()) "HTTP $code" else text.take(300)
    }

    /** Asks and waits for the answer. Redirects are not followed, so the key only goes to the address given. */
    @Throws(IOException::class)
    fun ask(url: String, key: String, model: String, system: String, user: String): Reply {
        val connection = URL(url).openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 180_000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Authorization", "Bearer $key")
            connection.outputStream.use { it.write(body(url, model, system, user).toString().toByteArray()) }
            val code = connection.responseCode
            val ok = code in 200..299
            val body = (if (ok) connection.inputStream else connection.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (!ok) return Reply(code, "", errorText(code, body))
            val text = runCatching { answer(body) }.getOrNull() ?: throw IOException("not an answer in OpenAI's format")
            return Reply(code, text, "")
        } finally {
            connection.disconnect()
        }
    }
}
