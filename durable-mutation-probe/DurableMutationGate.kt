package com.neuroboost.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

enum class DataMutationResult { NOT_COMMITTED, COMMITTED, COMMITTED_SYNC_WARNING }

/** One local writer lane; a post-commit mirror failure cannot turn a committed write into a retry. */
internal class DurableMutationGate {
    private val mutex = Mutex()

    suspend fun <T> exclusive(action: suspend () -> T): T = mutex.withLock { action() }

    suspend fun <T> execute(
        commit: suspend () -> T,
        publish: suspend (T) -> Boolean
    ): DataMutationResult = exclusive {
        currentCoroutineContext().ensureActive()
        withContext(NonCancellable) {
            val committed = try {
                commit()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                return@withContext DataMutationResult.NOT_COMMITTED
            }
            try {
                if (publish(committed)) DataMutationResult.COMMITTED
                else DataMutationResult.COMMITTED_SYNC_WARNING
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                DataMutationResult.COMMITTED_SYNC_WARNING
            }
        }
    }
}
