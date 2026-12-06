package com.neuroboost.ui.components

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import org.junit.Assert.*
import org.junit.Test

class SafeImageImportTest {
    @Test fun exactByteLimitAndContentPreserved() {
        val input = ByteArray(32768) { it.toByte() }
        val out = ByteArrayOutputStream()
        copyBoundedImage(ByteArrayInputStream(input), out, input.size.toLong())
        assertArrayEquals(input, out.toByteArray())
    }
    @Test fun rejectsOversizedAndEmptyInput() {
        for (input in listOf(byteArrayOf(), ByteArray(101))) {
            try {
                copyBoundedImage(ByteArrayInputStream(input), ByteArrayOutputStream(), 100)
                fail("Expected IOException")
            } catch (_: IOException) {}
        }
    }
    @Test fun boundsLongThinAndHugeImages() {
        assertEquals(1, boundedImageSampleSize(100, 100, 300, 300))
        assertEquals(8, boundedImageSampleSize(4096, 4096, 800, 800))
        assertEquals(64, boundedImageSampleSize(20000, 30, 400, 300))
        assertEquals(8, boundedImageSampleSize(30, 4096, 800, 600))
    }
}
