package fixture.androidprobe

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.width
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.platform.app.InstrumentationRegistry
import com.neuroboost.ui.screens.ProfileSetupStep
import com.neuroboost.ui.theme.NeuroBoostTheme
import java.io.File
import org.junit.Rule
import org.junit.Test

class ProfileFormContractTest {
    @get:Rule val rule = createComposeRule()

    @Composable
    private fun Fixture(compact: Boolean) {
        val density = LocalDensity.current
        var education by rememberSaveable { mutableStateOf("大专/本科") }
        var age by rememberSaveable { mutableStateOf("18-35岁") }
        var hand by rememberSaveable { mutableStateOf("右手") }
        var device by rememberSaveable { mutableStateOf("手机") }
        var visual by rememberSaveable { mutableStateOf(false) }
        var hearing by rememberSaveable { mutableStateOf(false) }
        var motor by rememberSaveable { mutableStateOf(false) }
        var accepted by rememberSaveable { mutableStateOf(false) }
        CompositionLocalProvider(LocalDensity provides Density(density.density, if (compact) 2f else 1f)) {
            NeuroBoostTheme(darkTheme = false) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Surface(if (compact) Modifier.width(320.dp).height(400.dp) else Modifier.fillMaxSize()) {
                        if (accepted) {
                            Text("Profile accepted: " + education)
                        } else {
                            ProfileSetupStep(
                                age, { age = it }, education, { education = it },
                                hand, { hand = it }, device, { device = it },
                                visual, { visual = it }, hearing, { hearing = it },
                                motor, { motor = it }, { accepted = true }
                            )
                        }
                    }
                }
            }
        }
    }

    private fun screenshot(name: String) {
        val image = rule.onRoot().captureToImage().asAndroidBitmap()
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        File(context.filesDir, name).outputStream().use {
            check(image.compress(Bitmap.CompressFormat.PNG, 100, it))
        }
    }

    @Test fun compactDoubleFontFormCanScrollToEveryRequiredAction() {
        rule.setContent { Fixture(true) }
        rule.onNodeWithText("建立个人认知档案").assertIsDisplayed()
        screenshot("profile-compact-top.png")
        rule.onNodeWithText("研究生及以上").performScrollTo().performClick().assertIsSelected()
        rule.onNodeWithText("左手").performScrollTo().performClick().assertIsSelected()
        rule.onNodeWithText("平板").performScrollTo().performClick().assertIsSelected()
        rule.onNodeWithText("下一步：开始入门练习").performScrollTo().assertIsDisplayed()
        screenshot("profile-compact-bottom.png")
        rule.onNodeWithText("下一步：开始入门练习").performClick()
        rule.onNodeWithText("Profile accepted: 研究生及以上").assertIsDisplayed()
    }

    @Test fun selectedOptionSurvivesStateRestoration() {
        val restore = StateRestorationTester(rule)
        restore.setContent { Fixture(false) }
        rule.onNodeWithText("研究生及以上").performScrollTo().performClick().assertIsSelected()
        restore.emulateSavedInstanceStateRestore()
        rule.onNodeWithText("研究生及以上").performScrollTo().assertIsSelected()
        rule.onNodeWithText("下一步：开始入门练习").performScrollTo().performClick()
        rule.onNodeWithText("Profile accepted: 研究生及以上").assertIsDisplayed()
    }
}
