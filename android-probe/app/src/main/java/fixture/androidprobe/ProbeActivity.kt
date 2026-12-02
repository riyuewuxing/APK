package fixture.androidprobe

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.neuroboost.data.TrendPoint
import com.neuroboost.ui.components.*
import com.neuroboost.ui.screens.StatsTrendChart
import com.neuroboost.ui.theme.NeuroBoostTheme

// Demonstration host only; real presentation components are unchanged source blobs.
// All text and chart values below are fictional; this is not the full product.
class ProbeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val initialDark = intent.getStringExtra("visual_mode") == "dark"
        setContent {
            var dark by remember { mutableStateOf(initialDark) }
            var level by remember { mutableIntStateOf(2) }
            var tutorial by remember { mutableStateOf(false) }
            var started by remember { mutableStateOf(false) }
            var chart by remember { mutableStateOf(false) }
            NeuroBoostTheme(darkTheme = dark) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Column(
                        Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        AppPageHeader("UI shell verification", "Fictional demo data · not the complete app")
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = { dark = !dark }) { Text(if (dark) "Light mode" else "Dark mode") }
                            OutlinedButton(onClick = { chart = !chart }) { Text(if (chart) "Components" else "Trend") }
                        }
                        if (chart) {
                            AppSectionHeader("Trend preview", "Illustrative values only")
                            StatsTrendChart(
                                listOf(
                                    TrendPoint(1704067200000L, 40.0, "A"),
                                    TrendPoint(1704153600000L, 55.0, "B"),
                                    TrendPoint(1704240000000L, null, "C"),
                                    TrendPoint(1704326400000L, 62.0, "D", true),
                                    TrendPoint(1704412800000L, 75.0, "E")
                                ), MaterialTheme.colorScheme.primary, 0
                            )
                            AppNoticeCard("Missing values intentionally shown as gaps.", title = "Example chart")
                        } else {
                            AppSectionHeader("Training controls", "Generic product UI")
                            LevelSelector(level, { level = it }, MaterialTheme.colorScheme.primary,
                                listOf("Example level 1", "Example level 2", "Example level 3", "Example level 4", "Example level 5"), maxLevel = 5)
                            AppNoticeCard("This preview contains no training engine or user records.", title = "Demo scope", tone = NoticeTone.Primary)
                            AppEmptyStateCard(
                                if (started) "Demo started" else "Demo ready",
                                "The callback changes preview state only.",
                                actionLabel = "Open tutorial",
                                onAction = { tutorial = true }
                            )
                        }
                        if (tutorial) TutorialDialog("Example tutorial", "Illustrative text only.",
                            listOf("Read the example.", "Confirm the example."),
                            { tutorial = false }, { tutorial = false; started = true })
                    }
                }
            }
        }
    }
}
