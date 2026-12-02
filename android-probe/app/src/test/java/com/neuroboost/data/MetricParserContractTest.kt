package com.neuroboost.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MetricParserContractTest {
    @Test fun blankAndNullInputHaveNoFacts() {
        assertTrue(MetricParser.parse(null).isEmpty())
        assertTrue(MetricParser.parse("  ,  ,").isEmpty())
    }

    @Test fun valuesPreserveEmbeddedEqualsAndTrimOuterWhitespace() {
        assertEquals(mapOf("field" to "a=b=c", "other" to "7"),
            MetricParser.parse(" field = a=b=c , other = 7 "))
    }

    @Test fun emptyKeyIsIgnoredAndLegacyFlagRemainsPresent() {
        assertEquals(mapOf("flag" to "", "empty" to ""),
            MetricParser.parse("=ignored,flag,empty=,,"))
    }

    @Test fun duplicateKeyUsesDocumentedLastWriteSemantics() {
        assertEquals(mapOf("field" to "new"),
            MetricParser.parse("field=old,field=new"))
    }
}
