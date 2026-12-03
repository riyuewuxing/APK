package com.physicsmap.app.data.content

import com.physicsmap.app.domain.model.KnowledgeContentBlock
import com.physicsmap.app.domain.model.ReaderBlock
import java.security.MessageDigest
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** An explicit, separately audited reference. This is not a semantic graph edge. */
@Serializable
data class SharedFigureReference(
    @SerialName("source_id") val sourceId: String,
    @SerialName("target_id") val targetId: String,
    @SerialName("target_block_id") val targetBlockId: String,
    @SerialName("svg_sha256") val svgSha256: String,
    @SerialName("source_git_blob") val sourceGitBlob: String,
    @SerialName("target_git_blob") val targetGitBlob: String,
    val note: String
)

@Serializable
private data class SharedFigureManifest(
    @SerialName("schema_version") val schemaVersion: Int,
    val references: List<SharedFigureReference>
)

data class ResolvedSharedFigure(
    val reference: SharedFigureReference,
    val targetTitle: String,
    val figure: ReaderBlock.Figure
)

/**
 * Fail closed on stale or malformed references. Only the canonical target FIGURE payload is used;
 * no duplicated SVG in the index and no fallback to an unrelated figure or graph neighbor.
 */
object SharedFigureReferenceIndex {
    const val ASSET = "shared_figure_references_v1.json"
    private val id = Regex("[A-Za-z0-9_.-]{1,200}")
    private val sha256 = Regex("[0-9a-f]{64}")
    private val blob = Regex("[0-9a-f]{40}")

    fun parse(raw: String): List<SharedFigureReference> {
        require(raw.length <= 4_000_000) { "oversized reference index" }
        val manifest = Json.decodeFromString<SharedFigureManifest>(raw)
        require(manifest.schemaVersion == 1)
        require(manifest.references.size <= 4096)
        val keys = HashSet<Triple<String, String, String>>()
        return manifest.references.onEach { ref ->
            require(id.matches(ref.sourceId) && id.matches(ref.targetId) && ref.sourceId != ref.targetId)
            require(ref.targetBlockId.startsWith(ref.targetId + "/") && ref.targetBlockId.length <= 400)
            require(sha256.matches(ref.svgSha256) && blob.matches(ref.sourceGitBlob) && blob.matches(ref.targetGitBlob))
            require(ref.note.isNotBlank() && ref.note.length <= 500)
            require(keys.add(Triple(ref.sourceId, ref.targetId, ref.targetBlockId))) { "duplicate reference" }
        }
    }

    fun resolve(
        reference: SharedFigureReference,
        actualTargetId: String,
        targetTitle: String,
        blocks: List<KnowledgeContentBlock>
    ): ResolvedSharedFigure? {
        if (actualTargetId != reference.targetId || targetTitle.isBlank()) return null
        val matching = blocks.filter {
            it.id == reference.targetBlockId && it.conceptId == actualTargetId && it.type.uppercase() == "FIGURE"
        }
        if (matching.size != 1) return null
        val figure = ReaderBlockDecoder.decode(matching).singleOrNull() as? ReaderBlock.Figure ?: return null
        if (digest(figure.svg) != reference.svgSha256) return null
        return ResolvedSharedFigure(reference, targetTitle, figure)
    }

    internal fun digest(svg: String): String = MessageDigest.getInstance("SHA-256")
        .digest(svg.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it.toInt() and 0xff) }
}
