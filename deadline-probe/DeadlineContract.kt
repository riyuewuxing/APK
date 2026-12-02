package fixture.deadline

import com.neuroboost.data.MonotonicDeadline

fun main() {
    val start = 1_000_000L
    check(MonotonicDeadline.remainingNanos(start, start + 1_400_000_000L, 0L, 1000L) == 0L)
    check(MonotonicDeadline.remainingNanos(0L, 1_400_000_000L, 1_000_000_000L, 1000L) == 600_000_000L)
    check(MonotonicDeadline.remainingNanos(0L, 999_999_999L, 0L, 1000L) == 1L)
    check(MonotonicDeadline.remainingNanos(0L, 1_000_000_000L, 0L, 1000L) == 0L)
    check(MonotonicDeadline.ceilMillis(1L) == 1L)
    check(MonotonicDeadline.ceilMillis(0L) == 0L)
    check(MonotonicDeadline.ceilMillis(Long.MAX_VALUE) == Long.MAX_VALUE / 1_000_000L + 1L)
    check(runCatching { MonotonicDeadline.remainingNanos(0L, 1L, -1L, 1L) }.isFailure)
    check(runCatching { MonotonicDeadline.remainingNanos(0L, 1L, 0L, Long.MAX_VALUE) }.isFailure)
    // A deterministic sweep checks boundary conditions without sleep or scheduler jitter.
    var checks = 0
    for (duration in listOf(1L, 100L, 400L, 1000L, 5000L)) {
        for (paused in listOf(0L, 100_000_000L, 1_000_000_000L)) {
            for (delta in listOf(-1L, 0L, 1L, 999_999L, 1_000_000L)) {
                val observed = start + paused + duration * 1_000_000L + delta
                val expected = (-delta).coerceAtLeast(0L)
                check(MonotonicDeadline.remainingNanos(start, observed, paused, duration) == expected)
                checks++
            }
        }
    }
    println("PASS: monotonic deadline arithmetic, scheduler delay, pause exclusion, exact boundary, input validation; " + checks + " swept cases")
}
