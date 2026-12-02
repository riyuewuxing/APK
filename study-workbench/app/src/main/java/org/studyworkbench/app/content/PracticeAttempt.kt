package org.studyworkbench.app.content

data class PracticeKey(val collectionId: String, val releaseNumber: Int, val exerciseId: String, val revision: Int)

data class PracticeAttempt(
    val key: PracticeKey,
    val title: String,
    val initialAnswer: String,
    val submittedAt: Long,
    val hintsSeen: Int,
    val solutionSeen: Boolean
) {
    companion object { const val MAX_ANSWER_CHARS = 12000 }
}

enum class PracticeIssue { INVALID_ANSWER, ALREADY_SUBMITTED, INVALID_REFERENCE, INITIAL_REQUIRED, ASSESSMENT_LOCKED, ARCHIVED }
class PracticeRejected(val issue: PracticeIssue) : IllegalStateException(issue.name)
