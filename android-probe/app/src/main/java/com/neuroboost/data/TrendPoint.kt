package com.neuroboost.data

data class TrendPoint(
    val timestamp: Long,
    val value: Double?,
    val label: String,
    val breakBefore: Boolean = false
)
