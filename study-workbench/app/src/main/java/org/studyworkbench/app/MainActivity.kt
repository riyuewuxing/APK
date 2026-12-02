package org.studyworkbench.app

import android.os.Bundle
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.studyworkbench.app.content.*

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            MaterialTheme(colorScheme = lightColorScheme(
                primary = Color(0xFF536B60), background = Color(0xFFF5F2E9),
                surface = Color(0xFFFFFCF4), onSurface = Color(0xFF252C29)
            )) { Workbench() }
        }
    }
}

private fun message(error: Exception): String = when (error) {
    is ContentRejected -> when (error.issue) {
        ImportIssue.SIZE -> "文件大小超出限制。"
        ImportIssue.ENCODING, ImportIssue.FORMAT -> "文件编码或格式不正确。"
        ImportIssue.VERSION -> "不支持此内容格式版本。"
        ImportIssue.INTEGRITY -> "文件完整性检查失败。"
        ImportIssue.STRUCTURE -> "内容字段、引用或编号不符合要求。"
    }
    is StoreRejected -> when (error.issue) {
        StoreIssue.DIFFERENT_COLLECTION -> "文件属于另一个资料库，未覆盖当前资料。"
        StoreIssue.RELEASE_CONFLICT -> "相同版本号的内容不一致。"
        StoreIssue.OLDER_RELEASE -> "文件版本较旧，不会替换当前资料。"
        StoreIssue.REVISION_CONFLICT, StoreIssue.REVISION_REGRESSION -> "条目修订版本冲突或回退。"
        StoreIssue.PARTITION_CONFLICT -> "练习分组与历史版本不一致。"
        StoreIssue.DAMAGED_STORE -> "本地资料校验失败。未自动清除数据。"
    }
    else -> "无法读取或保存资料，请检查文件和设备可用空间。"
}

