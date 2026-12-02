package org.studyworkbench.app.content

enum class StoreIssue { DIFFERENT_COLLECTION, RELEASE_CONFLICT, OLDER_RELEASE, REVISION_CONFLICT, REVISION_REGRESSION, PARTITION_CONFLICT, DAMAGED_STORE }
class StoreRejected(val issue: StoreIssue) : IllegalStateException(issue.name)

enum class InstallStatus { INSTALLED, ALREADY_ACTIVE, ALREADY_ARCHIVED }

data class ReleaseIndex(val collectionId: String, val number: Int, val digest: String, val size: Int)

object ReleasePolicy {
    // A single library is intentional in v1; a different collection never replaces it silently.
    fun decide(incoming: ContentPackage, existing: List<ReleaseIndex>, active: Int?): InstallStatus {
        if (existing.any { it.collectionId != incoming.collectionId })
            throw StoreRejected(StoreIssue.DIFFERENT_COLLECTION)
        if (existing.isEmpty() && active != null ||
            existing.isNotEmpty() && (active == null || active != existing.maxOf { it.number }))
            throw StoreRejected(StoreIssue.DAMAGED_STORE)
        val same = existing.firstOrNull { it.number == incoming.releaseNumber }
        if (same != null) {
            if (same.digest != incoming.payloadSha256) throw StoreRejected(StoreIssue.RELEASE_CONFLICT)
            return if (same.number == active) InstallStatus.ALREADY_ACTIVE else InstallStatus.ALREADY_ARCHIVED
        }
        if (active != null && incoming.releaseNumber < active)
            throw StoreRejected(StoreIssue.OLDER_RELEASE)
        return InstallStatus.INSTALLED
    }

    // Inspect every retained release, including entries absent from the immediately preceding release.
    fun validateAgainst(incoming: ContentPackage, previous: ContentPackage) {
        if (incoming.collectionId != previous.collectionId)
            throw StoreRejected(StoreIssue.DIFFERENT_COLLECTION)
        val docs = incoming.documents.associateBy { it.id }
        val exercises = incoming.exercises.associateBy { it.id }
        val families = incoming.exercises.associate { it.familyId to it.partition }
        for (old in previous.documents) {
            val current = docs[old.id] ?: continue
            if (current.revision < old.revision) throw StoreRejected(StoreIssue.REVISION_REGRESSION)
            if (current.revision == old.revision && current != old)
                throw StoreRejected(StoreIssue.REVISION_CONFLICT)
        }
        for (old in previous.exercises) {
            val familyPartition = families[old.familyId]
            if (familyPartition != null && familyPartition != old.partition)
                throw StoreRejected(StoreIssue.PARTITION_CONFLICT)
            val current = exercises[old.id] ?: continue
            if (current.partition != old.partition || current.familyId != old.familyId)
                throw StoreRejected(StoreIssue.PARTITION_CONFLICT)
            if (current.revision < old.revision) throw StoreRejected(StoreIssue.REVISION_REGRESSION)
            if (current.revision == old.revision && current != old)
                throw StoreRejected(StoreIssue.REVISION_CONFLICT)
        }
    }
}
