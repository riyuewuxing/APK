package fixture.androidprobe

import android.speech.tts.TextToSpeech
import android.util.Log
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.clickable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.Role
import kotlin.math.abs
import kotlin.math.sign
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.Text
import androidx.compose.material3.Button
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.test.platform.app.InstrumentationRegistry
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Rule
import org.junit.Test

/** Disposable system image observations. No source data, no speech payload. */
class SyntheticPlatformBoundaryTest {
    @get:Rule val rule = createComposeRule()

    @Test fun describeInstalledLanguageSupportWithoutPlayback() {
        val gate = CountDownLatch(1)
        var status = -100
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val engine = TextToSpeech(ctx) { code -> status = code; gate.countDown() }
        try {
            val received = gate.await(20, TimeUnit.SECONDS)
            val ready = received && status == TextToSpeech.SUCCESS
            val numbers = listOf(Locale.CHINESE, Locale.ENGLISH).map { lang ->
                val advertised = if (ready) engine.isLanguageAvailable(lang) else -100
                val selected = if (advertised >= 0) engine.setLanguage(lang) else null
                val voice = if (selected != null && selected >= 0) engine.voice else null
                val local = voice != null && voice.locale.language == lang.language &&
                    !voice.isNetworkConnectionRequired && "notInstalled" !in voice.features.orEmpty()
                check(!local || (ready && advertised >= 0 && selected != null && selected >= 0))
                "${lang.language}:available=$advertised selected=$selected local=$local"
            }
            Log.i("BoundaryProbe", "tts received=$received status=$status ${numbers.joinToString()}")
            check(received)
        } finally {
            engine.shutdown()
        }
    }

    @Test fun boundedCjkLabelAndScrolledControl() {
        var clicks = 0
        val sentence = "示例文字仅说明此处有一行或多行页面信息。"
        val factor = mutableStateOf<Float?>(null)
        var targetHits = 0
        rule.setContent {
            val selected = factor.value
            if (selected != null) {
                CompositionLocalProvider(LocalDensity provides Density(1.25f, 1f)) {
                    LazyColumn(Modifier.padding(20.dp).width(236.dp).height(120.dp)) {
                        item {
                            LazyRow(
                                Modifier.testTag("choice-strip").width(230.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                items(9) { i ->
                                    val scale = if (i == 0) selected else 1f
                                    Box(
                                        Modifier.width(80.dp).height(36.dp)
                                            .graphicsLayer { scaleX = scale; scaleY = scale }
                                            .testTag("cell-$i")
                                            .clickable(role = Role.Tab) { if (i == 4) targetHits++ }
                                    ) { Text("Item $i") }
                                }
                            }
                        }
                    }
                }
                return@setContent
            }
            val density = LocalDensity.current.density
            CompositionLocalProvider(LocalDensity provides Density(density, 1.4f)) {
                Column(Modifier.width(285.dp).height(176.dp).verticalScroll(rememberScrollState()).padding(12.dp)) {
                    Text(sentence, modifier=Modifier.fillMaxWidth(), fontSize=12.sp, lineHeight=16.sp)
                    Spacer(Modifier.height(260.dp))
                    Button(onClick={clicks++}) { Text("Sample action") }
                }
            }
        }
        val layouts = mutableListOf<TextLayoutResult>()
        rule.onNodeWithText(sentence).assertIsDisplayed()
            .performSemanticsAction(SemanticsActions.GetTextLayoutResult) { get -> check(get(layouts)) }
        val l = layouts.single()
        check(!l.hasVisualOverflow && l.getLineEnd(l.lineCount-1) == sentence.length)
        val button = rule.onNodeWithText("Sample action")
        button.assertIsNotDisplayed()
        rule.onNode(hasScrollAction()).performSemanticsAction(SemanticsActions.ScrollBy) { scroll ->
            check(scroll(0f, 2000f))
        }
        rule.waitForIdle()
        button.assertIsDisplayed().performTouchInput { click() }
        rule.runOnIdle { check(clicks == 1) }
        Log.i("BoundaryProbe","text size=${l.size} lines=${l.lineCount} overflow=${l.hasVisualOverflow} clicks=$clicks")
        // Observe the leading-edge geometry without invoking any unbounded
        // scroll-to-descendant loop. The list is entirely synthetic.
        val strip = rule.onNodeWithTag("choice-strip")
        for (f in listOf(1f, 0.97f, 1.03f)) {
            rule.runOnIdle { factor.value = f }
            rule.waitForIdle()
            val samples = mutableListOf<String>()
            repeat(3) {
                val viewport = strip.fetchSemanticsNode()
                val first = rule.onNodeWithTag("cell-0").assertIsDisplayed().fetchSemanticsNode()
                val left = first.positionInRoot.x - viewport.boundsInRoot.left
                val right = first.positionInRoot.x + first.size.width - viewport.boundsInRoot.right
                val by = when {
                    left.sign != right.sign -> 0f
                    abs(left) < abs(right) -> left
                    else -> right
                }
                val offset = rule.runOnIdle { viewport.config[SemanticsProperties.HorizontalScrollAxisRange].value() }
                var dispatched = false
                if (by != 0f) {
                    strip.performSemanticsAction(SemanticsActions.ScrollBy) { move -> dispatched = move(by, 0f) }
                    rule.waitForIdle()
                }
                samples += "$left/$right/$by/$offset/$dispatched"
            }
            Log.i("BoundaryProbe","edge factor=$f left/right/by/offset/dispatched=$samples")
        }
        val destination = rule.onNodeWithTag("cell-4")
        destination.assertIsNotDisplayed()
        strip.performScrollToIndex(4)
        rule.waitForIdle()
        destination.assertIsDisplayed().performTouchInput { click() }
        rule.runOnIdle { check(targetHits == 1) }
        Log.i("BoundaryProbe","bounded selection targetHits=$targetHits")
    }
}
