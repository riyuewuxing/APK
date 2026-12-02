import com.neuroboost.data.DailyTaskIdentity

fun main() {
    val invalid = listOf("0", "01", "-1", "bad", "")
    for (suffix in invalid) {
        val id = "daily_20260810_slot_$suffix"
        check(!DailyTaskIdentity.isStructurallyValid(id))
        check(!DailyTaskIdentity.isValidForDate(id, "2026-08-10"))
        check(!DailyTaskIdentity.isValidForDate(id, "2026-08-11"))
    }
    println("IDENTITY_CASE malformed_slots PASS")
    check(DailyTaskIdentity.create("2026-08-11", 1) == "daily_20260811_slot_1")
    check(DailyTaskIdentity.isValidForDate("daily_20260811_slot_1", "2026-08-11"))
    check(!DailyTaskIdentity.isValidForDate("daily_20260811_slot_1", "2026-08-10"))
    println("IDENTITY_CASE canonical_date_binding PASS")
    for (id in listOf("daily_v2_1", "legacy-42", "v4.opaque_1")) {
        check(DailyTaskIdentity.isStructurallyValid(id))
        check(DailyTaskIdentity.isValidForDate(id, "2026-08-11"))
    }
    println("IDENTITY_CASE legacy_compatible PASS")
    for (id in listOf("daily_20260811_slot_1&level=10", "x/y", "x y", "x%20y", "")) {
        check(!DailyTaskIdentity.isStructurallyValid(id))
    }
    check(!DailyTaskIdentity.isValidForDate("daily_20261399_slot_3", "2026-13-99"))
    println("IDENTITY_CASE malformed_route_and_date PASS")
    println("IDENTITY_CONTRACT_RESULT 4 cases")
}
