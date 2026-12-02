package org.studyworkbench.app

import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.studyworkbench.app.content.ContentStore
import org.studyworkbench.app.content.practiceFixture

@RunWith(AndroidJUnit4::class)
class PracticeUiInstrumentedTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private var scenario: ActivityScenario<MainActivity>? = null
    private var ownsFixture = false

    @Before fun prepare() {
        // Dedicated disposable emulator test; never use on a device with personal data.
        check(!context.getDatabasePath("offline-content.db").exists()) { "Refusing to overwrite an existing local library" }
        ownsFixture = true
        ContentStore(context).use { it.install(practiceFixture()) }
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }
    @After fun cleanup() {
        scenario?.close()
        if (ownsFixture) context.deleteDatabase("offline-content.db")
    }

    private fun capture(name: String) {
        compose.waitForIdle()
        check(name in setOf("fixture-practice-initial.png","fixture-practice-solution.png","fixture-practice-review.png"))
        // Use the disposable emulator's shell storage so results survive test APK uninstall.
        val automation=InstrumentationRegistry.getInstrumentation().uiAutomation
        android.os.ParcelFileDescriptor.AutoCloseInputStream(
            automation.executeShellCommand("screencap -p /data/local/tmp/$name")
        ).use { it.readBytes() }
        val header=android.os.ParcelFileDescriptor.AutoCloseInputStream(
            automation.executeShellCommand("cat /data/local/tmp/$name")
        ).use { it.readBytes() }
        check(header.size > 1000 && header.take(8).map { it.toInt() and 255 } == listOf(137,80,78,71,13,10,26,10))
    }
    private fun waitFor(tag: String) {
        compose.waitUntil(15000) { compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty() }
    }
    private fun tapHome(tag: String) {
        waitFor("home-list")
        compose.onNodeWithTag("home-list").performScrollToNode(hasTestTag(tag))
        compose.onNodeWithTag(tag).performClick()
    }
    @Test fun initialThenHintsThenSolutionAndRestart() {
        waitFor("tab-practice")
        tapHome("tab-practice")
        tapHome("practice-q-a")
        waitFor("initial-answer")
        compose.onNodeWithTag("solution-explanation").assertDoesNotExist()
        compose.onNodeWithTag("reveal-hint").assertDoesNotExist()
        compose.onNodeWithTag("reveal-solution").assertDoesNotExist()
        capture("fixture-practice-initial.png")
        compose.onNodeWithTag("initial-answer").performScrollTo().performTextInput("Synthetic independent answer")
        compose.onNodeWithTag("submit-initial").performScrollTo().performClick()
        waitFor("saved-answer")
        compose.onNodeWithTag("saved-answer").assertTextEquals("Synthetic independent answer")
        compose.onNodeWithTag("solution-explanation").assertDoesNotExist()
        compose.onNodeWithTag("reveal-hint").performScrollTo().performClick()
        waitFor("hint-0")
        compose.onNodeWithTag("hint-1").assertDoesNotExist()
        compose.onNodeWithTag("reveal-solution").performScrollTo().performClick()
        waitFor("solution-explanation")
        compose.onNodeWithTag("solution-result").performScrollTo().assertTextEquals("Sample result 1")
        capture("fixture-practice-solution.png")
        compose.onNodeWithTag("review-outcome-PARTIAL").performScrollTo().performClick()
        compose.onNodeWithTag("revised-answer").performScrollTo().performTextInput("Revised sample")
        compose.onNodeWithTag("reflection-answer").performScrollTo().performTextInput("Checked both tokens")
        compose.onNodeWithTag("save-review").performScrollTo().performClick()
        waitFor("saved-reflection")
        compose.onNodeWithTag("saved-reflection").performScrollTo().assertTextEquals("Checked both tokens")
        capture("fixture-practice-review.png")
        scenario!!.recreate()
        waitFor("saved-reflection")
        compose.onNodeWithTag("saved-reflection").performScrollTo().assertTextEquals("Checked both tokens")
        compose.onNodeWithTag("saved-answer").performScrollTo().assertTextEquals("Synthetic independent answer")
        // Re-launch the activity and access the persisted record through history.
        scenario!!.close()
        scenario=ActivityScenario.launch(MainActivity::class.java)
        waitFor("tab-history")
        tapHome("tab-history")
        waitFor("history-1-q-a")
        tapHome("history-1-q-a")
        waitFor("saved-reflection")
        compose.onNodeWithTag("saved-reflection").performScrollTo().assertTextEquals("Checked both tokens")
        compose.onNodeWithTag("saved-answer").performScrollTo().assertTextEquals("Synthetic independent answer")
    }
    @Test fun assessmentNotInPracticeList() {
        waitFor("tab-practice")
        tapHome("tab-practice")
        compose.onNodeWithTag("home-list").performScrollToNode(hasTestTag("practice-q-a"))
        compose.onNodeWithTag("practice-q-a").assertExists()
        compose.onNodeWithTag("practice-q-b").assertDoesNotExist()
    }
}
