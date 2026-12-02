package com.neuroboost.data

/** Pure monotonic countdown arithmetic; scheduler wakeups do not define elapsed time. */
object MonotonicDeadline {
    private const val NANOS_PER_MILLISECOND = 1_000_000L

    fun remainingNanos(
        startNanos: Long,
        observedNanos: Long,
        excludedPauseNanos: Long,
        durationMs: Long
    ): Long {
        require(excludedPauseNanos >= 0L)
        require(durationMs in 0L..(Long.MAX_VALUE / NANOS_PER_MILLISECOND))
        val elapsed = (observedNanos - startNanos).coerceAtLeast(0L)
        val activeElapsed = (elapsed - excludedPauseNanos).coerceAtLeast(0L)
        return (durationMs * NANOS_PER_MILLISECOND - activeElapsed).coerceAtLeast(0L)
    }

    /** Round upward for display/wakeup only; use remainingNanos for deadline decisions. */
    fun ceilMillis(remainingNanos: Long): Long {
        require(remainingNanos >= 0L)
        return remainingNanos / NANOS_PER_MILLISECOND +
            if (remainingNanos % NANOS_PER_MILLISECOND == 0L) 0L else 1L
    }
}
