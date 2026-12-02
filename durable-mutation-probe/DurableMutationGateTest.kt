package com.neuroboost.ui

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test

class DurableMutationGateTest {
    @Test fun failedCommitNeverPublishes() = runBlocking {
        val gate = DurableMutationGate()
        var published = false
        assertEquals(DataMutationResult.NOT_COMMITTED, gate.execute<Int>(
            commit = { error("synthetic commit failure") },
            publish = { published = true; true }
        ))
        assertFalse(published)
    }

    @Test fun mirrorFailureCannotTurnCommitIntoRetry() = runBlocking {
        val gate = DurableMutationGate()
        var commits = 0
        assertEquals(DataMutationResult.COMMITTED_SYNC_WARNING, gate.execute(
            commit = { ++commits },
            publish = { error("synthetic mirror failure") }
        ))
        assertEquals(1, commits)
        assertEquals(DataMutationResult.COMMITTED_SYNC_WARNING, gate.execute(
            commit = { ++commits }, publish = { false }
        ))
        assertEquals(2, commits)
    }

    @Test fun mutationsAndDerivedWritesAreSerialized() = runBlocking {
        withTimeout(5000) {
            val gate = DurableMutationGate()
            val started = CompletableDeferred<Unit>()
            val finish = CompletableDeferred<Unit>()
            val order = mutableListOf<String>()
            val first = launch {
                assertEquals(DataMutationResult.COMMITTED, gate.execute(
                    commit = { order += "commit"; started.complete(Unit); finish.await() },
                    publish = { order += "publish"; true }
                ))
            }
            started.await()
            val second = launch { gate.exclusive { order += "derived" } }
            kotlinx.coroutines.yield()
            assertEquals(listOf("commit"), order)
            finish.complete(Unit)
            first.join()
            second.join()
            assertEquals(listOf("commit", "publish", "derived"), order)
        }
    }

    @Test fun cancelledWaiterDoesNotCommit() = runBlocking {
        withTimeout(5000) {
            val gate = DurableMutationGate()
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            val holder = launch { gate.exclusive { entered.complete(Unit); release.await() } }
            entered.await()
            var writes = 0
            val queued = launch { gate.execute(commit = { ++writes }, publish = { true }) }
            kotlinx.coroutines.yield()
            queued.cancelAndJoin()
            release.complete(Unit)
            holder.join()
            assertEquals(0, writes)
        }
    }

    @Test fun cancellationDuringDurableCommitStillPublishesCommittedState() = runBlocking {
        withTimeout(5000) {
            val gate = DurableMutationGate()
            val entered = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            var published = false
            val writer = launch {
                gate.execute(commit = { entered.complete(Unit); release.await(); 42 },
                    publish = { published = it == 42; true })
            }
            entered.await()
            writer.cancel()
            release.complete(Unit)
            writer.join()
            assertTrue(published)
        }
    }
}
