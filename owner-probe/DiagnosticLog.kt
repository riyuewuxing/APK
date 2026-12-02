package com.neuroboost.diagnostics

// Fixture sink only; production diagnostic I/O is outside this contract.
object DiagnosticLog {
    @Suppress("UNUSED_PARAMETER")
    fun event(category: String, name: String, fields: Map<String, Any?> = emptyMap()) = Unit
    @Suppress("UNUSED_PARAMETER")
    fun warning(category: String, name: String, fields: Map<String, Any?> = emptyMap()) = Unit
}
