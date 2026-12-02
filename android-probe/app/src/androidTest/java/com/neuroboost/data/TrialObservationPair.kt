package com.neuroboost.data

/** An observed outcome; null latency means no timed response was observed. */
internal data class ChannelObservation(val correct: Boolean, val reactionTimeMs: Long?) {
    init { require(reactionTimeMs == null || reactionTimeMs >= 0L) }
}

internal data class PairedObservation(
    val trialIndex: Int,
    val first: ChannelObservation?,
    val second: ChannelObservation?
)

/**
 * A single-thread-owned, single-trial accumulator. Each expected channel accepts
 * at most one observation, in either order; absent channels remain absent.
 * Closing never substitutes another trial's response or an invented default.
 */
internal class TrialObservationPair(
    private val trialIndex: Int,
    val firstExpected: Boolean,
    val secondExpected: Boolean
) {
    init { require(trialIndex > 0) }

    private var first: ChannelObservation? = null
    private var second: ChannelObservation? = null
    private var closed = false

    fun recordFirst(index: Int, observation: ChannelObservation): Boolean {
        if (closed || index != trialIndex || !firstExpected || first != null) return false
        first = observation
        return true
    }

    fun recordSecond(index: Int, observation: ChannelObservation): Boolean {
        if (closed || index != trialIndex || !secondExpected || second != null) return false
        second = observation
        return true
    }

    fun close(index: Int): PairedObservation? {
        if (closed || index != trialIndex) return null
        if ((firstExpected && first == null) || (secondExpected && second == null)) return null
        closed = true
        return PairedObservation(trialIndex, first, second)
    }
}
