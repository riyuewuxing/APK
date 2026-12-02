package com.neuroboost.runtime.android

import com.neuroboost.data.ExperimentClock as SharedExperimentClock
import androidx.compose.runtime.withFrameNanos
import com.neuroboost.runtime.core.ExperimentClock
import com.neuroboost.runtime.core.FrameClock

/** Android time source: wall clock is metadata only; elapsed realtime is measurement time. */
object AndroidExperimentClock : ExperimentClock {
    override fun wallTimeMillis(): Long = SharedExperimentClock.wallNowMs()

    override fun monotonicNanos(): Long = SharedExperimentClock.monotonicNowNanos()
}

object ComposeExperimentFrameClock : FrameClock {
    override suspend fun awaitFrameNanos(): Long = withFrameNanos { frameTimeNanos -> frameTimeNanos }
}
