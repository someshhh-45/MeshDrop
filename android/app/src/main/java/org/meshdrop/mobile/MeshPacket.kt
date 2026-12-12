package org.meshdrop.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.util.UUID

data class MeshPacket(val signedBody: String, val key: String, val signature: String, val hop: Int = 0) {
    // Keep parsed fields private. Callers that edit a body receive a fresh copy.
    private val fields by lazy { JSONObject(signedBody) }
    val body get() = JSONObject(signedBody)
    val category get() = fields.getString("category")
    val id get() = fields.getString("id")
    val origin get() = fields.getString("origin")
    val root get() = fields.getString("root")
    val requester get() = fields.getString("requester")
    val kind get() = fields.getString("kind")
    val expires get() = fields.getLong("expires")
    val stage get() = fields.getInt("stage")
    val position get() = position(fields.getJSONArray("position"))
    fun encode(): JSONObject = JSONObject().put("body", signedBody).put("key",key).put("signature",signature).put("hop",hop)
    fun valid(now: Long, policy: SearchPolicy): Boolean = runCatching {
        val created = body.getLong("created")
        require(body.getInt("version") == 1 && UUID.fromString(id).toString() == id && UUID.fromString(root).toString() == root)
        require(kind in setOf("request","offer","accepted","cancelled","resolved","chat","receipt"))
        require(origin == DeviceIdentity.fingerprint(key) && requester.matches(Regex("[a-f0-9]{64}")))
        require(kind in setOf("offer","chat","receipt") || origin == requester)
        require(created <= now + 5000 && expires > now && expires > created && expires - created <= policy.lifetimeMs)
        require(position.reliable(created) && stage in policy.radii.indices && hop in 0..policy.maxHops)
        require(body.getString("text").length in 1..4096 && body.getString("category") in setOf("Medical","Rescue","Supplies","Other"))
        require(body.getString("dataset").matches(Regex("[a-f0-9]{64}")) && body.getString("region").length in 1..128)
        if(kind in setOf("chat","receipt"))require(body.getString("recipient").matches(Regex("[a-f0-9]{64}")))
        if(body.has("encryptionKey"))require(body.getString("encryptionKey").length<=4096)
        require(DeviceIdentity.verify(key,signature,signedBody.toByteArray(Charsets.UTF_8)))
        true
    }.getOrDefault(false)
    companion object {
        fun coordinates(p: Position) = JSONArray().put(p.latitude).put(p.longitude).put(p.accuracy).put(p.timestamp)
        fun position(a: JSONArray) = Position(a.getDouble(0),a.getDouble(1),a.getDouble(2),a.getLong(3))
        fun parse(json: JSONObject): MeshPacket = MeshPacket(json.getString("body"),json.getString("key"),json.getString("signature"),json.getInt("hop"))
        fun signed(body: JSONObject, identity: DeviceIdentity) = MeshPacket(body.toString(),identity.publicKey,identity.sign(body.toString().toByteArray(Charsets.UTF_8)))
    }
}

object Frames {
    const val MAX = 16384
    fun write(out: DataOutputStream, value: JSONObject) {
        val bytes = value.toString().toByteArray(Charsets.UTF_8)
        require(bytes.size in 1..MAX); out.writeInt(bytes.size); out.write(bytes); out.flush()
    }
    fun read(input: DataInputStream): JSONObject {
        val size = input.readInt(); require(size in 1..MAX)
        val data = ByteArray(size); input.readFully(data)
        return JSONObject(String(data,Charsets.UTF_8))
    }
}
