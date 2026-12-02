package com.neuroboost.data
fun main() {
    fun test(name: String, block: () -> Unit) { block(); println("PAIR_CASE $name PASS") }
    val yes = ChannelObservation(true, 510L)
    val no = ChannelObservation(false, null)
    test("arrival_order") {
        for (secondFirst in listOf(false, true)) {
            val pair = TrialObservationPair(7, true, true)
            if (secondFirst) check(pair.recordSecond(7, no)) else check(pair.recordFirst(7, yes))
            check(pair.close(7) == null)
            if (secondFirst) check(pair.recordFirst(7, yes)) else check(pair.recordSecond(7, no))
            check(pair.close(7) == PairedObservation(7, yes, no))
            check(pair.close(7) == null)
        }
    }
    test("duplicate_stale") {
        val pair = TrialObservationPair(8, true, true)
        check(!pair.recordFirst(7, yes))
        check(!pair.recordSecond(9, no))
        check(pair.recordFirst(8, yes))
        check(!pair.recordFirst(8, no))
        check(pair.recordSecond(8, no))
        check(pair.close(9) == null)
        check(pair.close(8) == PairedObservation(8, yes, no))
        check(!pair.recordSecond(8, yes))
    }
    test("unobserved_channels") {
        for (a in listOf(false, true)) for (b in listOf(false, true)) {
            val pair = TrialObservationPair(9, a, b)
            check(pair.recordFirst(9, yes) == a)
            check(pair.recordSecond(9, no) == b)
            val result = requireNotNull(pair.close(9))
            check(result.first == if (a) yes else null)
            check(result.second == if (b) no else null)
        }
    }
    test("nullable_latency") {
        val pair = TrialObservationPair(10, true, true)
        check(pair.recordFirst(10, ChannelObservation(true, null)))
        check(pair.recordSecond(10, ChannelObservation(true, 0L)))
        val result = requireNotNull(pair.close(10))
        check(result.first?.reactionTimeMs == null)
        check(result.second?.reactionTimeMs == 0L)
    }
    test("negative_latency_rejected") {
        check(runCatching { ChannelObservation(false, -1L) }.isFailure)
        check(runCatching { TrialObservationPair(0, true, true) }.isFailure)
    }
    println("PAIR_CONTRACT_RESULT 5 cases")
}
