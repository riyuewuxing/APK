package com.neuroboost.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfileHydrationGateTest {
    @Test
    fun failureBlocksDependentWorkUntilSuccessfulRetry() = runBlocking {
        withTimeout(5_000) {
            val gate = ProfileHydrationGate()
            val waiting = CompletableDeferred<Unit>()
            val dependent = launch { gate.awaitReady(); waiting.complete(Unit) }
            val failure = IllegalStateException("synthetic read failure")
            assertSame(failure, gate.load { throw failure })
            assertEquals(ProfileLoadState.FAILED, gate.state.value)
            assertFalse(waiting.isCompleted)
            assertNull(gate.load { })
            waiting.await()
            dependent.join()
            assertEquals(ProfileLoadState.READY, gate.state.value)
        }
    }

    @Test
    fun simultaneousRequestsDoNotDuplicateProfileRead() = runBlocking {
        withTimeout(5_000) {
            val gate = ProfileHydrationGate()
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            var reads = 0
            val first = launch {
                gate.load { reads++; entered.complete(Unit); release.await() }
            }
            entered.await()
            assertEquals(ProfileLoadState.LOADING, gate.state.value)
            gate.load { reads++ }
            release.complete(Unit)
            first.join()
            gate.load { reads++ }
            assertEquals(1, reads)
            assertEquals(ProfileLoadState.READY, gate.state.value)
        }
    }

    @Test
    fun cancellationDoesNotBecomeSuccessOrRecoveryFailure() = runBlocking {
        withTimeout(5_000) {
            val gate = ProfileHydrationGate()
            val entered = CompletableDeferred<Unit>()
            val attempt = launch {
                gate.load { entered.complete(Unit); awaitCancellation() }
            }
            entered.await()
            attempt.cancelAndJoin()
            assertTrue(attempt.isCancelled)
            assertEquals(ProfileLoadState.PENDING, gate.state.value)
            assertNull(gate.load { })
            assertEquals(ProfileLoadState.READY, gate.state.value)
        }
    }
}
