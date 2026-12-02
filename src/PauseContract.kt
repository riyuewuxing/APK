package fixture

import com.neuroboost.data.ExperimentClockSource
import com.neuroboost.data.PausableExperimentClock
import com.neuroboost.ui.components.PausableTrainingSession
import com.neuroboost.ui.components.pauseAwareDelay
import kotlinx.coroutines.*

private class FakeClock(var now: Long = 100L) : ExperimentClockSource {
    override fun monotonicNowMs() = now
    override fun monotonicNowNanos() = now * 1_000_000L
    override fun wallNowMs() = 0L
}
private class Controller(val clock: PausableExperimentClock) : PausableTrainingSession {
    override var isPaused = false
        private set
    override fun pauseSession() { clock.pause(); isPaused = true }
    override fun resumeSession() { clock.resume(); isPaused = false }
}

fun main() = runBlocking {
    withTimeout(4000L) {
        val fake = FakeClock()
        val clock = PausableExperimentClock(fake)
        val controller = Controller(clock)
        controller.togglePause()
        val atDeadline = launch(start = CoroutineStart.UNDISPATCHED) {
            controller.pauseAwareDelay(clock, 0L) { true }
        }
        fake.now += 1000L
        delay(120L)
        check(!atDeadline.isCompleted) { "Paused at exact deadline must not advance" }
        controller.togglePause()
        atDeadline.join()
        check(!controller.isPaused)
        val delayed = launch(start = CoroutineStart.UNDISPATCHED) {
            controller.pauseAwareDelay(clock, 100L) { true }
        }
        fake.now += 40L
        controller.pauseSession()
        fake.now += 1000L
        delay(120L)
        check(!delayed.isCompleted) { "Paused wall time must not consume delay" }
        controller.resumeSession()
        fake.now += 60L
        delayed.join()
        var active = true
        val stopped = launch(start = CoroutineStart.UNDISPATCHED) {
            controller.pauseAwareDelay(clock, 1000L) { active }
        }
        active = false
        stopped.join()
        val cancelled = launch(start = CoroutineStart.UNDISPATCHED) {
            controller.pauseAwareDelay(clock, 1000L) { true }
        }
        cancelled.cancelAndJoin()
        check(cancelled.isCancelled)
    }
    println("PASS: real coroutine pause at deadline, active time, stop predicate, cancellation")
}
