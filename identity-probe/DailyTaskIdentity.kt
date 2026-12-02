package com.neuroboost.data

import java.time.LocalDate

/**
 * Identity contract for daily prescriptions across Room, JSON backup and Navigation.
 *
 * New tasks use `daily_YYYYMMDD_slot_N`. Older backups used other opaque ids, so they
 * remain importable only when they are delimiter-free and URL-safe. Canonical ids also
 * carry their date and are checked against the task row to prevent cross-date identity drift.
 */
object DailyTaskIdentity {
    private val canonicalTaskRegex = Regex("^daily_(\\d{8})_slot_([1-9]\\d*)$")
    private val legacySafeTaskRegex = Regex("^[A-Za-z0-9._~-]{1,120}$")
    // Reserve the canonical namespace even when a slot suffix is malformed.
    private val canonicalNamespaceRegex = Regex("^daily_(\\d{8})_slot_.*$")

    fun create(dateStr: String, slot: Int): String {
        require(isValidDate(dateStr)) { "Invalid task date" }
        require(slot > 0) { "Slot must be positive" }
        return "daily_${dateStr.replace("-", "")}_slot_$slot"
    }

    /**
     * Safe to persist and place in a query argument. This intentionally accepts the
     * historical opaque ids used by V2/V4 backups, but rejects route delimiters such as
     * `&`, `=`, `?`, `/`, `%` and whitespace.
     */
    fun isStructurallyValid(taskId: String): Boolean = legacySafeTaskRegex.matches(taskId) &&
        (!canonicalNamespaceRegex.matches(taskId) || canonicalTaskRegex.matches(taskId))

    fun isCanonical(taskId: String): Boolean = canonicalTaskRegex.matches(taskId)

    fun isValidForDate(taskId: String, dateStr: String): Boolean {
        if (!isValidDate(dateStr) || !isStructurallyValid(taskId)) return false
        val canonicalMatch = canonicalTaskRegex.matchEntire(taskId) ?: return true
        return canonicalMatch.groupValues[1] == dateStr.replace("-", "")
    }

    private fun isValidDate(dateStr: String): Boolean = runCatching {
        LocalDate.parse(dateStr).toString() == dateStr
    }.getOrDefault(false)
}
