package com.neuroboost.data

private class SyntheticClock(var ms: Long = 100L, var wall: Long = 10000L) : ExperimentClockSource {
    override fun monotonicNowMs() = ms
    override fun monotonicNowNanos() = ms * 1_000_000L
    override fun wallNowMs() = wall
}

fun main() {
    val fake = SyntheticClock()
    ExperimentClock.setClockForTests(fake)
    try {
        val clock = PausableExperimentClock()
        check(clock.monotonicNowMs() == 100L)
        fake.ms += 40L
        clock.pause()
        clock.pause()
        fake.ms += 1000L
        fake.wall -= 5000L
        check(clock.monotonicNowMs() == 140L)
        check(ExperimentClock.monotonicNowNanos() == 1_140_000_000L)
        clock.resume()
        clock.resume()
        fake.ms += 60L
        check(clock.monotonicNowMs() == 200L)
        clock.pause()
        fake.ms += 300L
        clock.resume()
        fake.ms += 50L
        check(clock.monotonicNowMs() == 250L)
        clock.reset()
        check(clock.monotonicNowMs() == fake.ms)
        check(ExperimentClock.wallNowMs() == 5000L)
    } finally {
        ExperimentClock.setClockForTests(null)
    }
    val previous = ExperimentClock.monotonicNowNanos()
    check(ExperimentClock.monotonicNowNanos() >= previous)
    println("PASS: injected clock, pause/resume idempotence, repeated pause, reset, wall-clock jump, JVM fallback")
}
