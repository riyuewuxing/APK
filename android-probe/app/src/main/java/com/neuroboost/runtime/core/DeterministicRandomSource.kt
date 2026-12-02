package com.neuroboost.runtime.core

/**
 * Versioned deterministic PRNG used by task protocols. SplitMix64 is intentionally
 * implemented here rather than delegating to Kotlin Random so a saved seed remains
 * replayable even if the platform/library implementation changes.
 */
class SplitMix64RandomSource(seed: Long) : RandomSource {
    private var state: Long = seed

    override val version: String = VERSION

    override fun nextLong(): Long {
        state += GOLDEN_GAMMA
        var z = state
        z = (z xor (z ushr 30)) * MIX64_1
        z = (z xor (z ushr 27)) * MIX64_2
        return z xor (z ushr 31)
    }

    override fun nextInt(boundExclusive: Int): Int {
        require(boundExclusive > 0) { "boundExclusive must be positive" }
        val bound = boundExclusive.toLong()
        val mask = bound - 1L
        var candidate = nextLong().ushr(1)
        if (bound and mask == 0L) {
            return (candidate and mask).toInt()
        }

        var result = candidate % bound
        while (candidate - result + mask < 0L) {
            candidate = nextLong().ushr(1)
            result = candidate % bound
        }
        return result.toInt()
    }

    override fun nextDouble(): Double = nextLong().ushr(11).toDouble() / TWO_POW_53

    companion object {
        const val VERSION: String = "splitmix64-v1"
        private const val GOLDEN_GAMMA: Long = -7046029254386353131L
        private const val MIX64_1: Long = -4658895280553007687L
        private const val MIX64_2: Long = -7723592293110705685L
        private const val TWO_POW_53: Double = 9007199254740992.0
    }
}

interface RandomSource {
    val version: String

    fun nextLong(): Long

    fun nextInt(boundExclusive: Int): Int

    fun nextDouble(): Double

    fun <T> choose(values: List<T>): T {
        require(values.isNotEmpty()) { "Cannot choose from an empty list" }
        return values[nextInt(values.size)]
    }

    fun <T> shuffled(values: List<T>): List<T> {
        if (values.size < 2) return values.toList()
        val result = values.toMutableList()
        for (index in result.lastIndex downTo 1) {
            val other = nextInt(index + 1)
            val value = result[index]
            result[index] = result[other]
            result[other] = value
        }
        return result
    }
}
