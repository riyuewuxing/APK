package org.studyworkbench.app.content

import com.google.gson.JsonObject
import org.junit.Assert.*
import org.junit.Test

class PackageCodecTest {
    private val doc = """
        {"id":"doc-a","revision":1,"title":"Sample notes","section":"Example","statusLabel":"Current",
        "body":"Fictional reading material.","source":"Synthetic fixture","relatedDocuments":[]}
    """.trimIndent()
    private fun exercise(id: String = "q-a", partition: String = "practice", ref: String = "doc-a", family: String = "f-a") = """
        {"id":"$id","revision":1,"familyId":"$family","title":"Sample exercise","domain":"Example","difficulty":2,
        "partition":"$partition","tags":["sample"],"prompt":"A fictional box contains 2 blue tokens and 3 red tokens.",
        "hints":["Count both colors."],"relatedDocuments":["$ref"],"source":"Synthetic fixture",
        "solution":{"result":"5 tokens","explanation":"2 + 3 = 5","criteria":["Count all tokens."],"alternatives":[],"pitfalls":["Do not count only one color."]}}
    """.trimIndent()
    private fun payload(docs: String = doc, exercises: String = exercise()) = """
        {"collectionId":"sample","releaseNumber":1,"curriculumVersion":"sample-v1","title":"Sample collection",
        "documents":[$docs],"exercises":[$exercises]}
    """.trimIndent()
    private fun envelope(body: String = payload(), hash: String = PackageCodec.digest(body.toByteArray()), version: Int = 1): ByteArray =
        JsonObject().apply {
            addProperty("schemaVersion", version)
            addProperty("payloadSha256", hash)
            addProperty("payload", body)
        }.toString().toByteArray()
    private fun rejects(issue: ImportIssue, action: () -> Unit) {
        val err = assertThrows(ContentRejected::class.java) { action() }
        assertEquals(issue, err.issue)
    }

    @Test fun validPackage() {
        val decoded = PackageCodec.decode(envelope())
        assertEquals("sample", decoded.collectionId)
        assertEquals("5 tokens", decoded.exercises.single().solution.result)
        assertEquals("doc-a", decoded.documents.single().id)
    }
    @Test fun unicodeAndMultiline() {
        val body = payload().replace("Fictional reading material.", "示例内容\\n第二行")
        assertEquals("示例内容\n第二行", PackageCodec.decode(envelope(body)).documents.single().body)
    }
    @Test fun integrityMismatch() = rejects(ImportIssue.INTEGRITY) {
        PackageCodec.decode(envelope(hash = "0".repeat(64)))
    }
    @Test fun unknownVersion() = rejects(ImportIssue.VERSION) {
        PackageCodec.decode(envelope(version = 2))
    }
    @Test fun duplicateKey() = rejects(ImportIssue.FORMAT) {
        PackageCodec.decode(envelope(payload().replace("\"releaseNumber\":1", "\"releaseNumber\":1,\"releaseNumber\":2")))
    }
    @Test fun duplicateExercise() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload(exercises = exercise() + "," + exercise())))
    }
    @Test fun duplicateDocument() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload(docs = doc + "," + doc)))
    }
    @Test fun brokenReference() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload(exercises = exercise(ref = "missing"))))
    }
    @Test fun splitFamily() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload(exercises = exercise() + "," + exercise("q-b", "assessment"))))
    }
    @Test fun separatedFamilies() {
        val decoded = PackageCodec.decode(envelope(payload(exercises = exercise() + "," + exercise("q-b", "assessment", family = "f-b"))))
        assertEquals(2, decoded.exercises.size)
    }
    @Test fun unknownField() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload().replace("\"releaseNumber\":1", "\"releaseNumber\":1,\"unexpected\":0")))
    }
    @Test fun wrongNumberType() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload().replace("\"releaseNumber\":1", "\"releaseNumber\":\"1\"")))
    }
    @Test fun trailingJson() = rejects(ImportIssue.FORMAT) {
        PackageCodec.decode(envelope() + "{}".toByteArray())
    }
    @Test fun invalidUtf8() = rejects(ImportIssue.ENCODING) {
        PackageCodec.decode(byteArrayOf(0xC3.toByte(), 0x28))
    }
    @Test fun sizeLimit() = rejects(ImportIssue.SIZE) {
        PackageCodec.decode(ByteArray(PackageCodec.MAX_FILE_BYTES + 1))
    }
    @Test fun blankAnswer() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload().replace("\"result\":\"5 tokens\"", "\"result\":\" \"")))
    }
    @Test fun noCriterion() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload().replace("[\"Count all tokens.\"]", "[]")))
    }
    @Test fun noCodeField() = rejects(ImportIssue.STRUCTURE) {
        PackageCodec.decode(envelope(payload().replace("\"title\":\"Sample collection\"", "\"title\":\"Sample collection\",\"script\":\"not executable\"")))
    }
    @Test fun malformedSurrogate() = rejects(ImportIssue.ENCODING) {
        PackageCodec.decode(envelope(payload().replace("Fictional reading material.", "\\uD800")))
    }
    @Test fun decimalRejected() = rejects(ImportIssue.FORMAT) {
        PackageCodec.decode(envelope(payload().replace("\"releaseNumber\":1", "\"releaseNumber\":1.0")))
    }
}
