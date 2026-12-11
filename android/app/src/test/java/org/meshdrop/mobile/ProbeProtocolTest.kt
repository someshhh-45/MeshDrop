package org.meshdrop.mobile
import org.junit.Test
import org.junit.Assert.assertEquals
import java.io.*
import java.util.UUID
class ProbeProtocolTest {
    @Test fun roundTrip() {
        val nonce = UUID.randomUUID()
        val buffer = ByteArrayOutputStream()
        ProbeProtocol.write(DataOutputStream(buffer), nonce)
        assertEquals(nonce, ProbeProtocol.read(DataInputStream(ByteArrayInputStream(buffer.toByteArray()))))
    }
    @Test(expected = IllegalArgumentException::class) fun invalidMagic() {
        ProbeProtocol.read(DataInputStream(ByteArrayInputStream(ByteArray(20))))
    }
}
