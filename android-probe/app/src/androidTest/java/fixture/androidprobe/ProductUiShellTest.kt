package fixture.androidprobe

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import org.junit.Rule
import org.junit.Test

class ProductUiShellTest {
    @get:Rule val rule = createAndroidComposeRule<ProbeActivity>()

    @Test fun realLevelSelectorChangesDisplayedValue() {
        rule.onNodeWithText("Example level 2").assertExists()
        rule.onNode(SemanticsMatcher.keyIsDefined(SemanticsActions.SetProgress))
            .performSemanticsAction(SemanticsActions.SetProgress) { it(4f) }
        rule.onNodeWithText("Example level 4").assertExists()
    }

    @Test fun realTutorialCallsHostAndCloses() {
        rule.onNodeWithText("Open tutorial").performScrollTo().performClick()
        rule.onNodeWithText("Example tutorial").assertIsDisplayed()
        rule.onNodeWithText("开始训练").performClick()
        rule.onNodeWithText("Demo started").assertExists()
        rule.onNodeWithText("Example tutorial").assertDoesNotExist()
    }

    @Test fun actualThemeAndChartComposeInBothModes() {
        rule.onNodeWithText("Dark mode").performClick()
        rule.onNodeWithText("Light mode").assertIsDisplayed()
        rule.onNodeWithText("Trend").performClick()
        rule.onNodeWithText("Trend preview").assertIsDisplayed()
        rule.onNodeWithText("Example chart").assertExists()
        rule.onNodeWithText("Light mode").performClick()
        rule.onNodeWithText("Dark mode").assertIsDisplayed()
    }
}