@Composable
private fun Workbench() {
    val context = LocalContext.current.applicationContext
    var active by remember { mutableStateOf<ContentPackage?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    var selected by rememberSaveable { mutableStateOf<String?>(null) }
    var search by rememberSaveable { mutableStateOf("") }
    var tab by rememberSaveable { mutableStateOf("reading") }
    var selectedExercise by rememberSaveable { mutableStateOf<String?>(null) }
    var selectedRelease by rememberSaveable { mutableStateOf<Int?>(null) }
    var archivedPackage by remember { mutableStateOf<ContentPackage?>(null) }
    var history by remember { mutableStateOf<List<PracticeAttempt>>(emptyList()) }
    var practiceLoadError by remember { mutableStateOf("") }
    var historyNotice by remember { mutableStateOf("") }
    var historyLoading by remember { mutableStateOf(false) }
    // Keep only the transient picker result across recreation; no persistent provider grant.
    var pendingUri by rememberSaveable { mutableStateOf<String?>(null) }
    val busy = !loaded || pendingUri != null
    val launcher = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) pendingUri = uri.toString()
    }
    LaunchedEffect(Unit) {
        try { active = withContext(Dispatchers.IO) { ContentStore(context).use { it.active() } } }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { notice = message(e) }
        loaded = true
    }
    LaunchedEffect(loaded, pendingUri) {
        val uri = pendingUri
        if (!loaded || uri == null) return@LaunchedEffect
        notice = ""
        try {
            val result = withContext(Dispatchers.IO) {
                val bytes = context.contentResolver.openInputStream(Uri.parse(uri))?.use { PackageCodec.readBounded(it) }
                    ?: throw java.io.IOException("Unavailable input")
                ContentStore(context).use { store ->
                    val status = store.install(bytes)
                    status to store.active()
                }
            }
            active = result.second
            selected = null
            selectedExercise = null
            selectedRelease = null
            search = ""
            notice = when (result.first) {
                InstallStatus.INSTALLED -> "资料已校验并保存。"
                InstallStatus.ALREADY_ACTIVE -> "该版本已存在，无需重复导入。"
                InstallStatus.ALREADY_ARCHIVED -> "该旧版本已归档，当前资料不变。"
            }
        } catch (e: CancellationException) { throw e }
        catch (e: Exception) { notice = message(e) }
        pendingUri = null
    }
    LaunchedEffect(loaded, selectedRelease, active?.releaseNumber) {
        archivedPackage = null
        practiceLoadError = ""
        val release = selectedRelease
        if (loaded && release != null && release != active?.releaseNumber) {
            try {
                archivedPackage = withContext(Dispatchers.IO) { ContentStore(context).use { it.archived(release) } }
                if (archivedPackage == null) practiceLoadError = "找不到历史版本。"
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { practiceLoadError = "无法读取历史版本。" }
        }
    }
    LaunchedEffect(loaded, tab, selectedExercise, active?.releaseNumber) {
        if (loaded && tab == "history" && selectedExercise == null) {
            historyLoading = true
            historyNotice = ""
            try { history = withContext(Dispatchers.IO) { ContentStore(context).use { it.practiceHistory() } } }
            catch (e: CancellationException) { throw e }
            catch (_: Exception) { historyNotice = "历史记录读取失败，请重新打开。" }
            finally { historyLoading = false }
        }
    }
    val doc = active?.documents?.firstOrNull { it.id == selected }
    val practicePackage = if (selectedRelease == active?.releaseNumber) active else archivedPackage?.takeIf { it.releaseNumber == selectedRelease }
    val exercise = practicePackage?.exercises?.firstOrNull { it.id == selectedExercise && it.partition == "practice" }
    fun closePractice() { selectedExercise = null; selectedRelease = null; practiceLoadError = "" }
    fun openPractice(release: Int, id: String) { selected = null; selectedRelease = release; selectedExercise = id }
    BackHandler(enabled = doc != null || selectedExercise != null || tab != "reading") {
        when {
            selectedExercise != null -> closePractice()
            doc != null -> selected = null
            else -> tab = "reading"
        }
    }
    Scaffold { insets ->
        if (selectedExercise != null) {
            val pkg = practicePackage
            if (pkg != null && exercise != null) {
                androidx.compose.runtime.key(pkg.releaseNumber, exercise.id, exercise.revision) {
                    PracticeScreen(pkg.collectionId, pkg.releaseNumber, exercise,
                        archived = pkg.releaseNumber != active?.releaseNumber,
                        modifier = Modifier.fillMaxSize().padding(insets), onBack = { closePractice() })
                }
            } else {
                Column(Modifier.fillMaxSize().padding(insets).padding(20.dp)) {
                    OutlinedButton(onClick = { closePractice() }) { Text("返回") }
                    Text(if (practiceLoadError.isNotBlank()) practiceLoadError else if (pkg != null) "该题不可用。" else "正在读取题目版本…")
                }
            }
        } else if (doc != null) {
            val scroll = rememberScrollState()
            LaunchedEffect(doc.id) { scroll.scrollTo(0) }
            Column(
                Modifier.fillMaxSize().padding(insets).verticalScroll(scroll).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)
            ) {
                OutlinedButton(onClick = { selected = null }) { Text("返回资料库") }
                Text(doc.section, style = MaterialTheme.typography.labelLarge)
                Text(doc.title, style = MaterialTheme.typography.headlineMedium)
                Text(doc.statusLabel, color = MaterialTheme.colorScheme.primary)
                SelectionContainer {
                    Text(doc.body, style = MaterialTheme.typography.bodyLarge)
                }
                Text("来源 · ${doc.source}", style = MaterialTheme.typography.bodySmall)
                val linked = active?.documents.orEmpty().filter { it.id in doc.relatedDocuments }
                linked.forEach { other ->
                    OutlinedButton(onClick = { selected = other.id }) { Text(other.title) }
                }
            }
        } else {
            val current = active
            val visible = current?.documents.orEmpty().filter {
                search.isBlank() || it.title.contains(search, ignoreCase = true) ||
                    it.section.contains(search, ignoreCase = true)
            }
            val practices = current?.exercises.orEmpty().filter {
                it.partition == "practice" && (search.isBlank() || it.title.contains(search, true) || it.domain.contains(search, true))
            }
            LazyColumn(
                Modifier.fillMaxSize().padding(insets).padding(horizontal = 20.dp).testTag("home-list"),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Column(Modifier.padding(top = 20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(current?.title ?: "学习工作台", style = MaterialTheme.typography.headlineLarge)
                        Text("离线阅读与练习", style = MaterialTheme.typography.bodyMedium)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(enabled = !busy, onClick = { launcher.launch(arrayOf("*/*")) }) { Text("导入资料") }
                            if (busy) CircularProgressIndicator(modifier = Modifier.padding(8.dp))
                        }
                        if (notice.isNotBlank()) Text(notice, style = MaterialTheme.typography.bodyMedium)
                        if (current == null && !busy) Text("请选择本机内容文件。应用不会自动上传资料。")
                        if (current != null) {
                            Text("版本 ${current.releaseNumber} · ${current.curriculumVersion}")
                            Text("资料 ${current.documents.size} 篇 · 练习 ${current.exercises.count { it.partition == "practice" }} 道")
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                OutlinedButton(onClick = { tab = "reading"; search = "" }, enabled = tab != "reading", modifier = Modifier.testTag("tab-reading")) { Text("阅读") }
                                OutlinedButton(onClick = { tab = "practice"; search = "" }, enabled = tab != "practice", modifier = Modifier.testTag("tab-practice")) { Text("练习") }
                                OutlinedButton(onClick = { tab = "history"; search = "" }, enabled = tab != "history", modifier = Modifier.testTag("tab-history")) { Text("历史") }
                            }
                            if (tab != "history") OutlinedTextField(value = search, onValueChange = { search = it },
                                label = { Text(if (tab == "reading") "搜索标题或分类" else "搜索题名或领域") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Text(when(tab) { "practice" -> "独立练习"; "history" -> "练习记录"; else -> "资料库" }, style = MaterialTheme.typography.titleLarge)
                        }
                    }
                }
                when (tab) {
                    "reading" -> {
                        items(visible, key = { it.id }) { item ->
                            Card(modifier = Modifier.fillMaxWidth().clickable { selected = item.id }) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(item.title, style = MaterialTheme.typography.titleMedium)
                                    Text("${item.section} · ${item.statusLabel}", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                        if (current != null && visible.isEmpty()) item { Text("没有匹配资料。") }
                    }
                    "practice" -> {
                        items(practices, key = { it.id }) { item ->
                            Card(modifier = Modifier.fillMaxWidth().testTag("practice-${item.id}").clickable {
                                current?.let { openPractice(it.releaseNumber, item.id) }
                            }) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(item.title, style = MaterialTheme.typography.titleMedium)
                                    Text("${item.domain} · 难度 ${item.difficulty}/5", style = MaterialTheme.typography.bodySmall)
                                }
                            }
                        }
                        if (current != null && practices.isEmpty()) item { Text("没有匹配练习。") }
                    }
                    "history" -> {
                        if (historyLoading) item { Text("正在读取记录…") }
                        else if (historyNotice.isNotBlank()) item { Text(historyNotice) }
                        else {
                            items(history, key = { "${it.key.releaseNumber}:${it.key.exerciseId}" }) { attempt ->
                                Card(Modifier.fillMaxWidth().testTag("history-${attempt.key.releaseNumber}-${attempt.key.exerciseId}").clickable {
                                    openPractice(attempt.key.releaseNumber, attempt.key.exerciseId)
                                }) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(attempt.title, style = MaterialTheme.typography.titleMedium)
                                        Text("版本 ${attempt.key.releaseNumber} · 修订 ${attempt.key.revision}", style = MaterialTheme.typography.bodySmall)
                                        Text(if (attempt.solutionSeen) "已阅读参考解答" else "已保存初答")
                                    }
                                }
                            }
                            if (current != null && history.isEmpty()) item { Text("还没有练习记录。") }
                        }
                    }
                }
                item { Text("资料和历史版本保存在应用本地。", Modifier.padding(vertical = 20.dp), style = MaterialTheme.typography.bodySmall) }
            }
        }
    }
}
