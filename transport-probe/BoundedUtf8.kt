package com.neuroboost.data

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CodingErrorAction

/** Generic bounded UTF-8 transport. Never consumes an unbounded input before checking its size. */
object BoundedUtf8 {
    fun read(input: InputStream, maximumBytes: Int): String {
        require(maximumBytes > 0)
        val output = ByteArrayOutputStream(minOf(8192, maximumBytes))
        val buffer = ByteArray(8192)
        var total = 0
        while (true) {
            val requested = minOf(buffer.size.toLong(), maximumBytes.toLong() - total + 1).toInt()
            val count = input.read(buffer, 0, requested)
            if (count < 0) break
            if (count == 0) {
                val byte = input.read()
                if (byte < 0) break
                require(total < maximumBytes) { "Input exceeds size limit" }
                output.write(byte)
                total++
            } else {
                require(count <= maximumBytes - total) { "Input exceeds size limit" }
                output.write(buffer, 0, count)
                total += count
            }
        }
        return Charsets.UTF_8.newDecoder()
            .onMalformedInput(CodingErrorAction.REPORT)
            .onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(output.toByteArray())).toString()
    }

    fun canonicalLong(value: String): Long {
        require(value.length <= 20)
        val parsed = value.toLongOrNull() ?: error("Invalid decimal integer")
        require(parsed.toString() == value) { "Noncanonical decimal integer" }
        return parsed
    }
}
