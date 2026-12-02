package fixture.androidprobe

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.neuroboost.data.ActiveTrialWindow
import com.neuroboost.data.ChannelObservation
import com.neuroboost.data.ExperimentClockSource
import com.neuroboost.data.PairedObservation
import com.neuroboost.data.PausableExperimentClock
import com.neuroboost.data.TrialObservationPair
import com.neuroboost.ui.components.PausableTrainingSession
import com.neuroboost.ui.components.pauseAwareDelay
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ActiveTrialTimingContractTest {
    private class ManualClock : ExperimentClockSource {
        var raw = 1000L
        var wall = 10000L
        override fun monotonicNowMs() = raw
        override fun monotonicNowNanos() = raw * 1_000_000L
        override fun wallNowMs() = wall
    }

    private class Session(private val clock: PausableExperimentClock) : PausableTrainingSession {
        override var isPaused = false
            private set
        override fun pauseSession() { clock.pause(); isPaused = true }
        override fun resumeSession() { clock.resume(); isPaused = false }
    }

    @Test fun activeWindowRejectsOldIdentityPauseAndExactDeadline() {
        val source = ManualClock()
        val clock = PausableExperimentClock(source)
        val window = ActiveTrialWindow(7, clock.monotonicNowMs(), 100L)
        val pair = TrialObservationPair(7, true, true)
        source.raw += 20L
        assertFalse(window.accepts(6, clock.monotonicNowMs(), false))
        assertTrue(window.accepts(7, clock.monotonicNowMs(), false))
        val second = ChannelObservation(true, 20L)
        assertTrue(pair.recordSecond(7, second))
        clock.pause()
        source.raw += 10_000L
        source.wall -= 7_000L
        assertEquals(80L, window.remainingMs(clock.monotonicNowMs()))
        assertFalse(window.accepts(7, clock.monotonicNowMs(), true))
        assertNull(pair.close(7))
        clock.resume()
        source.raw += 79L
        assertTrue(window.accepts(7, clock.monotonicNowMs(), false))
        val first = ChannelObservation(false, 99L)
        assertTrue(pair.recordFirst(7, first))
        source.raw += 1L
        assertFalse(window.accepts(7, clock.monotonicNowMs(), false))
        assertEquals(0L, window.remainingMs(clock.monotonicNowMs()))
        assertEquals(PairedObservation(7, first, second), pair.close(7))
        assertFalse(pair.recordSecond(7, first))
    }

    @Test fun pausedWaitDoesNotClosePairUntilActiveDeadline() = runBlocking {
        val source = ManualClock()
        val clock = PausableExperimentClock(source)
        val session = Session(clock)
        val window = ActiveTrialWindow(9, clock.monotonicNowMs(), 100L)
        val pair = TrialObservationPair(9, true, true)
        val first = ChannelObservation(true, 30L)
        val omission = ChannelObservation(false, null)
        val closed = CompletableDeferred<PairedObservation>()
        val job = launch(start = CoroutineStart.UNDISPATCHED) {
            session.pauseAwareDelay(clock, window.remainingMs(clock.monotonicNowMs())) { true }
            check(!window.accepts(9, clock.monotonicNowMs(), session.isPaused))
            check(pair.recordSecond(9, omission))
            closed.complete(requireNotNull(pair.close(9)))
        }
        try {
            source.raw += 30L
            assertTrue(pair.recordFirst(9, first))
            session.pauseSession()
            source.raw += 5_000L
            delay(120L)
            assertFalse(closed.isCompleted)
            assertEquals(70L, window.remainingMs(clock.monotonicNowMs()))
            session.resumeSession()
            source.raw += 69L
            delay(120L)
            assertFalse(closed.isCompleted)
            source.raw += 1L
            assertEquals(PairedObservation(9, first, omission), withTimeout(5_000L) { closed.await() })
        } finally {
            job.cancelAndJoin()
        }
    }

    @Test fun actualAndroidMonotonicClockClosesWindowAfterElapsedTime() = runBlocking {
        val clock = PausableExperimentClock()
        val session = Session(clock)
        val window = ActiveTrialWindow(11, clock.monotonicNowMs(), 60L)
        val pair = TrialObservationPair(11, false, true)
        withTimeout(5_000L) {
            session.pauseAwareDelay(clock, window.remainingMs(clock.monotonicNowMs())) { true }
        }
        assertFalse(window.accepts(11, clock.monotonicNowMs(), false))
        assertEquals(0L, window.remainingMs(clock.monotonicNowMs()))
        val omission = ChannelObservation(false, null)
        assertFalse(pair.recordFirst(11, omission))
        assertTrue(pair.recordSecond(11, omission))
        assertEquals(PairedObservation(11, null, omission), pair.close(11))
    }
}
