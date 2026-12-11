package org.meshdrop.mobile

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.*
import java.security.spec.X509EncodedKeySpec
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec

/** Keys never leave Android Keystore. Public SOS is signed, not confidential. */
class DeviceIdentity {
    private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    init {
        if (!store.containsAlias("meshdrop-sign-v1")) {
            KeyPairGenerator.getInstance("EC", "AndroidKeyStore").apply {
                initialize(KeyGenParameterSpec.Builder("meshdrop-sign-v1", KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY)
                    .setDigests(KeyProperties.DIGEST_SHA256).build())
            }.generateKeyPair()
        }
        if (!store.containsAlias("meshdrop-storage-v1")) {
            KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
                init(KeyGenParameterSpec.Builder("meshdrop-storage-v1", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build())
            }.generateKey()
        }
    }
    val publicKey: String get() = encode(store.getCertificate("meshdrop-sign-v1").publicKey.encoded)
    val id: String get() = fingerprint(publicKey)
    fun sign(bytes: ByteArray): String = encode(Signature.getInstance("SHA256withECDSA").run {
        initSign(store.getKey("meshdrop-sign-v1", null) as PrivateKey); update(bytes); sign()
    })
    fun encrypt(value: String, context: String): ByteArray = Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.ENCRYPT_MODE, store.getKey("meshdrop-storage-v1", null)); updateAAD(context.toByteArray())
        iv + doFinal(value.toByteArray(Charsets.UTF_8))
    }
    fun decrypt(value: ByteArray, context: String): String {
        require(value.size >= 28)
        return Cipher.getInstance("AES/GCM/NoPadding").run {
            init(Cipher.DECRYPT_MODE, store.getKey("meshdrop-storage-v1", null), GCMParameterSpec(128, value.copyOfRange(0,12)))
            updateAAD(context.toByteArray()); String(doFinal(value.copyOfRange(12,value.size)), Charsets.UTF_8)
        }
    }
    companion object {
        fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
        fun decode(text: String): ByteArray = Base64.decode(text, Base64.NO_WRAP)
        fun fingerprint(key: String): String = MessageDigest.getInstance("SHA-256").digest(decode(key)).joinToString("") { "%02x".format(it) }
        fun verify(key: String, signature: String, bytes: ByteArray): Boolean = runCatching {
            require(key.length <= 256 && signature.length <= 256)
            val publicKey = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(decode(key)))
            Signature.getInstance("SHA256withECDSA").run { initVerify(publicKey); update(bytes); verify(decode(signature)) }
        }.getOrDefault(false)
    }
}
