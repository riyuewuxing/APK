package fixture.androidprobe

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.neuroboost.ui.components.TrainingTopAppBar
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class TrainingChromeContractTest {
    @get:Rule val compose = createComposeRule()

    private val paused = mutableStateOf(false)
    private val help = mutableStateOf(false)
    private val active = mutableStateOf(true)
    private var navigations = 0
    private var obscurations = 0

    private fun mount() {
        compose.setContent {
            MaterialTheme {
                TrainingTopAppBar(
                    title = "Fixture",
                    onNavigateBack = { navigations++ },
                    isSessionActive = active.value,
                    isPaused = paused.value,
                    onPauseToggle = { paused.value = !paused.value },
                    onSessionObscured = { obscurations++; paused.value = true },
                    onShowHelp = { help.value = true },
                    isExternalHelpVisible = help.value
                )
                if (help.value) {
                    AlertDialog(
                        onDismissRequest = { help.value = false },
                        title = { Text("Synthetic help") },
                        confirmButton = { TextButton(onClick = { help.value = false }) { Text("Close help") } }
                    )
                }
            }
        }
    }

    @Test fun helpFreezesAndRequiresExplicitResume() {
        mount()
        compose.onNodeWithContentDescription("查看任务说明").performClick()
        compose.onNodeWithText("Synthetic help").assertIsDisplayed()
        compose.onNodeWithText("训练已暂停").assertDoesNotExist()
        compose.runOnIdle { assertTrue(paused.value); assertEquals(1, obscurations) }
        compose.onNodeWithText("Close help").performClick()
        compose.onNodeWithText("训练已暂停").assertIsDisplayed()
        compose.onNodeWithText("继续训练").performClick()
        compose.runOnIdle { assertFalse(paused.value); assertEquals(0, navigations) }
        compose.onNodeWithText("训练已暂停").assertDoesNotExist()
    }

    @Test fun exitCancelRetainsPauseAndConfirmationNavigatesOnce() {
        mount()
        compose.onNodeWithContentDescription("返回").performClick()
        compose.onNodeWithText("退出本次训练？").assertIsDisplayed()
        compose.onNodeWithText("训练已暂停").assertDoesNotExist()
        compose.onNodeWithText("继续训练").performClick()
        compose.onNodeWithText("训练已暂停").assertIsDisplayed()
        compose.onNodeWithText("退出训练").performClick()
        compose.onNodeWithText("退出本次训练？").assertIsDisplayed()
        compose.onNodeWithText("退出训练").performClick()
        compose.runOnIdle { assertEquals(1, navigations) }
    }

    @Test fun inactivePageBackDoesNotShowTrainingModal() {
        active.value = false
        mount()
        compose.onNodeWithContentDescription("返回").performClick()
        compose.runOnIdle { assertEquals(1, navigations); assertEquals(0, obscurations) }
        compose.onNodeWithText("退出本次训练？").assertDoesNotExist()
    }
}
