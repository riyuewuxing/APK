package com.neuroboost.data

/** Active-time input window for one rendered trial. Exact deadline is closed. */
internal class ActiveTrialWindow(
    private val trialIndex: Int,
    private val startedAtMs: Long,
    private val durationMs: Long
) {
    init {
        require(trialIndex > 0)
        require(startedAtMs >= 0L && durationMs > 0L && startedAtMs <= Long.MAX_VALUE - durationMs)
    }

    private val deadlineMs = startedAtMs + durationMs

    fun accepts(index: Int, activeNowMs: Long, paused: Boolean): Boolean =
        !paused && index == trialIndex && activeNowMs >= startedAtMs && activeNowMs < deadlineMs

    fun remainingMs(activeNowMs: Long): Long =
        (deadlineMs - activeNowMs.coerceAtLeast(startedAtMs)).coerceAtLeast(0L)
}
