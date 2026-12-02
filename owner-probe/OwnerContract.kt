package fixture

import com.neuroboost.data.DailyTaskIdentity
import com.neuroboost.data.repository.GameRepository

fun main() {
    val r = GameRepository()
    val first = DailyTaskIdentity.create("2026-12-02", 1)
    val second = DailyTaskIdentity.create("2026-12-02", 2)
    r.prepareSessionForTask(first, "owner-a")
    val gen = r.beginMeasurementLaunch()
    r.markActiveSessionInterrupted(" backgrounded ")
    r.prepareSessionForTask(first, "owner-a")
    r.markActiveSessionInterrupted("interrupted")
    val completed = r.freezeMeasurementLaunch(gen)
    check(!completed.staleAtCompletion && completed.isActive)
    check(completed.prescribedTaskId == first && completed.navigationOwner == "owner-a")
    check(completed.invalidConditions == setOf("backgrounded", "interrupted"))
    check(r.freezeMeasurementLaunch(gen).staleAtCompletion)
    val retry = r.beginMeasurementLaunch()
    val retried = r.freezeMeasurementLaunch(retry)
    check(!retried.staleAtCompletion && retried.prescribedTaskId == first && retried.invalidConditions.isEmpty())
    check(completed.invalidConditions.size == 2)
    println("OWNER_CASE same-owner-reentry-and-retry PASS")

    val old = r.beginMeasurementLaunch()
    r.prepareSessionForTask(second, "owner-b")
    val current = r.beginMeasurementLaunch()
    val stale = r.freezeMeasurementLaunch(old)
    check(stale.staleAtCompletion && stale.prescribedTaskId == null && !stale.isActive)
    val valid = r.freezeMeasurementLaunch(current)
    check(!valid.staleAtCompletion && valid.prescribedTaskId == second)
    println("OWNER_CASE stale-attempt-isolation PASS")

    r.prepareSessionForTask(first, "owner-c")
    val beforeClear = r.beginMeasurementLaunch()
    r.clearPreparedSession()
    r.markActiveSessionInterrupted("backgrounded")
    check(r.freezeMeasurementLaunch(beforeClear).staleAtCompletion)
    r.prepareSessionForTask("bad&key=7", "owner-d")
    val free = r.freezeMeasurementLaunch(r.beginMeasurementLaunch())
    check(free.isActive && free.prescribedTaskId == null && free.invalidConditions.isEmpty())
    println("OWNER_CASE clear-and-malformed-identity PASS")

    check(DailyTaskIdentity.isValidForDate(first, "2026-12-02"))
    check(!DailyTaskIdentity.isValidForDate(first, "2026-12-03"))
    check(!DailyTaskIdentity.isStructurallyValid("id?level=3"))
    check(runCatching { DailyTaskIdentity.create("2026-02-30", 1) }.isFailure)
    println("OWNER_CASE canonical-date-validation PASS")
    println("OWNER_CONTRACT_RESULT 4 cases")
}
