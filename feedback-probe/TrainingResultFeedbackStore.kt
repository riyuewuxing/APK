package com.neuroboost.data

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

data class TrainingSessionFeedback(
    val sessionScore: Double,
    val evaluationResult: EvaluationResult,
    val sessionId: Long? = null
) {
    fun recommendationFor(resultSessionId: Long?): String? =
        evaluationResult.recommendation.takeIf {
            resultSessionId != null && resultSessionId > 0L && sessionId == resultSessionId
        }
}

/** Latest interpreted session per game, shared with the common training result panel. */
object TrainingResultFeedbackStore {
    private val _latestByGame = MutableStateFlow<Map<GameType, TrainingSessionFeedback>>(emptyMap())
    val latestByGame: StateFlow<Map<GameType, TrainingSessionFeedback>> = _latestByGame.asStateFlow()

    fun replaceLatest(feedbackByGame: Map<GameType, TrainingSessionFeedback>) {
        _latestByGame.value = feedbackByGame
    }
}
