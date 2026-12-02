package com.neuroboost.data

import android.os.SystemClock

/** Clock access for measurements that must not change when the device wall clock changes. */
interface ExperimentClockSource {
    fun monotonicNowMs(): Long
    fun monotonicNowNanos(): Long
    fun wallNowMs(): Long
}

object ExperimentClock : ExperimentClockSource {
    @Volatile
    private var testSource: ExperimentClockSource? = null

    override fun monotonicNowMs(): Long = testSource?.monotonicNowMs() ?: try {
        SystemClock.elapsedRealtime()
    } catch (_: RuntimeException) {
        System.nanoTime() / 1_000_000L
    }

    override fun monotonicNowNanos(): Long = testSource?.monotonicNowNanos() ?: try {
        SystemClock.elapsedRealtimeNanos()
    } catch (_: RuntimeException) {
        System.nanoTime()
    }

    override fun wallNowMs(): Long = testSource?.wallNowMs() ?: System.currentTimeMillis()

    internal fun setClockForTests(source: ExperimentClockSource?) {
        testSource = source
    }
}

/** A session-relative clock whose elapsed time stops exactly while its session is paused. */
class PausableExperimentClock(
    private val source: ExperimentClockSource = ExperimentClock
) {
    private var pausedAtMs: Long? = null
    private var accumulatedPausedMs = 0L

    @Synchronized
    fun monotonicNowMs(): Long {
        val now = source.monotonicNowMs()
        val currentPauseMs = pausedAtMs?.let { (now - it).coerceAtLeast(0L) } ?: 0L
        return (now - accumulatedPausedMs - currentPauseMs).coerceAtLeast(0L)
    }

    @Synchronized
    fun pause() {
        if (pausedAtMs == null) pausedAtMs = source.monotonicNowMs()
    }

    @Synchronized
    fun resume() {
        val pauseStart = pausedAtMs ?: return
        accumulatedPausedMs += (source.monotonicNowMs() - pauseStart).coerceAtLeast(0L)
        pausedAtMs = null
    }

    @Synchronized
    fun reset() {
        pausedAtMs = null
        accumulatedPausedMs = 0L
    }
}
