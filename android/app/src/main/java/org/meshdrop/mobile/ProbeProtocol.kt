package org.meshdrop.mobile

import java.io.DataInputStream
import java.io.DataOutputStream
import java.util.UUID

// A fixed, non-sensitive connectivity probe, not an SOS protocol.
object ProbeProtocol {
    private const val MAGIC = 0x4d445031
    fun write(out: DataOutputStream, nonce: UUID) {
        out.writeInt(MAGIC)
        out.writeLong(nonce.mostSignificantBits)
        out.writeLong(nonce.leastSignificantBits)
        out.flush()
    }
    fun read(input: DataInputStream): UUID {
        require(input.readInt() == MAGIC) { "Invalid protocol" }
        return UUID(input.readLong(), input.readLong())
    }
}
