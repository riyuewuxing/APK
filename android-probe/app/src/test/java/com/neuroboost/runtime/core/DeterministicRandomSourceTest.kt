package com.neuroboost.runtime.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DeterministicRandomSourceTest {

    @Test
    fun sameSeedProducesSameSequence() {
        val first = SplitMix64RandomSource(42L)
        val second = SplitMix64RandomSource(42L)

        val a = List(64) { first.nextLong() }
        val b = List(64) { second.nextLong() }

        assertEquals(a, b)
    }

    @Test
    fun differentSeedsDiverge() {
        val first = SplitMix64RandomSource(42L)
        val second = SplitMix64RandomSource(43L)

        assertNotEquals(List(16) { first.nextLong() }, List(16) { second.nextLong() })
    }

    @Test
    fun boundedIntAndDoubleRespectContracts() {
        val random = SplitMix64RandomSource(7L)
        repeat(10_000) {
            val value = random.nextInt(9)
            assertTrue(value in 0..8)
            val fraction = random.nextDouble()
            assertTrue(fraction >= 0.0)
            assertTrue(fraction < 1.0)
        }
    }

    @Test
    fun shuffleIsReplayable() {
        val source = (0 until 20).toList()
        val first = SplitMix64RandomSource(123L).shuffled(source)
        val second = SplitMix64RandomSource(123L).shuffled(source)

        assertEquals(first, second)
        assertEquals(source.sorted(), first.sorted())
    }
}
