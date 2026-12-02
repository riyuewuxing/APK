package com.neuroboost.runtime.core

interface ExperimentClock {
    fun wallTimeMillis(): Long
    fun monotonicNanos(): Long
}

interface FrameClock {
    suspend fun awaitFrameNanos(): Long
}
