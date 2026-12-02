package com.neuroboost.data

/** Generic stable selection for persisted records with an ordered timestamp and identity. */
object StableLatestByKey {
    fun <T> newestFirst(timestamp: (T) -> Long, identity: (T) -> Long): Comparator<T> =
        compareByDescending(timestamp).thenByDescending(identity)

    fun <K, T : Any> retainLatest(
        latest: MutableMap<K, T>,
        key: K,
        candidate: T,
        newestFirst: Comparator<T>
    ) {
        val current = latest[key]
        if (current == null || newestFirst.compare(candidate, current) < 0) {
            latest[key] = candidate
        }
    }

    fun <K, T : Any> select(
        items: Iterable<T>,
        key: (T) -> K,
        newestFirst: Comparator<T>
    ): Map<K, T> {
        val latest = mutableMapOf<K, T>()
        items.forEach { retainLatest(latest, key(it), it, newestFirst) }
        return latest.toMap()
    }
}
