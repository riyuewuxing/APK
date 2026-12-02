package com.neuroboost.data

fun main() {
    fun checkCase(name: String, block: () -> Unit) {
        block()
        println("FEEDBACK_CASE $name PASS")
    }
    val first = TrainingSessionFeedback(82.0, EvaluationResult("first"), 41L)
    val second = TrainingSessionFeedback(82.0, EvaluationResult("second"), 42L)
    checkCase("exact_identity") { check(first.recommendationFor(41L) == "first") }
    checkCase("equal_score_different_session") {
        check(first.recommendationFor(42L) == null)
        check(second.recommendationFor(41L) == null)
    }
    checkCase("uncommitted_or_invalid") {
        check(first.recommendationFor(null) == null)
        check(first.recommendationFor(0L) == null)
        check(first.copy(sessionId = null).recommendationFor(41L) == null)
        check(first.copy(sessionId = -1L).recommendationFor(-1L) == null)
    }
    checkCase("store_replacement") {
        TrainingResultFeedbackStore.replaceLatest(mapOf(GameType.FIRST to first))
        check(TrainingResultFeedbackStore.latestByGame.value[GameType.FIRST]?.recommendationFor(42L) == null)
        TrainingResultFeedbackStore.replaceLatest(mapOf(GameType.FIRST to second))
        check(TrainingResultFeedbackStore.latestByGame.value[GameType.FIRST]?.recommendationFor(41L) == null)
        check(TrainingResultFeedbackStore.latestByGame.value[GameType.FIRST]?.recommendationFor(42L) == "second")
    }
    checkCase("game_isolation_and_clear") {
        TrainingResultFeedbackStore.replaceLatest(mapOf(GameType.FIRST to first, GameType.SECOND to second))
        check(TrainingResultFeedbackStore.latestByGame.value[GameType.FIRST]?.recommendationFor(42L) == null)
        check(TrainingResultFeedbackStore.latestByGame.value[GameType.SECOND]?.recommendationFor(42L) == "second")
        TrainingResultFeedbackStore.replaceLatest(emptyMap())
        check(TrainingResultFeedbackStore.latestByGame.value.isEmpty())
    }
    println("FEEDBACK_CONTRACT_RESULT 5 cases")
}
