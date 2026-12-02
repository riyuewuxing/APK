package com.neuroboost.data

object MetricParser {
    /**
     * Safely parse a comma-separated key-value string (e.g., "level=2,errors=2,duration_ms=120000") into a Map.
     * Bad or invalid fragments are skipped and will not cause the entire parsing to fail.
     */
    fun parse(metricsStr: String?): Map<String, String> {
        if (metricsStr.isNullOrBlank()) return emptyMap()
        val result = mutableMapOf<String, String>()
        val fragments = metricsStr.split(",")
        for (fragment in fragments) {
            val trimmed = fragment.trim()
            if (trimmed.isEmpty()) continue
            try {
                if (trimmed.contains("=")) {
                    val parts = trimmed.split("=", limit = 2)
                    if (parts.isNotEmpty()) {
                        val key = parts[0].trim()
                        if (key.isNotEmpty()) {
                            val value = if (parts.size >= 2) parts[1].trim() else ""
                            result[key] = value
                        }
                    }
                } else {
                    // Treat as key with empty value (backwards compatibility)
                    result[trimmed] = ""
                }
            } catch (e: Exception) {
                // Ignore bad fragment and continue parsing others
            }
        }
        return result
    }
}
