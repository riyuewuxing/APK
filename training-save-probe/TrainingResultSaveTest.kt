package com.neuroboost.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test

class TrainingResultSaveTest {
    @Test fun positiveIdentityIsTheOnlySuccessfulResult() = runBlocking {
        assertEquals(9L, attemptTrainingResultSave { 9L })
        assertNull(attemptTrainingResultSave { 0L })
        assertNull(attemptTrainingResultSave { -1L })
    }

    @Test fun failedWriteHasNoIdentity() = runBlocking {
        assertNull(attemptTrainingResultSave { error("synthetic storage error") })
    }

    @Test fun deliberateCancellationIsNotStorageFailure() = runBlocking {
        val cancelled = CancellationException("synthetic reset")
        val result = runCatching { attemptTrainingResultSave { throw cancelled } }
        assertSame(cancelled, result.exceptionOrNull())
    }
}
