package fixture.androidprobe

import android.speech.tts.TextToSpeech
import android.util.Log
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.clickable
import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toPixelMap
import androidx.compose.ui.text.style.TextOverflow
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.atomic.AtomicInteger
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

    @OptIn(ExperimentalTestApi::class)
    @Test fun boundedCjkLabelAndScrolledControl() {
        var clicks = 0
        val sentence = "示例文字仅说明此处有一行或多行页面信息。"
        val factor = mutableStateOf<Float?>(null)
        var targetHits = 0
        val textScale = mutableStateOf<Float?>(null)
        val drawing = AtomicReference<TextLayoutResult?>(null)
        val sample = "春风十里花开"
        val trial = mutableStateOf(-1)
        val touched = mutableListOf<Int>()
        rule.setContent {
            val layout = trial.value
            if (layout >= 0) {
                androidx.compose.runtime.key(layout) {
                    CompositionLocalProvider(LocalDensity provides Density(1.25f, 1f)) {
                        LazyColumn(Modifier.testTag("probe-outer").width(260.dp).height(160.dp)) {
                            item {
                                LazyRow(
                                    Modifier.testTag("probe-row").width(230.dp).background(Color.White),
                                    contentPadding = PaddingValues(horizontal = if (layout == 1) 4.dp else 0.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    items(9) { index ->
                                        val end = index == 0 || index == 8
                                        val outer = if (layout < 2 && end) 1.03f else 1f
                                        val inner = if (layout == 2 && end) 1.03f else 1f
                                        val surface = when (layout) {
                                            3 -> 1.0f
                                            4 -> 1.06f
                                            5 -> 1.085f
                                            else -> null
                                        }
                                        // A pair of plain ruler marks on the drawing canvas, separate
                                        // from the fixed hit region of the synthetic test fixture.
                                        val ink = if (surface == null) Modifier else Modifier.drawWithContent {
                                            scale(scaleX = surface, scaleY = 1f, pivot = center) {
                                                this@drawWithContent.drawContent()
                                            }
                                        }
                                        Box(
                                            Modifier.width(80.dp).height(48.dp)
                                                .graphicsLayer { scaleX = outer }
                                                .testTag("probe-$index")
                                                .clickable(role = Role.Tab) { touched.add(index) }
                                        ) {
                                            if (end) Box(
                                                Modifier.fillMaxSize()
                                                    .padding(horizontal = if (layout >= 2) 4.dp else 0.dp)
                                                    .then(ink)
                                                    .graphicsLayer { scaleX = inner }
                                                    .background(Color.Black)
                                                    .padding(horizontal = 2.dp)
                                                    .background(Color.White)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                return@setContent
            }
            val fs = textScale.value
            if (fs != null) {
                CompositionLocalProvider(LocalDensity provides Density(1.25f, fs)) {
                    Column(Modifier.background(Color.White).width(258.dp)) {
                        for (name in listOf("basic", "linked", "cut")) {
                            BoxWithConstraints(Modifier.width(if (name == "cut") 54.dp else 239.dp)) {
                                check(maxWidth > 45.dp)
                                val tag = Modifier.testTag(name)
                                if (name == "linked") {
                                    Text(sample, tag, color = Color.Black, fontSize = 16.sp, lineHeight = 24.sp,
                                        onTextLayout = { drawing.set(it) })
                                } else {
                                    Text(sample, tag, color = Color.Black, fontSize = 16.sp, lineHeight = 24.sp,
                                        maxLines = if (name == "cut") 1 else Int.MAX_VALUE,
                                        overflow = if (name == "cut") TextOverflow.Ellipsis else TextOverflow.Clip)
                                }
                            }
                        }
                    }
                }
                return@setContent
            }
            val selected = factor.value
            if (selected != null) {
                CompositionLocalProvider(LocalDensity provides Density(1.25f, 1f)) {
                    LazyColumn(Modifier.testTag("outer-list").padding(20.dp).width(236.dp).height(120.dp)) {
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
        class ProbeBound : RuntimeException()
        val branches = mutableListOf<String>()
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
            val hits = AtomicInteger()
            val marker = hasTestTag("cell-0")
            val capped = SemanticsMatcher("bounded ID match") { node ->
                val found = marker.matches(node)
                if (found && hits.incrementAndGet() == 5) throw ProbeBound()
                found
            }
            var halted = false
            try {
                rule.onNodeWithTag("outer-list").performScrollToNode(capped)
            } catch (e: ProbeBound) {
                halted = true
            }
            val now = strip.fetchSemanticsNode()
            val after = rule.runOnIdle { now.config[SemanticsProperties.HorizontalScrollAxisRange].value() }
            check(hits.get() in 1..5)
            branches += "$f/${hits.get()}/$halted/$after"
        }
        val destination = rule.onNodeWithTag("cell-4")
        destination.assertIsNotDisplayed()
        strip.performScrollToIndex(4)
        rule.waitForIdle()
        destination.assertIsDisplayed().performTouchInput { click() }
        rule.runOnIdle { check(targetHits == 1) }
        Log.i("BoundaryProbe","framework=$branches bounded selection targetHits=$targetHits")
        fun reading(l: TextLayoutResult): String {
            return listOf(l.size.width,l.size.height,l.multiParagraph.width,l.multiParagraph.height,
                l.getLineEnd(0, visibleEnd = true),l.isLineEllipsized(0),l.didOverflowWidth,l.didOverflowHeight).joinToString("/")
        }
        for (fs in listOf(1f,1.5f,2f)) {
            rule.runOnIdle { drawing.set(null); textScale.value = fs }
            rule.waitForIdle()
            val metrics = mutableListOf<String>()
            val pixels = mutableListOf<IntArray>()
            for (id in listOf("basic","linked","cut")) {
                val n = rule.onNodeWithTag(id,useUnmergedTree=true).assertIsDisplayed()
                val observed = mutableListOf<TextLayoutResult>()
                n.performSemanticsAction(SemanticsActions.GetTextLayoutResult){ read -> check(read(observed)) }
                val measurement = observed.single()
                check(measurement.layoutInput.text.text == sample)
                check(measurement.lineCount == 1)
                if(id=="cut") check(measurement.isLineEllipsized(0))
                metrics += "$id=${reading(measurement)}"
                val snap = n.captureToImage()
                val im = snap.toPixelMap()
                val ink = IntArray(im.width*im.height) { i -> (255f*im[i%im.width,i/im.width].red).toInt() }
                check(ink.any { it < 128 } && ink.any { it > 235 })
                if (id != "cut") pixels.add(ink)
            }
            val first = pixels[0]; val second = pixels[1]
            val diff = if (first.size!=second.size) -1 else first.indices.count { first[it]!=second[it] }
            val actual = checkNotNull(drawing.get())
            check(!actual.hasVisualOverflow && actual.getLineEnd(0,visibleEnd=true)==sample.length)
            Log.i("BoundaryProbe","text-axis scale=$fs ${metrics.joinToString(" ")} draw=${reading(actual)} diff=$diff ink=${first.count { it < 128 }}")
        }
        // The ends have two dark vertical bars of equal logical thickness.
        // Observe the clipping asymmetry separately from actual scrolling and touch.
        for (layout in 0..5) {
            rule.runOnIdle { touched.clear(); trial.value = layout }
            rule.waitForIdle()
            val stripe = rule.onNodeWithTag("probe-row")
            val measures = mutableListOf<String>()
            val sides = mutableListOf<String>()
            for (index in listOf(0, 8)) {
                val cell = rule.onNodeWithTag("probe-$index")
                if (index != 0) {
                    cell.assertIsNotDisplayed()
                    stripe.performScrollToIndex(index)
                    rule.waitForIdle()
                }
                val viewport = stripe.fetchSemanticsNode()
                val box = cell.assertIsDisplayed().assertHasClickAction().fetchSemanticsNode()
                val left = box.positionInRoot.x - viewport.boundsInRoot.left
                val limit = box.positionInRoot.x + box.size.width - viewport.boundsInRoot.right
                val counter = AtomicInteger()
                val expected = hasTestTag("probe-$index")
                val guarded = SemanticsMatcher("six-match bound") { node ->
                    val found = expected.matches(node)
                    if (found && counter.incrementAndGet() == 6) throw ProbeBound()
                    found
                }
                var stopped = false
                try {
                    rule.onNodeWithTag("probe-outer").performScrollToNode(guarded)
                } catch (e: ProbeBound) {
                    stopped = true
                }
                val px = stripe.captureToImage().toPixelMap()
                val marks = (0 until px.width).filter { x -> px[x, px.height / 2].red < 0.5f }
                check(marks.size >= 2)
                val split = (marks.first() + marks.last()) / 2
                val opening = marks.count { it < split }
                val closing = marks.count { it > split }
                measures += "$index/$left/$limit/${counter.get()}/$stopped/$opening/$closing"
                if (layout >= 3) {
                    check(!stopped && counter.get() == 1)
                    check(box.size.width == 100 && box.size.height == 60)
                    check(abs(if (index == 0) left else limit) < 0.01f)
                    val low = marks.first() - left.toInt()
                    val high = left.toInt() + 99 - marks.last()
                    check(low >= 0 && high >= 0 && abs(low - high) <= 1)
                    sides += "$index:$low:$high"
                    val edgeX = if (index == 0) 2f else 97f
                    cell.performTouchInput { click(Offset(edgeX, 30f)) }
                    rule.waitForIdle()
                }
                cell.assertIsDisplayed().performTouchInput { click() }
                rule.waitForIdle()
                rule.runOnIdle {
                    val wanted = if (layout < 3) listOf(0, 8) else listOf(0, 0, 8, 8)
                    check(touched == if (index == 0) wanted.take(wanted.size / 2) else wanted)
                }
            }
            val extra = if (layout < 3) "" else " sideInsets=$sides"
            Log.i("BoundaryProbe", "reserve layout=$layout index/start/limit/hits/halted/marks=$measures taps=$touched$extra")
        }
    }
}
