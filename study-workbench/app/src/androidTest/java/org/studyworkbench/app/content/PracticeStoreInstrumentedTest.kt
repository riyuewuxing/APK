package org.studyworkbench.app.content

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class PracticeStoreInstrumentedTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val name = "practice-fixture-" + UUID.randomUUID().toString() + ".db"
    private lateinit var store: ContentStore
    private val key = PracticeKey("sample",1,"q-a",1)
    @Before fun open() { store = ContentStore(context,name) }
    @After fun cleanup() { store.close(); context.deleteDatabase(name) }
    private fun reopen() { store.close(); store = ContentStore(context,name) }
    private fun reject(issue: PracticeIssue, f: () -> Unit) {
        assertEquals(issue,assertThrows(PracticeRejected::class.java){f()}.issue)
    }

    @Test fun initialRequiredBeforeExposure() {
        store.install(practiceFixture())
        assertNull(store.attempt(key))
        reject(PracticeIssue.INITIAL_REQUIRED) { store.revealHint(key) }
        reject(PracticeIssue.INITIAL_REQUIRED) { store.revealSolution(key) }
        reject(PracticeIssue.INVALID_ANSWER) { store.submit(key,"  ") }
        assertNull(store.attempt(key))
    }
    @Test fun initialImmutableAndReopen() {
        store.install(practiceFixture())
        val first=store.submit(key,"My independent answer")
        assertEquals(first,store.submit(key,"My independent answer"))
        reject(PracticeIssue.ALREADY_SUBMITTED) { store.submit(key,"Different answer") }
        reopen()
        assertEquals(first,store.attempt(key))
        assertEquals(listOf(first),store.practiceHistory())
    }
    @Test fun exposureMonotonicAndDurable() {
        store.install(practiceFixture())
        store.submit(key,"Answer")
        assertEquals(1,store.revealHint(key).hintsSeen)
        assertEquals(2,store.revealHint(key).hintsSeen)
        assertEquals(2,store.revealHint(key).hintsSeen)
        assertTrue(store.revealSolution(key).solutionSeen)
        reopen()
        assertEquals(2,store.attempt(key)!!.hintsSeen)
        assertTrue(store.attempt(key)!!.solutionSeen)
        assertEquals("Answer",store.attempt(key)!!.initialAnswer)
    }
    @Test fun historicalAttemptSurvivesContentUpdate() {
        store.install(practiceFixture())
        store.submit(key,"First answer")
        store.install(practiceFixture(2,2))
        val newKey=key.copy(releaseNumber=2,revision=2)
        assertNull(store.attempt(newKey))
        store.submit(newKey,"Second answer")
        store.revealSolution(key)
        reopen()
        assertEquals("First answer",store.attempt(key)!!.initialAnswer)
        assertEquals("Sample result 1",store.archived(1)!!.exercises.first().solution.result)
        assertEquals("Second answer",store.attempt(newKey)!!.initialAnswer)
        assertEquals(2,store.practiceHistory().size)
    }
    @Test fun referencesAndAssessmentLocked() {
        store.install(practiceFixture())
        reject(PracticeIssue.INVALID_REFERENCE) { store.submit(key.copy(revision=2),"Answer") }
        reject(PracticeIssue.INVALID_REFERENCE) { store.submit(key.copy(collectionId="other"),"Answer") }
        reject(PracticeIssue.ASSESSMENT_LOCKED) { store.submit(key.copy(exerciseId="q-b"),"Answer") }
        store.install(practiceFixture(2,2))
        reject(PracticeIssue.ARCHIVED) { store.submit(key,"Answer") }
        assertTrue(store.practiceHistory().isEmpty())
    }
    @Test fun migrateVersionOneWithoutLosingContent() {
        store.install(practiceFixture())
        // Construct the old schema from the unchanged content tables; no real user data involved.
        store.writableDatabase.execSQL("DROP TABLE practice_review")
        store.writableDatabase.execSQL("DROP TABLE practice_attempt")
        store.writableDatabase.version=1
        reopen()
        assertEquals(1,store.active()!!.releaseNumber)
        assertEquals("Sample result 1",store.active()!!.exercises.first().solution.result)
        store.submit(key,"After migration")
        reopen()
        assertEquals("After migration",store.attempt(key)!!.initialAnswer)
        assertEquals(3,store.writableDatabase.version)
    }
    @Test fun reviewRequiresSolutionAndPreservesInitial() {
        store.install(practiceFixture())
        reject(PracticeIssue.INITIAL_REQUIRED) { store.saveReview(key,ReviewOutcome.PARTIAL,"New","Reason") }
        val initial=store.submit(key,"Original")
        reject(PracticeIssue.SOLUTION_REQUIRED) { store.saveReview(key,ReviewOutcome.PARTIAL,"New","Reason") }
        store.revealSolution(key)
        reject(PracticeIssue.INVALID_REVIEW) { store.saveReview(key,ReviewOutcome.PARTIAL,"New"," ") }
        val saved=store.saveReview(key,ReviewOutcome.PARTIAL,"New","Reason")
        assertEquals(saved,store.saveReview(key,ReviewOutcome.PARTIAL,"New","Reason"))
        reject(PracticeIssue.REVIEW_ALREADY_SAVED) { store.saveReview(key,ReviewOutcome.COMPLETE,"New","Reason") }
        reopen()
        val restored=store.attempt(key)!!
        assertEquals(initial.initialAnswer,restored.initialAnswer)
        assertEquals("New",restored.review!!.revisedAnswer)
        assertEquals("Reason",restored.review!!.reflection)
        assertEquals(ReviewOutcome.PARTIAL,restored.review!!.outcome)
        assertEquals(restored,store.practiceHistory().single())
    }
    @Test fun versionTwoUpgradeRetainsAttempt() {
        store.install(practiceFixture())
        store.submit(key,"Original")
        val before=store.revealSolution(key)
        store.writableDatabase.execSQL("DROP TABLE practice_review")
        store.writableDatabase.version=2
        reopen()
        assertEquals(before,store.attempt(key))
        assertEquals(ReviewOutcome.COMPLETE,store.saveReview(key,ReviewOutcome.COMPLETE,"","Checked").review!!.outcome)
        assertEquals(3,store.writableDatabase.version)
    }
    @Test fun transactionFailureDoesNotUnlockSolution() {
        store.install(practiceFixture())
        store.writableDatabase.execSQL("CREATE TRIGGER reject_attempt BEFORE INSERT ON practice_attempt BEGIN SELECT RAISE(ABORT,'fixture'); END")
        assertThrows(android.database.sqlite.SQLiteException::class.java) { store.submit(key,"Answer") }
        reopen()
        assertNull(store.attempt(key))
        reject(PracticeIssue.INITIAL_REQUIRED) { store.revealSolution(key) }
    }
}
