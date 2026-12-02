package org.studyworkbench.app.content

import com.google.gson.JsonObject

internal fun practiceFixture(release: Int = 1, revision: Int = 1): ByteArray {
    val exercise = """{"id":"q-a","revision":$revision,"familyId":"f-a","title":"Sample practice","domain":"Sample","difficulty":2,"partition":"practice","tags":[],"prompt":"Count two sample tokens.","hints":["First sample hint","Second sample hint"],"relatedDocuments":[],"source":"Synthetic fixture","solution":{"result":"Sample result $revision","explanation":"First sample step.\nSecond sample step.","criteria":["Count both tokens."],"alternatives":[],"pitfalls":[]}}"""
    val assessment = exercise.replace("\"q-a\"","\"q-b\"").replace("\"f-a\"","\"f-b\"")
        .replace("\"practice\"","\"assessment\"").replace("Sample practice","Hidden sample")
    val payload = """{"collectionId":"sample","releaseNumber":$release,"curriculumVersion":"v$release","title":"Sample library","documents":[],"exercises":[$exercise,$assessment]}"""
    return JsonObject().apply {
        addProperty("schemaVersion",1)
        addProperty("payloadSha256",PackageCodec.digest(payload.toByteArray()))
        addProperty("payload",payload)
    }.toString().toByteArray()
}
