package org.meshdrop.mobile

import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import com.google.crypto.tink.*
import com.google.crypto.tink.hybrid.HybridConfig

class NativeProtocolTest {
    @Test fun desktopSignedFixtureVerifiesOnAndroidProtocol() {
        val raw=javaClass.getResourceAsStream("/desktop-packet.json")!!.bufferedReader().use { it.readText() }
        val packet=MeshPacket.parse(JSONObject(raw))
        assertTrue(packet.valid(1700000000000,SearchPolicy()))
        assertFalse(packet.valid(1700000060001,SearchPolicy()))
        val changed=packet.copy(signedBody=packet.body.put("stage",3).toString())
        assertFalse(changed.valid(1700000000000,SearchPolicy()))
    }
    @Test fun hpkeRejectsWrongRecipientAndChangedContext() {
        HybridConfig.register()
        val template=KeyTemplates.get("DHKEM_X25519_HKDF_SHA256_HKDF_SHA256_AES_256_GCM")
        val a=KeysetHandle.generateNew(template); val b=KeysetHandle.generateNew(template)
        val ciphertext=a.publicKeysetHandle.getPrimitive(HybridEncrypt::class.java).encrypt("private fixture".toByteArray(),"message-id".toByteArray())
        assertEquals("private fixture",String(a.getPrimitive(HybridDecrypt::class.java).decrypt(ciphertext,"message-id".toByteArray())))
        assertThrows(java.security.GeneralSecurityException::class.java) { b.getPrimitive(HybridDecrypt::class.java).decrypt(ciphertext,"message-id".toByteArray()) }
        assertThrows(java.security.GeneralSecurityException::class.java) { a.getPrimitive(HybridDecrypt::class.java).decrypt(ciphertext,"changed".toByteArray()) }
    }
}
