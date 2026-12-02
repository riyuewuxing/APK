package fixture.androidprobe

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import com.neuroboost.runtime.android.ComposeExperimentFrameClock

class ProbeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            var frame by remember { mutableLongStateOf(0L) }
            LaunchedEffect(Unit) { frame = ComposeExperimentFrameClock.awaitFrameNanos() }
            MaterialTheme { Text("Synthetic compatibility probe: $frame") }
        }
    }
}
