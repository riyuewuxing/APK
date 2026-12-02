package com.neuroboost.data.repository

import com.neuroboost.data.DailyTaskIdentity
import com.neuroboost.diagnostics.DiagnosticLog

class GameRepository {

    /**
     * A launch is one domain fact, so its task identity, active state and invalidation
     * evidence must move together. Keeping them in one immutable snapshot prevents a
     * persistence coroutine from observing a mixed state assembled from several volatile
     * fields. `generation` also prevents an old save from clearing a newer launch.
     */
    internal data class SessionLaunchContext(
        val generation: Long = 0L,
        val isActive: Boolean = false,
        val prescribedTaskId: String? = null,
        val invalidConditions: Set<String> = emptySet(),
        val staleAtCompletion: Boolean = false,
        val navigationOwner: String? = null
    )

    private val launchStateLock = Any()

    @Volatile
    private var launchContext = SessionLaunchContext()

    fun prepareSessionForTask(taskId: String?, navigationOwner: String? = null) {
        val structurallyValidTaskId = taskId?.takeIf(DailyTaskIdentity::isStructurallyValid)
        val newContext = synchronized(launchStateLock) {
            if (navigationOwner != null && launchContext.isActive &&
                launchContext.navigationOwner == navigationOwner && launchContext.prescribedTaskId == structurallyValidTaskId
            ) return
            SessionLaunchContext(
                generation = launchContext.generation + 1L,
                isActive = true,
                prescribedTaskId = structurallyValidTaskId,
                navigationOwner = navigationOwner
            ).also { launchContext = it }
        }
        DiagnosticLog.event(
            category = "session",
            name = "launch_prepared",
            fields = mapOf(
                "generation" to newContext.generation,
                "launch_kind" to if (newContext.prescribedTaskId == null) "free" else "prescribed",
                "task_id" to newContext.prescribedTaskId,
                "supplied_task_id" to (taskId != null),
                "supplied_task_id_structurally_valid" to (taskId == null || structurallyValidTaskId != null)
            )
        )
        if (taskId != null && structurallyValidTaskId == null) {
            DiagnosticLog.warning(
                category = "session",
                name = "malformed_task_id_downgraded_to_free_training"
            )
        }
    }

    fun clearPreparedSession() {
        val previous: SessionLaunchContext
        val replacement: SessionLaunchContext
        synchronized(launchStateLock) {
            previous = launchContext
            replacement = SessionLaunchContext(generation = launchContext.generation + 1L)
            launchContext = replacement
        }
        DiagnosticLog.event(
            category = "session",
            name = "launch_cleared",
            fields = mapOf(
                "previous_generation" to previous.generation,
                "previous_active" to previous.isActive,
                "previous_task_id" to previous.prescribedTaskId,
                "previous_invalidation_count" to previous.invalidConditions.size,
                "new_generation" to replacement.generation
            )
        )
    }

    fun markActiveSessionInterrupted(condition: String) {
        val normalizedCondition = condition.trim().take(40)
        if (normalizedCondition.isEmpty()) return

        var changed = false
        var contextSnapshot: SessionLaunchContext? = null
        synchronized(launchStateLock) {
            val current = launchContext
            if (current.isActive) {
                launchContext = current.copy(
                    invalidConditions = current.invalidConditions + normalizedCondition
                )
                contextSnapshot = launchContext
                changed = launchContext.invalidConditions.size != current.invalidConditions.size
            }
        }
        val snapshot = contextSnapshot
        if (snapshot != null) {
            DiagnosticLog.warning(
                category = "session",
                name = "active_session_invalidated",
                fields = mapOf(
                    "generation" to snapshot.generation,
                    "task_id" to snapshot.prescribedTaskId,
                    "condition" to normalizedCondition,
                    "new_condition" to changed,
                    "invalidation_conditions" to snapshot.invalidConditions.sorted().joinToString("|")
                )
            )
        } else {
            DiagnosticLog.event(
                category = "session",
                name = "interruption_ignored_without_active_launch",
                fields = mapOf("condition" to normalizedCondition)
            )
        }
    }

    /**
     * Begin a new measured attempt, independent from a previous attempt or idle UI.
     * Keep navigation's prescription identity but discard pre-start interruption flags.
     */
    internal fun beginMeasurementLaunch(): Long = synchronized(launchStateLock) {
        val current = launchContext
        val attempt = current.copy(generation = current.generation + 1L, invalidConditions = emptySet())
        launchContext = attempt
        attempt.generation
    }

    /**
     * Freeze the completed measurement's launch facts before asynchronous scoring/save.
     * Advance the attempt generation synchronously while preserving the current page's
     * prescription. A retry can complete the same task after an invalid first attempt.
     * Navigation remains the sole owner of switching/clearing the prescription identity.
     * If navigation changed before completion, fail closed and leave the newer launch intact.
     */
    internal fun freezeMeasurementLaunch(expectedGeneration: Long): SessionLaunchContext =
        synchronized(launchStateLock) {
            val current = launchContext
            if (current.generation != expectedGeneration) {
                SessionLaunchContext(generation = expectedGeneration, staleAtCompletion = true)
            } else {
                launchContext = current.copy(generation = current.generation + 1L, invalidConditions = emptySet())
                current
            }
        }

}
