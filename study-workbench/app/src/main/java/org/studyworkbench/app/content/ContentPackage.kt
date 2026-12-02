package org.studyworkbench.app.content

import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import com.google.gson.JsonPrimitive
import com.google.gson.Strictness
import com.google.gson.stream.JsonReader
import com.google.gson.stream.JsonToken
import java.io.InputStream
import java.io.StringReader
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction
import java.security.MessageDigest

data class Document(
    val id: String, val revision: Int, val title: String, val section: String,
    val statusLabel: String, val body: String, val source: String,
    val relatedDocuments: List<String>
)
data class Alternative(val title: String, val conditions: String, val explanation: String)
data class Solution(
    val result: String, val explanation: String, val criteria: List<String>,
    val alternatives: List<Alternative>, val pitfalls: List<String>
)
data class Exercise(
    val id: String, val revision: Int, val familyId: String, val title: String,
    val domain: String, val difficulty: Int, val partition: String,
    val tags: List<String>, val prompt: String, val hints: List<String>,
    val relatedDocuments: List<String>, val source: String, val solution: Solution
)
data class ContentPackage(
    val collectionId: String, val releaseNumber: Int, val curriculumVersion: String,
    val title: String, val documents: List<Document>, val exercises: List<Exercise>,
    val payloadSha256: String
)

enum class ImportIssue { SIZE, ENCODING, FORMAT, VERSION, INTEGRITY, STRUCTURE }
class ContentRejected(val issue: ImportIssue) : IllegalArgumentException(issue.name)

object PackageCodec {
    const val MAX_FILE_BYTES = 8 * 1024 * 1024
    const val MAX_PAYLOAD_BYTES = 4 * 1024 * 1024
    private const val MAX_DEPTH = 18
    private const val MAX_NODES = 200_000
    private val identifier = Regex("[a-z0-9][a-z0-9._-]{0,95}")
    private val hex = Regex("[0-9a-f]{64}")
    private val whole = Regex("0|[1-9][0-9]{0,8}")

