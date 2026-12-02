import com.neuroboost.data.StableLatestByKey
import kotlin.random.Random

private data class Record(val key: String, val timestamp: Long, val id: Long)
fun main() {
    val order = StableLatestByKey.newestFirst(Record::timestamp, Record::id)
    val records = listOf(
        Record("a", Long.MIN_VALUE, Long.MAX_VALUE),
        Record("a", 0L, Long.MAX_VALUE),
        Record("a", Long.MAX_VALUE, Long.MIN_VALUE),
        Record("a", Long.MAX_VALUE, Long.MAX_VALUE),
        Record("b", 12L, 1L),
        Record("b", 12L, 2L),
        Record("b", 11L, 500L),
        Record("c", Long.MIN_VALUE, 0L)
    )
    val expected = mapOf("a" to records[3], "b" to records[5], "c" to records[7])
    check(StableLatestByKey.select(emptyList<Record>(), Record::key, order).isEmpty())
    val random = Random(2026)
    repeat(256) {
        val shuffled = records.shuffled(random)
        check(StableLatestByKey.select(shuffled, Record::key, order) == expected)
        val incremental = mutableMapOf<String, Record>()
        val prefix = mutableListOf<Record>()
        for (record in shuffled) {
            prefix += record
            StableLatestByKey.retainLatest(incremental, record.key, record, order)
            val oracle = prefix.groupBy { it.key }.mapValues { (_, items) ->
                items.maxWith(compareBy<Record> { it.timestamp }.thenBy { it.id })
            }
            check(incremental == oracle)
        }
    }
    println("CHRONOLOGY_CONTRACT_PASS 256 permutations; 2048 incremental prefixes; empty; Long extremes")
}
