package fixture.androidprobe

import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith

// Synthetic adapters only; production generic transaction method below is verbatim.
private typealias AppDatabase = FixtureOuterDatabase
private typealias GameSession = FixtureEnvelope
private typealias SessionLaunchContext = String
private fun AppDatabase.gameSessionDao() = envelopeDao()

private object DiagnosticLog {
    var fail = false
    fun event(category: String, name: String, fields: Map<String, Any?>) {
        if (fail) error("Synthetic post-commit diagnostic failure")
    }
}

private class FixtureCompletionRepository(
    private val dao: FixtureEnvelopeDao,
    private val database: AppDatabase?
) {
    private suspend fun insertLegacySession(
        session: GameSession, completedLaunch: SessionLaunchContext,
        withinOuterTransaction: Boolean
    ): Long {
        check(withinOuterTransaction)
        val db = requireNotNull(database)
        val id = dao.insertEnvelope(session)
        db.receiptDao().receiptAndFlag(id, completedLaunch)
        return id
    }

    internal suspend fun insertLegacySessionWithDetails(
        session: GameSession,
        completedLaunch: SessionLaunchContext,
        persistDetails: suspend (Long) -> Unit
    ): Long = withContext(NonCancellable) {
        val db = requireNotNull(database) { "A database-backed repository is required for dependent writes" }
        check(db.gameSessionDao() === dao) { "Session DAO must belong to the transaction database" }
        val id = db.withTransaction {
            val sessionId = insertLegacySession(session, completedLaunch, withinOuterTransaction = true)
            persistDetails(sessionId)
            sessionId
        }
        runCatching {
            DiagnosticLog.event("persistence", "legacy_details_transaction_committed", fields = mapOf("session_id" to id))
        }
        id
    }

}

@RunWith(AndroidJUnit4::class)
class AtomicCompletionContractTest {
    private fun open() = Room.inMemoryDatabaseBuilder(
        ApplicationProvider.getApplicationContext<android.content.Context>(),
        FixtureOuterDatabase::class.java
    ).build()

    @Test
    fun mismatchedDaoRejectedBeforeAnyWrite() = runBlocking {
        val first = open()
        val second = open()
        try {
            second.receiptDao().insertFlag(FixtureFlag("key", false))
            var called = false
            val repo = FixtureCompletionRepository(first.envelopeDao(), second)
            assertTrue(runCatching {
                repo.insertLegacySessionWithDetails(FixtureEnvelope(label = "wrong"), "key") {
                    called = true
                }
            }.isFailure)
            assertFalse(called)
            assertTrue(first.envelopeDao().envelopes().isEmpty())
            assertTrue(second.envelopeDao().envelopes().isEmpty())
            assertFalse(second.receiptDao().flag("key")!!.done)
        } finally {
            first.close()
            second.close()
        }
    }

    @Test
    fun postCommitLoggingFailureStillReturnsSuccess() = runBlocking {
        val db = open()
        try {
            db.receiptDao().insertFlag(FixtureFlag("key", false))
            val repo = FixtureCompletionRepository(db.envelopeDao(), db)
            DiagnosticLog.fail = true
            val id = repo.insertLegacySessionWithDetails(FixtureEnvelope(label = "kept"), "key") {
                db.envelopeDao().insertParts(listOf(FixturePart(envelopeId = it, value = "part")))
            }
            assertEquals(id, db.envelopeDao().envelopes().single().id)
            assertEquals(id, db.envelopeDao().parts().single().envelopeId)
            assertTrue(db.receiptDao().flag("key")!!.done)
        } finally {
            DiagnosticLog.fail = false
            db.close()
        }
    }

    @Test
    fun cancellationAfterStartDoesNotSplitTransaction() = runBlocking {
        val db = open()
        val started = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        try {
            db.receiptDao().insertFlag(FixtureFlag("key", false))
            val repo = FixtureCompletionRepository(db.envelopeDao(), db)
            val job = launch {
                repo.insertLegacySessionWithDetails(FixtureEnvelope(label = "kept"), "key") { id ->
                    started.complete(Unit)
                    withTimeout(5000) { release.await() }
                    db.envelopeDao().insertParts(listOf(FixturePart(envelopeId = id, value = "part")))
                }
            }
            try {
                withTimeout(5000) { started.await() }
                job.cancel()
            } finally {
                release.complete(Unit)
            }
            withTimeout(10000) { job.join() }
            val id = db.envelopeDao().envelopes().single().id
            assertEquals(id, db.envelopeDao().parts().single().envelopeId)
            assertTrue(db.receiptDao().flag("key")!!.done)
        } finally {
            release.complete(Unit)
            db.close()
        }
    }
}
