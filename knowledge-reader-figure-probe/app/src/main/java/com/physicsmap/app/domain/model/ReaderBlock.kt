package com.physicsmap.app.domain.model

sealed interface ReaderBlock {
    val id: String

    data class Text(
        override val id: String,
        val kind: Kind,
        val text: String,
        val format: TextFormat = TextFormat.PLAIN,
        val title: String? = null
    ) : ReaderBlock

    data class Formula(
        override val id: String,
        val latex: String,
        val title: String? = null,
        val explanation: String? = null
    ) : ReaderBlock

    data class Figure(
        override val id: String,
        val svg: String,
        val title: String,
        val caption: String,
        val altText: String,
        val aspectRatio: Float? = null
    ) : ReaderBlock

    data class Symbols(
        override val id: String,
        val items: List<SymbolItem>,
        val title: String? = null
    ) : ReaderBlock

    data class Units(
        override val id: String,
        val items: List<UnitItem>,
        val title: String? = null
    ) : ReaderBlock

    data class ReviewPrompt(
        override val id: String,
        val prompt: String,
        val answer: String,
        val answerFormat: TextFormat = TextFormat.PLAIN,
        val formulaLatex: String? = null
    ) : ReaderBlock

    data class Unknown(
        override val id: String,
        val originalType: String,
        val payloadJson: String,
        val reason: String
    ) : ReaderBlock

    data class SymbolItem(
        val symbol: String,
        val meaning: String,
        val unit: String? = null,
        val dimension: String? = null
    )

    data class UnitItem(
        val quantity: String,
        val unit: String,
        val symbol: String? = null,
        val dimension: String
    )

    enum class Kind {
        SUMMARY,
        DEFINITION,
        INTUITION,
        ASSUMPTIONS,
        REPRESENTATION,
        DERIVATION,
        EXAMPLE,
        MISCONCEPTION,
        LIMIT,
        EXPERIMENT,
        APPLICATION,
        HISTORY,
        FRONTIER,
        RELATED
    }

    enum class TextFormat {
        PLAIN,
        MARKDOWN
    }
}