    fun readBounded(input: InputStream): ByteArray {
        val output = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(8192)
        while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            if (n == 0) {
                val one = input.read()
                if (one < 0) break
                if (output.size() == MAX_FILE_BYTES) reject(ImportIssue.SIZE)
                output.write(one)
            } else {
                if (n > MAX_FILE_BYTES - output.size()) reject(ImportIssue.SIZE)
                output.write(buffer, 0, n)
            }
        }
        return output.toByteArray()
    }

    fun decode(bytes: ByteArray): ContentPackage {
        if (bytes.isEmpty() || bytes.size > MAX_FILE_BYTES) reject(ImportIssue.SIZE)
        val input = try {
            Charsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(bytes)).toString()
        } catch (_: java.nio.charset.CharacterCodingException) {
            reject(ImportIssue.ENCODING)
        }
        val envelope = parse(input).obj("schemaVersion", "payloadSha256", "payload")
        if (envelope.integer("schemaVersion", 1, 999) != 1) reject(ImportIssue.VERSION)
        val sha = envelope.string("payloadSha256", 64)
        if (!hex.matches(sha)) reject(ImportIssue.INTEGRITY)
        val payload = envelope.string("payload", MAX_FILE_BYTES)
        val bodyBytes = payload.toByteArray(Charsets.UTF_8)
        if (bodyBytes.size > MAX_PAYLOAD_BYTES) reject(ImportIssue.SIZE)
        if (digest(bodyBytes) != sha) reject(ImportIssue.INTEGRITY)

        val root = parse(payload).obj("collectionId", "releaseNumber", "curriculumVersion", "title", "documents", "exercises")
        val documents = root.array("documents", 1000).map { value ->
            val d = value.obj("id", "revision", "title", "section", "statusLabel", "body", "source", "relatedDocuments")
            Document(d.id("id"), d.integer("revision"), d.string("title", 240), d.string("section", 160),
                d.string("statusLabel", 80), d.string("body", 200_000), d.string("source", 4_000),
                d.ids("relatedDocuments", 64))
        }
        if (documents.map { it.id }.toSet().size != documents.size) reject(ImportIssue.STRUCTURE)
        val documentIds = documents.map { it.id }.toSet()
        if (documents.any { d -> d.relatedDocuments.any { it !in documentIds || it == d.id } }) reject(ImportIssue.STRUCTURE)

        val exercises = root.array("exercises", 3000).map { value ->
            val e = value.obj("id", "revision", "familyId", "title", "domain", "difficulty", "partition",
                "tags", "prompt", "hints", "relatedDocuments", "source", "solution")
            val s = e.get("solution").obj("result", "explanation", "criteria", "alternatives", "pitfalls")
            val alternatives = s.array("alternatives", 12).map {
                val a = it.obj("title", "conditions", "explanation")
                Alternative(a.string("title", 240), a.string("conditions", 8_000), a.string("explanation", 50_000))
            }
            val partition = e.string("partition", 24)
            if (partition != "practice" && partition != "assessment") reject(ImportIssue.STRUCTURE)
            val refs = e.ids("relatedDocuments", 64)
            if (refs.any { it !in documentIds }) reject(ImportIssue.STRUCTURE)
            val tags = e.strings("tags", 32, 80)
            if (tags.toSet().size != tags.size) reject(ImportIssue.STRUCTURE)
            Exercise(e.id("id"), e.integer("revision"), e.id("familyId"), e.string("title", 240),
                e.string("domain", 160), e.integer("difficulty", 1, 5), partition, tags,
                e.string("prompt", 50_000), e.strings("hints", 12, 8_000), refs, e.string("source", 4_000),
                Solution(s.string("result", 25_000), s.string("explanation", 100_000),
                    s.strings("criteria", 32, 8_000).also { if (it.isEmpty()) reject(ImportIssue.STRUCTURE) },
                    alternatives, s.strings("pitfalls", 32, 8_000)))
        }
        if (exercises.map { it.id }.toSet().size != exercises.size) reject(ImportIssue.STRUCTURE)
        if (exercises.groupBy { it.familyId }.values.any { family -> family.map { it.partition }.toSet().size > 1 })
            reject(ImportIssue.STRUCTURE)
        if (documents.isEmpty() && exercises.isEmpty()) reject(ImportIssue.STRUCTURE)
        return ContentPackage(root.id("collectionId"), root.integer("releaseNumber"),
            root.string("curriculumVersion", 160), root.string("title", 240), documents, exercises, sha)
    }

    fun digest(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes)
        .joinToString("") { "%02x".format(it.toInt() and 0xff) }

    // Strict recursive streaming reader: duplicates, trailing input and excessively deep input are rejected.
    private fun parse(text: String): JsonElement {
        try {
            JsonReader(StringReader(text)).use { reader ->
                reader.strictness = Strictness.STRICT
                var nodes = 0
                fun read(depth: Int): JsonElement {
                    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) reject(ImportIssue.SIZE)
                    return when (reader.peek()) {
                        JsonToken.BEGIN_OBJECT -> JsonObject().also { result ->
                            reader.beginObject()
                            while (reader.hasNext()) {
                                val key = reader.nextName()
                                if (key.length > 128 || !validUnicode(key) || result.has(key)) reject(ImportIssue.FORMAT)
                                result.add(key, read(depth + 1))
                            }
                            reader.endObject()
                        }
                        JsonToken.BEGIN_ARRAY -> JsonArray().also { result ->
                            reader.beginArray()
                            while (reader.hasNext()) result.add(read(depth + 1))
                            reader.endArray()
                        }
                        JsonToken.STRING -> JsonPrimitive(reader.nextString().also {
                            if (!validUnicode(it)) reject(ImportIssue.ENCODING)
                        })
                        JsonToken.NUMBER -> {
                            val raw = reader.nextString()
                            if (!whole.matches(raw)) reject(ImportIssue.FORMAT)
                            JsonPrimitive(raw.toInt())
                        }
                        JsonToken.BOOLEAN -> JsonPrimitive(reader.nextBoolean())
                        JsonToken.NULL -> { reader.nextNull(); JsonNull.INSTANCE }
                        else -> reject(ImportIssue.FORMAT)
                    }
                }
                val result = read(0)
                if (reader.peek() != JsonToken.END_DOCUMENT) reject(ImportIssue.FORMAT)
                return result
            }
        } catch (e: ContentRejected) {
            throw e
        } catch (_: java.io.IOException) {
            reject(ImportIssue.FORMAT)
        } catch (_: IllegalStateException) {
            reject(ImportIssue.FORMAT)
        } catch (_: NumberFormatException) {
            reject(ImportIssue.FORMAT)
        }
    }
    private fun validUnicode(s: String): Boolean {
        var i = 0
        while (i < s.length) {
            val c = s[i++]
            if (Character.isHighSurrogate(c)) {
                if (i == s.length || !Character.isLowSurrogate(s[i++])) return false
            } else if (Character.isLowSurrogate(c)) return false
        }
        return true
    }
    private fun JsonElement?.obj(vararg keys: String): JsonObject {
        if (this == null || !isJsonObject) reject(ImportIssue.STRUCTURE)
        val value = asJsonObject
        if (value.keySet() != keys.toSet()) reject(ImportIssue.STRUCTURE)
        return value
    }
    private fun JsonObject.string(key: String, max: Int): String = get(key).asText(max)
    private fun JsonElement?.asText(max: Int): String {
        if (this == null || !isJsonPrimitive || !asJsonPrimitive.isString) reject(ImportIssue.STRUCTURE)
        val s = asString
        if (s.isBlank() || s.length > max || s.indexOf('\u0000') >= 0) reject(ImportIssue.STRUCTURE)
        return s
    }
    private fun JsonObject.integer(key: String, low: Int = 1, high: Int = 999_999_999): Int {
        val v = get(key)
        if (v == null || !v.isJsonPrimitive || !v.asJsonPrimitive.isNumber) reject(ImportIssue.STRUCTURE)
        val n = v.asInt
        if (n !in low..high) reject(ImportIssue.STRUCTURE)
        return n
    }
    private fun JsonObject.id(key: String): String = string(key, 96).also {
        if (!identifier.matches(it)) reject(ImportIssue.STRUCTURE)
    }
    private fun JsonObject.array(key: String, max: Int): List<JsonElement> {
        val v = get(key)
        if (v == null || !v.isJsonArray || v.asJsonArray.size() > max) reject(ImportIssue.STRUCTURE)
        return v.asJsonArray.toList()
    }
    private fun JsonObject.strings(key: String, max: Int, length: Int): List<String> =
        array(key, max).map { it.asText(length) }
    private fun JsonObject.ids(key: String, max: Int): List<String> =
        strings(key, max, 96).also { values ->
            if (values.any { !identifier.matches(it) } || values.toSet().size != values.size) reject(ImportIssue.STRUCTURE)
        }
    private fun reject(issue: ImportIssue): Nothing = throw ContentRejected(issue)
}
