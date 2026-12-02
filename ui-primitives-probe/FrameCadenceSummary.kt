package com.neuroboost.data

/** Describes UI frame callbacks only; never claims an optically calibrated presentation. */
data class FrameCadenceSummary(
    val callbackCount: Int,
    val observedIntervalCount: Int,
    val nominalPeriodMs: Double,
    val meanObservedIntervalMs: Double?,
    val estimatedWindowMs: Double,
    val longestIntervalMs: Double?,
    val irregularIntervalCount: Int
) {
    companion object {
        fun fromCallbacks(frameTimesNanos: List<Long>, nominalPeriodMs: Double): FrameCadenceSummary? {
            if (frameTimesNanos.isEmpty() || !nominalPeriodMs.isFinite() || nominalPeriodMs !in 4.0..40.0) return null
            val intervalsMs = ArrayList<Double>((frameTimesNanos.size - 1).coerceAtLeast(0))
            for (index in 1 until frameTimesNanos.size) {
                val previous = frameTimesNanos[index - 1]
                val current = frameTimesNanos[index]
                if (current <= previous) return null
                intervalsMs.add((current.toDouble() - previous.toDouble()) / 1_000_000.0)
            }
            if (intervalsMs.any { !it.isFinite() || it <= 0.0 }) return null
            val observedSpanMs = intervalsMs.sum()
            return FrameCadenceSummary(
                callbackCount = frameTimesNanos.size,
                observedIntervalCount = intervalsMs.size,
                nominalPeriodMs = nominalPeriodMs,
                meanObservedIntervalMs = intervalsMs.takeIf { it.isNotEmpty() }?.average(),
                // One final nominal period is an explicitly labeled estimate; there is no optical exposure measurement.
                estimatedWindowMs = observedSpanMs + nominalPeriodMs,
                longestIntervalMs = intervalsMs.maxOrNull(),
                irregularIntervalCount = intervalsMs.count { it < nominalPeriodMs * 0.5 || it > nominalPeriodMs * 1.5 }
            )
        }
    }
}
