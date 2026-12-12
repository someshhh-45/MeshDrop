package org.meshdrop.mobile

import android.content.Context
import com.google.crypto.tink.*
import com.google.crypto.tink.hybrid.HybridConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import java.io.ByteArrayOutputStream

/** Tink HPKE; sender authenticity is provided by the outer device signature. */
class PrivateMessages(context:Context) {
    private val prefs=context.getSharedPreferences("meshdrop-rotation",Context.MODE_PRIVATE)
    private val manager:AndroidKeysetManager
    private val templateName="DHKEM_X25519_HKDF_SHA256_HKDF_SHA256_AES_256_GCM"
    @Volatile private lateinit var keys:KeysetHandle
    init {
        HybridConfig.register()
        manager=AndroidKeysetManager.Builder().withSharedPref(context,"private-keyset","meshdrop-private")
            .withKeyTemplate(KeyTemplates.get(templateName))
            .withMasterKeyUri("android-keystore://meshdrop-hpke-master-v1").build()
        check(manager.isUsingKeystore) { "Private keyset requires Android Keystore" }
        keys=manager.keysetHandle
        rotateIfDue(System.currentTimeMillis())
    }
    @Synchronized fun rotateIfDue(now:Long) {
        val last=prefs.getLong("primarySince",0)
        if(last==0L) { check(prefs.edit().putLong("primarySince",now).commit()); return }
        if(now-last<7*86400000L)return
        val old=keys.keysetInfo.primaryKeyId
        val ids=keys.keysetInfo.keyInfoList.map { it.keyId }
        manager.add(KeyTemplates.get(templateName))
        val fresh=manager.keysetHandle.keysetInfo.keyInfoList.single { it.keyId !in ids }.keyId
        manager.setPrimary(fresh)
        keys=manager.keysetHandle
        check(prefs.edit().putLong("primarySince",now).commit())
        // Keep the previous key for messages queued before rotation.
        ids.filter { it!=old }.forEach { manager.delete(it) }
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
