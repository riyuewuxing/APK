package com.physicsmap.app.data.content

import com.physicsmap.app.domain.model.KnowledgeContentBlock
import com.physicsmap.app.domain.model.ReaderBlock
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/**
 * Decodes the canonical Structured Block contract consumed by all readers.
 *
 * Historical format strings are intentionally not a rendering protocol anymore. If an old row is
 * encountered during an upgrade window it is treated as plain text until canonical bootstrap
 * replaces it; no legacy parser or HTML path survives in the Reader model.
 */
object ReaderBlockDecoder {
    private val json = Json { ignoreUnknownKeys = true }

    fun decode(blocks: List<KnowledgeContentBlock>): List<ReaderBlock> =
        blocks.sortedBy { it.sequenceOrder }.map(::decodeOne)

    private fun decodeOne(block: KnowledgeContentBlock): ReaderBlock {
        if (block.schemaVersion != 1) return unknown(block, "unsupported schema")
        return when (block.type.uppercase()) {
            ContentBlockVocabulary.FIGURE -> decodeFigure(block)
            ContentBlockVocabulary.FORMULA -> decodeFormula(block)
            ContentBlockVocabulary.SYMBOLS -> decodeSymbols(block)
            ContentBlockVocabulary.UNITS -> decodeUnits(block)
            ContentBlockVocabulary.REVIEW_PROMPT -> decodeReviewPrompt(block)
            in ContentBlockVocabulary.textTypes -> decodeText(block)
            else -> unknown(block, "unknown type")
        }
    }

    private fun decodeFigure(block: KnowledgeContentBlock): ReaderBlock {
        val dto = runCatching { json.decodeFromString<FigurePayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid figure payload")
        if (dto.title.isBlank() || dto.caption.isBlank() || dto.altText.isBlank()) {
            return unknown(block, "blank figure metadata")
        }
        if (dto.aspectRatio != null && (!dto.aspectRatio.isFinite() || dto.aspectRatio <= 0.0)) {
            return unknown(block, "invalid figure aspect ratio")
        }
        if (!FigureSvgSafety.isSafe(dto.svg)) return unknown(block, "unsafe or invalid SVG")
        return ReaderBlock.Figure(
            id = block.id,
            svg = dto.svg,
            title = dto.title,
            caption = dto.caption,
            altText = dto.altText,
            aspectRatio = dto.aspectRatio?.toFloat()
        )
    }

    private fun decodeText(block: KnowledgeContentBlock): ReaderBlock {
        val kind = runCatching { ReaderBlock.Kind.valueOf(block.type.uppercase()) }.getOrNull()
            ?: return unknown(block, "unknown text type")
        val dto = runCatching { json.decodeFromString<TextPayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid text payload")
        if (dto.text.isBlank()) return unknown(block, "blank text payload")
        return ReaderBlock.Text(block.id, kind, dto.text, textFormat(dto.format), dto.title)
    }

    private fun decodeFormula(block: KnowledgeContentBlock): ReaderBlock {
        val dto = runCatching { json.decodeFromString<FormulaPayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid formula payload")
        if (dto.latex.isBlank()) return unknown(block, "blank formula")
        return ReaderBlock.Formula(block.id, dto.latex, dto.title, dto.explanation)
    }

    private fun decodeSymbols(block: KnowledgeContentBlock): ReaderBlock {
        val dto = runCatching { json.decodeFromString<SymbolsPayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid symbols payload")
        if (dto.items.isEmpty()) return unknown(block, "empty symbols payload")
        return ReaderBlock.Symbols(
            block.id,
            dto.items.map { ReaderBlock.SymbolItem(it.symbol, it.meaning, it.unit, it.dimension) },
            dto.title
        )
    }

    private fun decodeUnits(block: KnowledgeContentBlock): ReaderBlock {
        val dto = runCatching { json.decodeFromString<UnitsPayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid units payload")
        if (dto.items.isEmpty()) return unknown(block, "empty units payload")
        return ReaderBlock.Units(
            block.id,
            dto.items.map { ReaderBlock.UnitItem(it.quantity, it.unit, it.symbol, it.dimension) },
            dto.title
        )
    }

    private fun decodeReviewPrompt(block: KnowledgeContentBlock): ReaderBlock {
        val dto = runCatching { json.decodeFromString<ReviewPromptPayload>(block.payloadJson) }.getOrNull()
            ?: return unknown(block, "invalid review prompt payload")
        if (dto.prompt.isBlank() || dto.answer.isBlank()) return unknown(block, "blank review prompt payload")
        return ReaderBlock.ReviewPrompt(
            id = block.id,
            prompt = dto.prompt,
            answer = dto.answer,
            answerFormat = textFormat(dto.answerFormat),
            formulaLatex = dto.formulaLatex
        )
    }

    private fun textFormat(raw: String?): ReaderBlock.TextFormat = when (raw?.lowercase()) {
        "markdown", "md" -> ReaderBlock.TextFormat.MARKDOWN
        else -> ReaderBlock.TextFormat.PLAIN
    }

    private fun unknown(block: KnowledgeContentBlock, reason: String) = ReaderBlock.Unknown(
        id = block.id,
        originalType = block.type,
        payloadJson = block.payloadJson,
        reason = reason
    )

    @Serializable private data class TextPayload(val text: String, val format: String? = null, val title: String? = null)
    @Serializable private data class FormulaPayload(val latex: String, val title: String? = null, val explanation: String? = null)
    @Serializable private data class FigurePayload(
        val svg: String,
        val title: String,
        val caption: String,
        @SerialName("alt_text") val altText: String,
        @SerialName("aspect_ratio") val aspectRatio: Double? = null
    )
    @Serializable private data class SymbolDto(val symbol: String, val meaning: String, val unit: String? = null, val dimension: String? = null)
    @Serializable private data class SymbolsPayload(val items: List<SymbolDto> = emptyList(), val title: String? = null)
    @Serializable private data class UnitDto(val quantity: String, val unit: String, val symbol: String? = null, val dimension: String)
    @Serializable private data class UnitsPayload(val items: List<UnitDto> = emptyList(), val title: String? = null)
    @Serializable private data class ReviewPromptPayload(
        val prompt: String,
        val answer: String,
        @SerialName("answer_format") val answerFormat: String? = null,
        @SerialName("formula_latex") val formulaLatex: String? = null
    )
}
