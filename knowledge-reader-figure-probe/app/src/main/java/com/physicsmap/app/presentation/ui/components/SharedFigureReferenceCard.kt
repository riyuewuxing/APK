package com.physicsmap.app.presentation.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedCard
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import com.physicsmap.app.data.content.ResolvedSharedFigure
import com.physicsmap.app.presentation.ui.appearance.LocalKnowledgeTokens
import com.physicsmap.app.presentation.ui.designsystem.PhysicsTypography

/** Preview the verified canonical target, or open its original Reader through the normal route. */
@Composable
internal fun SharedFigureReferenceCard(
    item: ResolvedSharedFigure,
    onOpenTarget: (String) -> Unit,
    modifier: Modifier = Modifier
) {
    val ref = item.reference
    val tokens = LocalKnowledgeTokens.current
    var expanded by rememberSaveable(ref.sourceId, ref.targetBlockId, ref.svgSha256) { mutableStateOf(false) }
    OutlinedCard(modifier.fillMaxWidth().testTag("shared_figure_" + ref.sourceId + "_" + ref.targetId)) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("共享图示 · " + item.targetTitle, color = tokens.inkPrimary, style = PhysicsTypography.Title)
            Text(ref.note, color = tokens.inkSecondary, style = PhysicsTypography.Supporting)
            TextButton(onClick = { expanded = !expanded }) {
                Text(if (expanded) "收起共享图示" else "展开共享图示")
            }
            if (expanded) FigureRenderer(item.figure)
            TextButton(
                onClick = { onOpenTarget(ref.targetId) },
                modifier = Modifier.testTag("open_shared_figure_" + ref.sourceId + "_" + ref.targetId)
            ) { Text("打开图示所在知识点") }
        }
    }
}
