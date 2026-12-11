package org.meshdrop.mobile

import android.content.Context
import com.google.crypto.tink.*
import com.google.crypto.tink.hybrid.HybridConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import java.io.ByteArrayOutputStream

/** Tink HPKE; sender authenticity is provided by the outer device signature. */
class PrivateMessages(context:Context) {
    private val keys:KeysetHandle
    init {
        HybridConfig.register()
        val manager=AndroidKeysetManager.Builder().withSharedPref(context,"private-keyset","meshdrop-private")
            .withKeyTemplate(KeyTemplates.get("DHKEM_X25519_HKDF_SHA256_HKDF_SHA256_AES_256_GCM"))
            .withMasterKeyUri("android-keystore://meshdrop-hpke-master-v1").build()
        check(manager.isUsingKeystore) { "Private keyset requires Android Keystore" }
        keys=manager.keysetHandle
    }
    val publicKey:String get()=ByteArrayOutputStream().use { out -> keys.publicKeysetHandle.writeNoSecret(JsonKeysetWriter.withOutputStream(out)); out.toString("UTF-8") }
    fun encrypt(publicKey:String,text:String,context:String):String {
        require(publicKey.length<=4096 && text.length in 1..1000)
        val recipient=KeysetHandle.readNoSecret(JsonKeysetReader.withString(publicKey))
        return DeviceIdentity.encode(recipient.getPrimitive(HybridEncrypt::class.java).encrypt(text.toByteArray(Charsets.UTF_8),context.toByteArray(Charsets.UTF_8)))
    }
    fun decrypt(ciphertext:String,context:String):String = String(keys.getPrimitive(HybridDecrypt::class.java)
        .decrypt(DeviceIdentity.decode(ciphertext),context.toByteArray(Charsets.UTF_8)),Charsets.UTF_8)
}
