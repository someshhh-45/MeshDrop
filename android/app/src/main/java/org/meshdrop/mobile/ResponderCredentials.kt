package org.meshdrop.mobile

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** Trust roots are deployment-provisioned, never accepted from the claimant's message. */
class ResponderCredentials(context:Context,private val identity:DeviceIdentity) {
    private val authorities=JSONArray(context.assets.open("trusted-authorities.json").bufferedReader().use { it.readText() })
    private val file=AtomicFile(File(context.noBackupFilesDir,"responder-credential.enc"))
    fun own():JSONObject?=if(file.baseFile.exists())JSONObject(identity.decrypt(file.readFully(),"credential-v1")) else null
    fun verify(credential:JSONObject?,device:String,now:Long=System.currentTimeMillis()):String?=runCatching {
        require(credential!=null && credential.toString().length<=8192)
        val data=credential.getString("data"); val value=JSONObject(data)
        val issuer=value.getString("issuer")
        val authority=(0 until authorities.length()).map { authorities.getJSONObject(it) }.single { it.getString("id")==issuer }
        require(value.getString("device")==device && value.getString("serial").length in 1..128)
        val issued=value.getLong("issued"); val expires=value.getLong("expires")
        require(issued<=now+5000 && expires>now && expires-issued in 1..30*24*3600000L)
        // Offline revocation becomes stale; no permanent 'verified' label from an old list.
        require(now-authority.getLong("revocationsUpdated") in 0..7*24*3600000L)
        val revoked=authority.getJSONArray("revoked")
        require((0 until revoked.length()).none { revoked.getString(it)==value.getString("serial") })
        val role=value.getString("role"); val roles=authority.getJSONArray("roles")
        require((0 until roles.length()).any { roles.getString(it)==role })
        require(DeviceIdentity.verify(authority.getString("publicKey"),credential.getString("signature"),data.toByteArray(Charsets.UTF_8)))
        "${authority.getString("name")} · $role"
    }.getOrNull()
    fun enroll(text:String) {
        require(text.length<=8192)
        val credential=JSONObject(text)
        require(verify(credential,identity.id)!=null) { "Credential is invalid, expired, revoked, or its authority is not provisioned" }
        val out=file.startWrite()
        try { out.write(identity.encrypt(credential.toString(),"credential-v1")); file.finishWrite(out) }
        catch(e:Exception) { file.failWrite(out); throw e }
    }
}
