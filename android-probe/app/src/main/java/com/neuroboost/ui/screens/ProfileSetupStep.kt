package com.neuroboost.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
fun ProfileSetupStep(
    ageGroup: String, onAgeChange: (String) -> Unit,
    educationLevel: String, onEduChange: (String) -> Unit,
    dominantHand: String, onHandChange: (String) -> Unit,
    deviceType: String, onDeviceChange: (String) -> Unit,
    hasVisualLimit: Boolean, onVisualChange: (Boolean) -> Unit,
    hasHearingLimit: Boolean, onHearingChange: (Boolean) -> Unit,
    hasMotorLimit: Boolean, onMotorChange: (Boolean) -> Unit,
    onNext: () -> Unit
) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val stacked = maxWidth < 360.dp || LocalDensity.current.fontScale >= 1.5f
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically)
        ) {
            Text(
                text = "建立个人认知档案",
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
                color = MaterialTheme.colorScheme.primary,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth()
            )
            Text(
                text = "这些信息用于解释设备与个人条件差异，并帮助建立个人纵向记录。当前版本面向成人使用，不提供经独立验证的人群常模或百分位。",
                fontSize = 12.sp,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            ProfileChoiceGroup(
                "年龄范围", listOf("18-35岁", "36-55岁", "56岁以上"),
                ageGroup, onAgeChange, stacked
            )
            ProfileChoiceGroup(
                "最高受教育程度", listOf("高中及以下", "大专/本科", "研究生及以上"),
                educationLevel, onEduChange, stacked
            )
            if (stacked) {
                ProfileChoiceGroup("常用手", listOf("右手", "左手"), dominantHand, onHandChange, true)
                ProfileChoiceGroup("测试设备", listOf("手机", "平板"), deviceType, onDeviceChange, true)
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    ProfileChoiceGroup(
                        "常用手", listOf("右手", "左手"), dominantHand, onHandChange, false,
                        Modifier.weight(1f)
                    )
                    ProfileChoiceGroup(
                        "测试设备", listOf("手机", "平板"), deviceType, onDeviceChange, false,
                        Modifier.weight(1f)
                    )
                }
            }
            Text("视听或运动限制（可选）", style = MaterialTheme.typography.titleSmall)
            ProfileLimitToggle("存在视觉限制（如高度近视/弱视）", hasVisualLimit, onVisualChange)
            ProfileLimitToggle("存在听觉限制（如弱听）", hasHearingLimit, onHearingChange)
            ProfileLimitToggle("存在手指运动受限", hasMotorLimit, onMotorChange)
            Spacer(Modifier.height(8.dp))
            Button(
                onClick = onNext,
                modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
                shape = RoundedCornerShape(16.dp)
            ) {
                Text(
                    "下一步：开始入门练习",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center
                )
            }
        }
    }
}

@Composable
private fun ProfileChoiceGroup(
    label: String,
    choices: List<String>,
    value: String,
    onChange: (String) -> Unit,
    stacked: Boolean,
    modifier: Modifier = Modifier
) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(label, style = MaterialTheme.typography.titleSmall)
        if (stacked) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                choices.forEach { item ->
                    ProfileChoice(item, item == value, { onChange(item) }, Modifier.fillMaxWidth())
                }
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                choices.forEach { item ->
                    ProfileChoice(item, item == value, { onChange(item) }, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun ProfileChoice(label: String, isSelected: Boolean, onClick: () -> Unit, modifier: Modifier) {
    OutlinedButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = 48.dp).semantics { selected = isSelected },
        colors = ButtonDefaults.outlinedButtonColors(
            containerColor = if (isSelected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent,
            contentColor = if (isSelected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.primary
        ),
        shape = RoundedCornerShape(12.dp),
        contentPadding = PaddingValues(horizontal = 4.dp, vertical = 8.dp)
    ) {
        Text(label, style = MaterialTheme.typography.labelMedium, textAlign = TextAlign.Center)
    }
}

@Composable
private fun ProfileLimitToggle(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked = checked, onCheckedChange = onChange)
        Text(label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
    }
}
