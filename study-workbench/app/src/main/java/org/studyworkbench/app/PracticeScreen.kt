package org.studyworkbench.app

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.studyworkbench.app.content.*

internal fun practiceMessage(e: Exception): String = when ((e as? PracticeRejected)?.issue) {
    PracticeIssue.INVALID_ANSWER -> "请填写有效的初答，不能超过12000字。"
    PracticeIssue.ALREADY_SUBMITTED -> "初答已保存，不可覆盖。重新打开可查看。"
    PracticeIssue.INVALID_REFERENCE -> "题目版本不可用。"
    PracticeIssue.INITIAL_REQUIRED -> "请先保存独立初答。"
    PracticeIssue.ASSESSMENT_LOCKED -> "该题不属于当前练习范围。"
    PracticeIssue.ARCHIVED -> "旧版本仅供历史回顾。"
    PracticeIssue.SOLUTION_REQUIRED -> "请先阅读参考解答。"
    PracticeIssue.INVALID_REVIEW -> "请写下有效复盘，检查文本长度。"
    PracticeIssue.REVIEW_ALREADY_SAVED -> "本次复盘已保存，不可覆盖。"
    null -> "无法读取或保存练习记录，请重试。"
}

@Composable
internal fun PracticeScreen(
    packageId: String, release: Int, exercise: Exercise, archived: Boolean,
    modifier: Modifier = Modifier, onBack: () -> Unit
) {
    val context = LocalContext.current.applicationContext
    val key = remember(packageId, release, exercise.id, exercise.revision) {
        PracticeKey(packageId, release, exercise.id, exercise.revision)
    }
    val scope = rememberCoroutineScope()
    var attempt by remember(key) { mutableStateOf<PracticeAttempt?>(null) }
    var loaded by remember(key) { mutableStateOf(false) }
    var busy by remember(key) { mutableStateOf(false) }
    var notice by remember(key) { mutableStateOf("") }
    var draft by rememberSaveable(packageId, release, exercise.id, exercise.revision) { mutableStateOf("") }
    var revisedDraft by rememberSaveable(packageId, release, exercise.id, exercise.revision) { mutableStateOf("") }
    var reflectionDraft by rememberSaveable(packageId, release, exercise.id, exercise.revision) { mutableStateOf("") }
    var outcomeName by rememberSaveable(packageId, release, exercise.id, exercise.revision) { mutableStateOf<String?>(null) }
    val scroll = rememberScrollState()
    suspend fun refresh() {
        attempt = withContext(Dispatchers.IO) { ContentStore(context).use { it.attempt(key) } }
        loaded = true
        if (attempt != null) draft = ""
        if (attempt?.review != null) { revisedDraft = ""; reflectionDraft = ""; outcomeName = null }
    }
    LaunchedEffect(key) {
        try { refresh() }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { notice = practiceMessage(e) }
    }
    fun act(action: (ContentStore) -> PracticeAttempt) {
        if (busy || !loaded) return
        busy = true
        notice = ""
        scope.launch {
            try {
                attempt = withContext(Dispatchers.IO) { ContentStore(context).use(action) }
                draft = ""
                if (attempt?.review != null) { revisedDraft = ""; reflectionDraft = ""; outcomeName = null }
            } catch (e: CancellationException) { throw e }
            catch (e: Exception) {
                notice = practiceMessage(e)
                // A previous asynchronous commit may have succeeded; read durable state before another submission.
                try { refresh() } catch (cancel: CancellationException) { throw cancel } catch (_: Exception) { loaded = false }
            } finally { busy = false }
        }
    }
    BackHandler { if (!busy) onBack() }
    Column(modifier.verticalScroll(scroll).padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedButton(enabled = !busy, onClick = onBack) { Text("返回") }
        Text(exercise.title, style = MaterialTheme.typography.headlineMedium)
        Text("资料版本 $release · 题目修订 ${exercise.revision}", style = MaterialTheme.typography.labelMedium)
        SelectionContainer { Text(exercise.prompt, style = MaterialTheme.typography.bodyLarge) }
        if (notice.isNotBlank()) Text(notice, color = MaterialTheme.colorScheme.error)
        if (!loaded) Text(if (notice.isBlank()) "正在读取练习记录…" else "请返回后重新打开。")
        if (loaded && attempt == null && !archived) {
            Text("先独立完成问题，再查看提示和参考解答。")
            OutlinedTextField(
                value = draft, onValueChange = { if (it.length <= PracticeAttempt.MAX_ANSWER_CHARS) draft = it },
                modifier = Modifier.fillMaxWidth().testTag("initial-answer"), minLines = 4,
                label = { Text("你的初答") }, enabled = !busy,
                supportingText = { Text("${draft.length}/${PracticeAttempt.MAX_ANSWER_CHARS}") }
            )
            Button(enabled = !busy && draft.isNotBlank(), onClick = { val answer = draft; act { it.submit(key, answer) } },
                modifier = Modifier.testTag("submit-initial")) { Text("保存初答") }
        }
        val saved = attempt
        if (saved != null) {
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("已保存的初答", style = MaterialTheme.typography.titleMedium)
                    SelectionContainer { Text(saved.initialAnswer, Modifier.testTag("saved-answer")) }
                }
            }
            if (saved.hintsSeen > 0) {
                Text("已查看提示", style = MaterialTheme.typography.titleMedium)
                exercise.hints.take(saved.hintsSeen).forEachIndexed { i, hint ->
                    SelectionContainer { Text("${i+1}. $hint", Modifier.testTag("hint-$i")) }
                }
            }
            if (!saved.solutionSeen) {
                if (saved.hintsSeen < exercise.hints.size)
                    OutlinedButton(enabled = !busy, onClick = { act { it.revealHint(key) } },
                        modifier = Modifier.testTag("reveal-hint")) { Text("下一条提示") }
                Button(enabled = !busy, onClick = { act { it.revealSolution(key) } },
                    modifier = Modifier.testTag("reveal-solution")) { Text("查看完整解答") }
            } else {
                // Data order is preserved. No content-specific category or terminology in the shell.
                Text("参考解答", style = MaterialTheme.typography.titleLarge, modifier = Modifier.testTag("solution-heading"))
                SelectionContainer { Text(exercise.solution.explanation, Modifier.testTag("solution-explanation"), style = MaterialTheme.typography.bodyLarge) }
                Text("结果", style = MaterialTheme.typography.titleMedium)
                SelectionContainer { Text(exercise.solution.result, Modifier.testTag("solution-result")) }
                Text("自我核对", style = MaterialTheme.typography.titleMedium)
                exercise.solution.criteria.forEach { SelectionContainer { Text("• $it") } }
                exercise.solution.alternatives.forEach { other ->
                    Text(other.title, style = MaterialTheme.typography.titleMedium)
                    SelectionContainer { Text("${other.conditions}\n${other.explanation}") }
                }
                if (exercise.solution.pitfalls.isNotEmpty()) {
                    Text("常见误区", style = MaterialTheme.typography.titleMedium)
                    exercise.solution.pitfalls.forEach { SelectionContainer { Text("• $it") } }
                }
                Text("来源 · ${exercise.source}", style = MaterialTheme.typography.bodySmall)
                Text("复盘与修订", style = MaterialTheme.typography.titleLarge)
                val review = saved.review
                if (review == null) {
                    Text("保留原始初答。根据实际求解和参考解答，记录你的修订或仍未解决之处。以下为自我记录，不是自动评分。")
                    ReviewOutcome.entries.forEach { option ->
                        val label = when (option) {
                            ReviewOutcome.COMPLETE -> "我认为已完成所求"
                            ReviewOutcome.PARTIAL -> "我认为部分完成"
                            ReviewOutcome.UNRESOLVED -> "我认为尚未完成"
                        }
                        OutlinedButton(enabled = !busy, onClick = { outcomeName = option.name },
                            modifier = Modifier.fillMaxWidth().testTag("review-outcome-${option.name}")) {
                            Text(if (outcomeName == option.name) "✓ $label" else label)
                        }
                    }
                    OutlinedTextField(value = revisedDraft,
                        onValueChange = { if (it.length <= PracticeAttempt.MAX_ANSWER_CHARS) revisedDraft = it },
                        modifier = Modifier.fillMaxWidth().testTag("revised-answer"), minLines = 3,
                        label = { Text("修订解答（若无改动可留空）") }, enabled = !busy)
                    OutlinedTextField(value = reflectionDraft,
                        onValueChange = { if (it.length <= PracticeReview.MAX_REFLECTION_CHARS) reflectionDraft = it },
                        modifier = Modifier.fillMaxWidth().testTag("reflection-answer"), minLines = 3,
                        label = { Text("具体复盘：为什么成立、哪里需要修改") }, enabled = !busy)
                    Text("保存本次复盘后保留为历史记录，不覆盖初答。", style = MaterialTheme.typography.bodySmall)
                    Button(enabled = !busy && outcomeName != null && reflectionDraft.isNotBlank(),
                        modifier = Modifier.testTag("save-review"), onClick = {
                            val outcome = ReviewOutcome.valueOf(outcomeName ?: return@Button)
                            val revised = revisedDraft
                            val reflection = reflectionDraft
                            act { it.saveReview(key, outcome, revised, reflection) }
                        }) { Text("保存复盘") }
                } else {
                    Text(when(review.outcome) {
                        ReviewOutcome.COMPLETE -> "自评：已完成所求"
                        ReviewOutcome.PARTIAL -> "自评：部分完成"
                        ReviewOutcome.UNRESOLVED -> "自评：尚未完成"
                    }, modifier = Modifier.testTag("saved-review-outcome"))
                    if (review.revisedAnswer.isNotBlank()) {
                        Text("修订解答", style = MaterialTheme.typography.titleMedium)
                        SelectionContainer { Text(review.revisedAnswer, Modifier.testTag("saved-revised-answer")) }
                    }
                    Text("复盘记录", style = MaterialTheme.typography.titleMedium)
                    SelectionContainer { Text(review.reflection, Modifier.testTag("saved-reflection")) }
                }
            }
        }
    }
}
