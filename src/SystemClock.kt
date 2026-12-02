package android.os

// JVM-only synthetic Android API boundary; not an Android device test.
object SystemClock {
    fun elapsedRealtime(): Long = throw UnsupportedOperationException("JVM fixture")
    fun elapsedRealtimeNanos(): Long = throw UnsupportedOperationException("JVM fixture")
}
