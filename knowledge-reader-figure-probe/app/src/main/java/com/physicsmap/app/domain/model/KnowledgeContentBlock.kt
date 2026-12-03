package com.physicsmap.app.domain.model

data class KnowledgeContentBlock(
    val id: String,
    val conceptId: String,
    val type: String,
    val sequenceOrder: Int,
    val payloadJson: String,
    val schemaVersion: Int
)
