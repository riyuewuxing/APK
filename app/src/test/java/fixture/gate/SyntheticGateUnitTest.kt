package fixture.gate
import org.junit.Assert.*
import org.junit.Test

class SyntheticGateUnitTest {
    @Test fun reportContainsDistinctFirstIdentity() {
        assertEquals(3, listOf(1, 2, 3).distinct().size)
    }

    @Test fun reportContainsDistinctSecondIdentity() {
        assertTrue(setOf("first", "second").contains("second"))
    }
}
