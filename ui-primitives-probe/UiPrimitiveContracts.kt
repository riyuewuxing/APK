package fixture.uiprimitives

import com.neuroboost.data.RenderedHitMap
import com.neuroboost.data.FrameCadenceSummary
import kotlin.math.abs

fun main() {
    val map = RenderedHitMap(3)
    check(map.hitTest(0f, 0f) == null)
    map.set(0, 0f, 0f, 10f, 10f)
    map.set(1, 12f, 0f, 10f, 10f)
    check(map.hitTest(9f, 5f) == 0)
    check(map.hitTest(11f, 5f) == null)
    check(map.hitTest(12f, 5f) == 1)
    check(map.hitTest(-1f, 5f) == null)
    check(map.hitTest(22f, 5f) == null)
    map.set(0, 2f, 0f, 10f, 10f)
    map.set(1, 9f, 0f, 10f, 10f)
    check(map.hitTest(1f, 5f) == null)
    check(map.hitTest(10f, 5f) == 1)
    map.set(1, 20f, 0f, 10f, 10f)
    check(map.hitTest(10f, 5f) == 0)
    map.set(0, 2f, 0f, 10f, 10f, false)
    map.set(1, 0f, 0f, Float.NaN, 10f)
    map.set(2, 0f, 0f, 0f, 10f)
    check(map.hitTest(5f, 5f) == null)
    check(map.hitTest(Float.NaN, 5f) == null)
    map.set(2, 0f, 0f, 10f, 10f)
    check(map.hitTest(5f, 5f) == 2)
    map.clear()
    check(map.hitTest(5f, 5f) == null)
    var hitCases = 0
    for (shift in listOf(-2f, 0f, 2f)) {
        val grid = RenderedHitMap(2)
        grid.set(0, shift, 0f, 10f, 10f)
        grid.set(1, 12f - shift, 0f, 10f, 10f)
        for (x in -5..30) {
            val expected = if (x.toFloat() >= 12f - shift && x.toFloat() < 22f - shift) 1
            else if (x.toFloat() >= shift && x.toFloat() < shift + 10f) 0
            else null
            check(grid.hitTest(x.toFloat(), 5f) == expected)
            hitCases++
        }
    }
    println("PASS: rendered hit geometry; $hitCases swept positions plus boundary/overlap/clear checks")

    val one = FrameCadenceSummary.fromCallbacks(listOf(100L), 16.0)!!
    check(one.callbackCount == 1 && one.observedIntervalCount == 0)
    check(one.meanObservedIntervalMs == null && one.longestIntervalMs == null)
    check(one.estimatedWindowMs == 16.0)
    val late = FrameCadenceSummary.fromCallbacks(listOf(0L, 16_000_000L, 64_000_000L), 16.0)!!
    check(late.meanObservedIntervalMs == 32.0 && late.estimatedWindowMs == 80.0)
    check(late.longestIntervalMs == 48.0 && late.irregularIntervalCount == 1)
    check(FrameCadenceSummary.fromCallbacks(emptyList(), 16.0) == null)
    check(FrameCadenceSummary.fromCallbacks(listOf(10L, 10L), 16.0) == null)
    check(FrameCadenceSummary.fromCallbacks(listOf(10L, 9L), 16.0) == null)
    check(FrameCadenceSummary.fromCallbacks(listOf(10L), Double.NaN) == null)
    check(FrameCadenceSummary.fromCallbacks(listOf(10L), 0.0) == null)
    var frameCases = 0
    for (periodNs in listOf(8_000_000L, 16_000_000L, 33_000_000L)) {
        for (count in 1..12) {
            val times = List(count) { i -> 1_000_000_000_000L + i * periodNs }
            val cadence = FrameCadenceSummary.fromCallbacks(times, periodNs / 1_000_000.0)!!
            check(cadence.observedIntervalCount == count - 1)
            check(abs(cadence.estimatedWindowMs - count * periodNs / 1_000_000.0) < 1e-9)
            check(cadence.irregularIntervalCount == 0)
            frameCases++
        }
    }
    println("PASS: frame callback cadence estimates (not optical calibration); $frameCases swept regular sequences plus irregular/invalid cases")
}
