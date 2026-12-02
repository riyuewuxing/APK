package org.studyworkbench.app.content

import org.junit.Assert.*
import org.junit.Test

class ReleasePolicyTest {
    private val doc = Document("d",1,"Title","Sample","Current","Body","Fixture",emptyList())
    private val q = Exercise("q",1,"f","Title","Sample",1,"practice",emptyList(),"Prompt",emptyList(),listOf("d"),"Fixture",
        Solution("Result","Explanation",listOf("Criterion"),emptyList(),emptyList()))
    private val pkg = ContentPackage("sample",1,"v1","Collection",listOf(doc),listOf(q),"a".repeat(64))
    private val index = ReleaseIndex("sample",1,pkg.payloadSha256,100)
    private fun reject(issue: StoreIssue, action: () -> Unit) {
        assertEquals(issue, assertThrows(StoreRejected::class.java) { action() }.issue)
    }
    @Test fun initialAndNew() {
        assertEquals(InstallStatus.INSTALLED,ReleasePolicy.decide(pkg,emptyList(),null))
        assertEquals(InstallStatus.INSTALLED,ReleasePolicy.decide(pkg.copy(releaseNumber=2),listOf(index),1))
    }
    @Test fun sameReleaseIdempotent() {
        assertEquals(InstallStatus.ALREADY_ACTIVE,ReleasePolicy.decide(pkg,listOf(index),1))
        assertEquals(InstallStatus.ALREADY_ARCHIVED,ReleasePolicy.decide(pkg,listOf(index,index.copy(number=2)),2))
    }
    @Test fun sameReleaseConflict() = reject(StoreIssue.RELEASE_CONFLICT) {
        ReleasePolicy.decide(pkg.copy(payloadSha256="b".repeat(64)),listOf(index),1)
    }
    @Test fun differentCollection() = reject(StoreIssue.DIFFERENT_COLLECTION) {
        ReleasePolicy.decide(pkg.copy(collectionId="other"),listOf(index),1)
    }
    @Test fun unknownOlderRelease() = reject(StoreIssue.OLDER_RELEASE) {
        ReleasePolicy.decide(pkg,listOf(index.copy(number=3)),3)
    }
    @Test fun brokenPointer() = reject(StoreIssue.DAMAGED_STORE) {
        ReleasePolicy.decide(pkg,listOf(index),null)
    }
    @Test fun oldPointerNotLatest() = reject(StoreIssue.DAMAGED_STORE) {
        ReleasePolicy.decide(pkg,listOf(index,index.copy(number=2)),1)
    }
    @Test fun documentRevisionConflict() = reject(StoreIssue.REVISION_CONFLICT) {
        ReleasePolicy.validateAgainst(pkg.copy(documents=listOf(doc.copy(body="Changed"))),pkg)
    }
    @Test fun answerRevisionConflict() = reject(StoreIssue.REVISION_CONFLICT) {
        ReleasePolicy.validateAgainst(pkg.copy(exercises=listOf(q.copy(solution=q.solution.copy(result="Changed")))),pkg)
    }
    @Test fun regression() = reject(StoreIssue.REVISION_REGRESSION) {
        ReleasePolicy.validateAgainst(pkg,pkg.copy(exercises=listOf(q.copy(revision=2))))
    }
    @Test fun partitionLeakAcrossIds() = reject(StoreIssue.PARTITION_CONFLICT) {
        ReleasePolicy.validateAgainst(pkg.copy(exercises=listOf(q.copy(id="other",partition="assessment"))),pkg)
    }
    @Test fun partitionLeakAcrossReassignedFamily() = reject(StoreIssue.PARTITION_CONFLICT) {
        ReleasePolicy.validateAgainst(pkg.copy(exercises=listOf(q.copy(revision=2,familyId="other",partition="assessment"))),pkg)
    }
    @Test fun validNewRevision() {
        ReleasePolicy.validateAgainst(pkg.copy(documents=listOf(doc.copy(revision=2,body="New"))),pkg)
    }
}
