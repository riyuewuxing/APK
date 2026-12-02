package com.neuroboost.ui.components

import com.neuroboost.data.PausableExperimentClock

/**
 * Opt-in contract for engines that can freeze every source of session time.
 *
 * Screens must not expose a pause control unless their engine implements this
 * contract and preserves stimulus, timeout and reaction-time semantics.
 */
interface PausableTrainingSession {
    val isPaused: Boolean

    fun pauseSession()

    fun resumeSession()

    fun togglePause() {
        if (isPaused) resumeSession() else pauseSession()
    }
}

/** Waits for active session time, keeping timers and stimulus loops frozen while paused. */
suspend fun PausableTrainingSession.pauseAwareDelay(
    clock: PausableExperimentClock,
    durationMs: Long,
    shouldContinue: () -> Boolean
) {
    val deadlineMs = clock.monotonicNowMs() + durationMs.coerceAtLeast(0L)
    while (shouldContinue()) {
        // A pause at the exact deadline must not advance the stimulus until resume.
        if (isPaused) {
            kotlinx.coroutines.delay(50L)
            continue
        }
        val remainingMs = deadlineMs - clock.monotonicNowMs()
        if (remainingMs <= 0L) return
        kotlinx.coroutines.delay(remainingMs.coerceAtMost(50L).coerceAtLeast(1L))
    }
}
