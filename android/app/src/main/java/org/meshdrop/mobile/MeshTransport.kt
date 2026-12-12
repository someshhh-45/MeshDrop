package org.meshdrop.mobile

import org.json.JSONObject
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.*
import java.util.UUID
import java.util.concurrent.*

/** Signed challenge/response and signed durable ACKs. Public announcements are not encrypted on wire. */
class MeshTransport(
    private val identity: DeviceIdentity,
    private val position: () -> Position?,
    private val receive: (MeshPacket) -> Boolean,
    private val eligible: (MeshPacket,Position?) -> Boolean,
    private val policy: SearchPolicy,
    private val discovered: (InetSocketAddress) -> Unit
) : AutoCloseable {
    private val server=ServerSocket(42420)
    private val acceptor=Executors.newSingleThreadExecutor()
    private val workers=ThreadPoolExecutor(2,4,30,TimeUnit.SECONDS,ArrayBlockingQueue(16))
    private val sockets=ConcurrentHashMap.newKeySet<Socket>()
    private val admission=AdmissionControl()
    val port get()=server.localPort
    private fun signed(value:JSONObject):JSONObject = JSONObject().put("data",value.toString()).put("key",identity.publicKey)
        .put("signature",identity.sign(value.toString().toByteArray(Charsets.UTF_8)))
    private fun verified(value:JSONObject,nonce:String,type:String):Pair<String,JSONObject> {
        val text=value.getString("data"); val key=value.getString("key")
        require(DeviceIdentity.verify(key,value.getString("signature"),text.toByteArray(Charsets.UTF_8)))
        val data=JSONObject(text)
        require(data.getString("type")==type && data.getString("nonce")==nonce && kotlin.math.abs(System.currentTimeMillis()-data.getLong("time"))<=10000)
        return DeviceIdentity.fingerprint(key) to data
    }
    fun start() {
        acceptor.execute {
            while(!server.isClosed) {
                val client=try { server.accept() } catch(_:Exception) { break }
                if(!admission.allow("ip:"+client.inetAddress.hostAddress,System.currentTimeMillis(),60)) { client.close(); continue }
                sockets.add(client)
                try { workers.execute {
                    client.use { s -> runCatching {
                        s.soTimeout=4000; val input=DataInputStream(s.getInputStream()); val output=DataOutputStream(s.getOutputStream())
                        val hello=Frames.read(input); val nonce=hello.getString("nonce"); require(UUID.fromString(nonce).toString()==nonce)
                        val proof=UUID.randomUUID().toString()
                        Frames.write(output,signed(JSONObject().put("type","challenge").put("nonce",nonce)
                            .put("proof",proof).put("time",System.currentTimeMillis())))
                        val (participant,auth)=verified(Frames.read(input),proof,"authenticate")
                        require(auth.getString("server")==identity.id && participant!=identity.id)
                        require(admission.allow("identity:$participant",System.currentTimeMillis()))
                        val challenge=UUID.randomUUID().toString()
                        val report=JSONObject().put("type","location").put("nonce",nonce).put("challenge",challenge).put("time",System.currentTimeMillis())
                        position()?.let { report.put("position",MeshPacket.coordinates(it)) }
                        Frames.write(output,signed(report))
                        val (remote,send)=verified(Frames.read(input),challenge,"send")
                        require(remote==participant)
                        discovered(InetSocketAddress(s.inetAddress,42420))
                        val packet=MeshPacket.parse(send.getJSONObject("packet"))
                        require(packet.valid(System.currentTimeMillis(),policy) && eligible(packet,position()))
                        val accepted=receive(packet)
                        Frames.write(output,signed(JSONObject().put("type","ack").put("nonce",nonce).put("time",System.currentTimeMillis()).put("id",packet.id).put("accepted",accepted)))
                    } }
                    sockets.remove(client)
                } } catch(_:RejectedExecutionException) { sockets.remove(client); client.close() }
            }
        }
    }
    fun send(address:InetSocketAddress,packet:MeshPacket,already:Set<String>):String? = runCatching {
        Socket().use { s ->
            sockets.add(s)
            try {
                s.connect(address,2000); s.soTimeout=4000
                val input=DataInputStream(s.getInputStream()); val output=DataOutputStream(s.getOutputStream())
                val nonce=UUID.randomUUID().toString(); Frames.write(output,JSONObject().put("nonce",nonce))
                val (serverId,challenge)=verified(Frames.read(input),nonce,"challenge")
                if(serverId==identity.id || serverId in already)return null
                Frames.write(output,signed(JSONObject().put("type","authenticate").put("nonce",challenge.getString("proof"))
                    .put("server",serverId).put("time",System.currentTimeMillis())))
                val (remote,report)=verified(Frames.read(input),nonce,"location")
                require(remote==serverId)
                val fix=report.optJSONArray("position")?.let { MeshPacket.position(it) }
                if(packet.expires<=System.currentTimeMillis() || !eligible(packet,position()) || !eligible(packet,fix)) return null
                val sent=JSONObject().put("type","send").put("nonce",report.getString("challenge")).put("time",System.currentTimeMillis()).put("packet",packet.copy(hop=packet.hop+1).encode())
                Frames.write(output,signed(sent))
                val (ackPeer,ack)=verified(Frames.read(input),nonce,"ack")
                if(ackPeer==remote && ack.getString("id")==packet.id && ack.getBoolean("accepted")) remote else null
            } finally { sockets.remove(s) }
        }
    }.getOrNull()
    override fun close() {
        server.close(); sockets.forEach { runCatching { it.close() } }; sockets.clear()
        acceptor.shutdownNow(); workers.shutdownNow()
    }
}
