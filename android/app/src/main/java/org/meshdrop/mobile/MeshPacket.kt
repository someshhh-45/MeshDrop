package org.meshdrop.mobile

import org.json.JSONArray
import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.util.UUID

data class MeshPacket(val body: JSONObject, val key: String, val signature: String, val hop: Int = 0) {
    val id get() = body.getString("id")
    val origin get() = body.getString("origin")
    val root get() = body.getString("root")
    val requester get() = body.getString("requester")
    val kind get() = body.getString("kind")
    val expires get() = body.getLong("expires")
    val stage get() = body.getInt("stage")
    val position get() = position(body.getJSONArray("position"))
    fun encode(): JSONObject = JSONObject().put("body", body.toString()).put("key",key).put("signature",signature).put("hop",hop)
    fun valid(now: Long, policy: SearchPolicy): Boolean = runCatching {
        val created = body.getLong("created")
        require(body.getInt("version") == 1 && UUID.fromString(id).toString() == id && UUID.fromString(root).toString() == root)
        require(kind in setOf("request","offer","accepted","cancelled","resolved"))
        require(origin == DeviceIdentity.fingerprint(key) && requester.matches(Regex("[a-f0-9]{64}")))
        require(kind == "offer" || origin == requester)
        require(created <= now + 5000 && expires > now && expires > created && expires - created <= policy.lifetimeMs)
        require(position.reliable(created) && stage in policy.radii.indices && hop in 0..policy.maxHops)
        require(body.getString("text").length in 1..1000 && body.getString("category") in setOf("Medical","Rescue","Supplies","Other"))
        require(body.getString("dataset").matches(Regex("[a-f0-9]{64}")) && body.getString("region").length in 1..128)
        require(DeviceIdentity.verify(key,signature,body.toString().toByteArray(Charsets.UTF_8)))
        true
    }.getOrDefault(false)
    companion object {
        fun coordinates(p: Position) = JSONArray().put(p.latitude).put(p.longitude).put(p.accuracy).put(p.timestamp)
        fun position(a: JSONArray) = Position(a.getDouble(0),a.getDouble(1),a.getDouble(2),a.getLong(3))
        fun parse(json: JSONObject): MeshPacket = MeshPacket(JSONObject(json.getString("body")),json.getString("key"),json.getString("signature"),json.getInt("hop"))
        fun signed(body: JSONObject, identity: DeviceIdentity) = MeshPacket(body,identity.publicKey,identity.sign(body.toString().toByteArray(Charsets.UTF_8)))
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
