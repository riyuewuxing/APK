package fixture.androidprobe

import com.neuroboost.data.ExperimentClock
import com.neuroboost.data.ExperimentClockSource
import com.neuroboost.data.PausableExperimentClock
import com.neuroboost.runtime.android.AndroidExperimentClock
import org.junit.Assert.assertEquals
import org.junit.Test

class ClockAdapterTest {
    @Test fun exactAdapterUsesSharedClock() {
        var time = 100L
        val source = object : ExperimentClockSource {
            override fun monotonicNowMs() = time
            override fun monotonicNowNanos() = time * 1_000_000L
            override fun wallNowMs() = 5000L
        }
        ExperimentClock.setClockForTests(source)
        try {
            val clock = PausableExperimentClock()
            assertEquals(100_000_000L, AndroidExperimentClock.monotonicNanos())
            clock.pause()
            time += 1000
            assertEquals(100L, clock.monotonicNowMs())
            assertEquals(1100_000_000L, AndroidExperimentClock.monotonicNanos())
            assertEquals(5000L, AndroidExperimentClock.wallTimeMillis())
        } finally { ExperimentClock.setClockForTests(null) }
    }
}
