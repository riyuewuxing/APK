package fixture.androidprobe

import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.neuroboost.ui.navigation.ROOT_ENTRY
import com.neuroboost.ui.navigation.ROOT_GRAPH
import com.neuroboost.ui.navigation.reconcileRootEntry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test

class RootNavigationContractTest {
    @get:Rule val rule = createComposeRule()
    private val ready = mutableStateOf(false)
    private val completed = mutableStateOf(false)
    private lateinit var controller: NavHostController

    @Composable
    private fun Fixture() {
        if (!ready.value) {
            Text("Loading profile")
            return
        }
        val nav = rememberNavController()
        controller = nav
        val entry by nav.currentBackStackEntryAsState()
        LaunchedEffect(entry, completed.value) {
            if (entry != null) nav.reconcileRootEntry(completed.value)
        }
        NavHost(nav, startDestination = ROOT_ENTRY, route = ROOT_GRAPH) {
            composable(ROOT_ENTRY) { Text("Routing") }
            composable("onboarding") { Text("Onboarding") }
            composable("main") {
                Button(onClick = { nav.navigate("detail") }) { Text("Open detail") }
            }
            composable("detail") { Text("Detail") }
        }
    }

    @Test fun waitForHydrationThenRouteUsingLoadedProfile() {
        rule.setContent { Fixture() }
        rule.onNodeWithText("Loading profile").assertExists()
        rule.onNodeWithText("Onboarding").assertDoesNotExist()
        rule.runOnIdle { completed.value = true; ready.value = true }
        rule.onNodeWithText("Open detail").assertExists()
        rule.runOnIdle {
            assertEquals("main", controller.currentDestination?.route)
            assertNull(controller.previousBackStackEntry)
        }
    }

    @Test fun completionAndResetRemoveObsoleteRootHistory() {
        ready.value = true
        rule.setContent { Fixture() }
        rule.onNodeWithText("Onboarding").assertExists()
        rule.runOnIdle { completed.value = true }
        rule.onNodeWithText("Open detail").performClick()
        rule.onNodeWithText("Detail").assertExists()
        rule.runOnIdle { completed.value = false }
        rule.onNodeWithText("Onboarding").assertExists()
        rule.onNodeWithText("Detail").assertDoesNotExist()
        rule.runOnIdle {
            assertEquals("onboarding", controller.currentDestination?.route)
            assertNull(controller.previousBackStackEntry)
        }
    }

    @Test fun completedProfilePreservesRestoredDetailAndBackStack() {
        ready.value = true
        completed.value = true
        val restoration = StateRestorationTester(rule)
        restoration.setContent { Fixture() }
        rule.onNodeWithText("Open detail").performClick()
        rule.onNodeWithText("Detail").assertExists()
        restoration.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("Detail").assertExists()
        rule.runOnIdle {
            assertEquals("detail", controller.currentDestination?.route)
            assertEquals("main", controller.previousBackStackEntry?.destination?.route)
        }
    }
}
