package com.physicsmap.app.data.content

/** Runtime mirror of content/schema/structured_block_v1.json. CI verifies exact parity. */
object ContentBlockVocabulary {
    const val SUMMARY = "SUMMARY"
    const val DEFINITION = "DEFINITION"
    const val INTUITION = "INTUITION"
    const val FORMULA = "FORMULA"
    const val SYMBOLS = "SYMBOLS"
    const val UNITS = "UNITS"
    const val ASSUMPTIONS = "ASSUMPTIONS"
    const val REPRESENTATION = "REPRESENTATION"
    const val DERIVATION = "DERIVATION"
    const val EXAMPLE = "EXAMPLE"
    const val MISCONCEPTION = "MISCONCEPTION"
    const val LIMIT = "LIMIT"
    const val EXPERIMENT = "EXPERIMENT"
    const val APPLICATION = "APPLICATION"
    const val HISTORY = "HISTORY"
    const val FRONTIER = "FRONTIER"
    const val RELATED = "RELATED"
    const val REVIEW_PROMPT = "REVIEW_PROMPT"
    const val FIGURE = "FIGURE"

    val canonicalTypes: Set<String> = setOf(
        SUMMARY, DEFINITION, INTUITION, FORMULA, SYMBOLS, UNITS, ASSUMPTIONS,
        REPRESENTATION, DERIVATION, EXAMPLE, MISCONCEPTION, LIMIT, EXPERIMENT,
        APPLICATION, HISTORY, FRONTIER, RELATED, REVIEW_PROMPT, FIGURE
    )

    val textTypes: Set<String> = setOf(
        SUMMARY, DEFINITION, INTUITION, ASSUMPTIONS, REPRESENTATION, DERIVATION,
        EXAMPLE, MISCONCEPTION, LIMIT, EXPERIMENT, APPLICATION, HISTORY, FRONTIER, RELATED
    )
}

object ContentPackImportMode {
    const val REPLACE = "replace"
    const val OVERLAY = "overlay"
    val supported = setOf(REPLACE, OVERLAY)
}
