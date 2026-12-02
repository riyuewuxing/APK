package fixture.transport

import com.neuroboost.data.BoundedUtf8
import java.io.ByteArrayInputStream
import java.io.InputStream

private inline fun rejected(block: () -> Unit) {
    check(runCatching(block).isFailure)
}

fun main() {
    var byteCases = 0
    for (limit in listOf(1, 2, 3, 7, 32, 8191, 8192, 8193, 16384)) {
        for (size in listOf(0, (limit - 1).coerceAtLeast(0), limit, limit + 1, limit + 5).distinct()) {
            val data = ByteArray(size) { 65 }
            val input = ByteArrayInputStream(data)
            if (size <= limit) {
                check(BoundedUtf8.read(input, limit) == "A".repeat(size))
            } else {
                rejected { BoundedUtf8.read(input, limit) }
                check(input.available() == size - limit - 1)
            }
            byteCases++
        }
    }
    val unicode = "汉字🔬\n"
    val bytes = unicode.toByteArray(Charsets.UTF_8)
    check(BoundedUtf8.read(ByteArrayInputStream(bytes), bytes.size) == unicode)
    rejected { BoundedUtf8.read(ByteArrayInputStream(bytes), bytes.size - 1) }
    for (bad in listOf(
        byteArrayOf(0xc0.toByte(), 0xaf.toByte()),
        byteArrayOf(0xe2.toByte(), 0x82.toByte()),
        byteArrayOf(0xff.toByte()),
        byteArrayOf(0xed.toByte(), 0xa0.toByte(), 0x80.toByte())
    )) rejected { BoundedUtf8.read(ByteArrayInputStream(bad), 32) }
    val stalling = object : InputStream() {
        private var remaining = 5
        override fun read(b: ByteArray, off: Int, len: Int): Int = if (remaining > 0) 0 else -1
        override fun read(): Int = if (remaining-- > 0) 65 else -1
    }
    check(BoundedUtf8.read(stalling, 5) == "AAAAA")
    val numbers = listOf(Long.MIN_VALUE, Long.MAX_VALUE, 0L, -1L, 1L, 9007199254740993L, -9007199254740993L)
    for (n in numbers) check(BoundedUtf8.canonicalLong(n.toString()) == n)
    val invalid = listOf("", "-0", "+1", "01", " 1", "1 ", "1.0", "1e3", "9223372036854775808", "-9223372036854775809", "０", "1\n")
    for (v in invalid) rejected { BoundedUtf8.canonicalLong(v) }
    println("PASS: bounded read $byteCases byte-limit cases, Unicode, malformed UTF-8 and zero-read progress")
    println("PASS: exact decimal integer roundtrip ${numbers.size} values; rejected ${invalid.size} malformed representations")
}
