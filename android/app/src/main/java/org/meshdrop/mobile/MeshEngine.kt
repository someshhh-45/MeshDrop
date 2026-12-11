package org.meshdrop.mobile

import android.content.Context
import org.json.JSONObject
import java.util.UUID
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Owns lifecycle and scheduling; UI never owns the radio or persistent state. */
class MeshEngine(context: Context, private val notify: () -> Unit) : AutoCloseable {
    val identity=DeviceIdentity()
    val database=MeshDatabase(context,identity)
    val boundaries=BoundaryDatabase(context)
    val policy=SearchPolicy()
    private val admission=AdmissionControl()
    private val worker=Executors.newSingleThreadScheduledExecutor()
    @Volatile private var fix:Position?=null
    @Volatile var status="Starting local network"; private set
    @Volatile var peerCount=0; private set
    @Volatile var locationStatus="Waiting for satellite positioning"; private set
    private val directPeers=java.util.concurrent.ConcurrentHashMap<InetSocketAddress,Long>()
    private val transport=MeshTransport(identity,{ currentPosition() },{ packet ->
        val now=System.currentTimeMillis()
        if(!admission.allow("packet:"+packet.origin,now,30)) false else database.store(packet,now).also { if(it) notify() }
    },{ packet,p -> eligible(packet,p) },policy,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() })
    private val discovery=LanDiscovery(context,"MeshDrop-"+identity.id.take(12),{ peerCount=it; notify() },{ status=it; notify() },"_meshdrop-app._tcp.")
    private val direct=WifiDirectTransport(context,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() },{ status=it; notify() })
    private val ble=BleDiscovery(context,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() },{ status=it; notify() })
    private val retries=mutableMapOf<String,Pair<Int,Long>>()
    init {
        transport.start(); discovery.start(transport.port)
        runCatching { ble.start() }.onFailure { status="BLE permission unavailable; using Wi-Fi" }
        runCatching { direct.start() }.onFailure { status="Wi-Fi Direct permission unavailable; using LAN" }
        worker.scheduleWithFixedDelay({ runCatching { tick() }.onFailure { status="Operation failed; saved requests retained"; notify() } },1,5,TimeUnit.SECONDS)
    }
    fun currentPosition():Position?=fix?.cached(System.currentTimeMillis())
    fun updatePosition(value:Position) { if(value.reliable(System.currentTimeMillis()))fix=value; notify() }
    fun locationStatus(value:String) { locationStatus=value; notify() }
    private fun eligible(packet:MeshPacket,p:Position?):Boolean {
        if(packet.body.getString("dataset")!=boundaries.dataset || boundaries.region(packet.position)!=packet.body.getString("region"))return false
        // Default distance geocast allows useful responders across administrative borders.
        if(packet.body.optBoolean("strictRegion",false) && (p==null || boundaries.region(p)!=packet.body.getString("region")))return false
        return GeoPolicy.eligible(packet.position,p,policy.radii[packet.stage],System.currentTimeMillis())
    }
    fun request(category:String,text:String) {
        require(category in setOf("Medical","Rescue","Supplies","Other") && text.trim().length in 1..1000)
        require(database.requests().count { it.getString("state") !in Lifecycle.terminal.map { s -> s.name } }<10) { "Active request limit reached" }
        require(admission.allow("local-request",System.currentTimeMillis(),3)) { "Please wait before creating another request" }
        val now=System.currentTimeMillis()
        database.saveRequest(JSONObject().put("id",UUID.randomUUID().toString()).put("category",category).put("text",text.trim())
            .put("created",now).put("expires",now+policy.lifetimeMs).put("state",RequestState.AWAITING_LOCATION.name).put("stage",0))
        notify()
    }
    private fun emit(r:JSONObject,kind:String,text:String,stage:Int):Boolean {
        val root=r.getString("id")
        val body=JSONObject().put("version",1).put("id",UUID.nameUUIDFromBytes((identity.id+root+kind+stage).toByteArray()).toString())
            .put("root",root).put("origin",identity.id).put("requester",identity.id).put("kind",kind).put("text",text)
            .put("category",r.getString("category")).put("created",r.getLong("created")).put("expires",r.getLong("expires"))
            .put("position",r.getJSONArray("position")).put("stage",stage).put("dataset",r.getString("dataset")).put("region",r.getString("region"))
            .put("strictRegion",false)
        return database.store(MeshPacket.signed(body,identity),System.currentTimeMillis())
    }
    private fun tick() {
        val now=System.currentTimeMillis()
        val packets=database.packets(now)
        synchronized(this) {
        for(r in database.requests()) {
            val state=RequestState.valueOf(r.getString("state"))
            if(r.getLong("expires")<=now) {
                if(state !in Lifecycle.terminal) { r.put("state",RequestState.EXPIRED.name); database.saveRequest(r) }; continue
            }
            val close=r.optString("closure","")
            if(close.isNotEmpty()) { if(r.has("position"))emit(r,close,"Request $close",r.getInt("stage")); continue }
            if(state in Lifecycle.terminal || state==RequestState.ACCEPTED)continue
            if(!r.has("position")) {
                val p=currentPosition()?:continue; val region=boundaries.region(p)?:continue
                r.put("position",MeshPacket.coordinates(p)).put("dataset",boundaries.dataset).put("region",region).put("state",RequestState.QUEUED.name)
                // Origin fix time can follow creation while awaiting positioning.
                r.put("created",now).put("expires",now+policy.lifetimeMs); database.saveRequest(r)
            }
            val offers=packets.any { it.root==r.getString("id") && it.requester==identity.id && it.kind=="offer" }
            val stage=policy.stage(now-r.getLong("created"),r.getInt("stage"),packets.size>450)
            if(emit(r,"request",r.getString("text"),stage)) {
                r.put("stage",stage).put("state",when { offers -> RequestState.OFFERED; peerCount==0 -> RequestState.DISCONNECTED; stage>0 -> RequestState.EXPANDING; else -> RequestState.SEARCHING }.name)
                database.saveRequest(r)
            }
        }
        }
        directPeers.entries.removeAll { now-it.value>120000 }
        direct.discover()
        val endpoints=(discovery.endpoints()+directPeers.keys).distinct().take(16)
        val live=database.packets(now).sortedBy { if(it.kind in setOf("accepted","cancelled","resolved"))0 else 1 }
        var attempts=0
        for(packet in live) {
            if(attempts>=16)break
            if(Thread.currentThread().isInterrupted)break
            if(packet.hop>=policy.maxHops || !eligible(packet,currentPosition()))continue
            if(packet.kind in setOf("request","offer") && database.closed(packet.root,packet.requester,now))continue
            var delivered=database.delivered(packet.id)
            if(delivered.size>=policy.replication)continue
            for(endpoint in endpoints) {
                if(delivered.size>=policy.replication || attempts>=16)break
                val key=packet.id+endpoint.toString(); val retry=retries[key]
                if(retry!=null && retry.second>now)continue
                attempts++
                val recipient=transport.send(endpoint,packet,delivered)
                if(recipient!=null) { database.acknowledge(packet.id,recipient); delivered=delivered+recipient; retries.remove(key) }
                else { val n=minOf((retry?.first?:0)+1,6); retries[key]=n to (now+minOf(120000L,2000L*(1L shl n))) }
            }
        }
        if(retries.size>8192)retries.clear()
        notify()
    }
    @Synchronized fun offer(packetId:String) {
        val now=System.currentTimeMillis()
        val request=database.packets(now).firstOrNull { it.id==packetId && it.kind=="request" && it.requester!=identity.id }?:error("Request unavailable")
        require(!database.closed(request.root,request.requester,now) && eligible(request,currentPosition())) { "Request no longer eligible" }
        require(admission.allow("local-offer",now,6)) { "Please wait before offering again" }
        val body=JSONObject(request.body.toString()).put("id",UUID.nameUUIDFromBytes((identity.id+request.root+"offer").toByteArray()).toString())
            .put("origin",identity.id).put("kind","offer").put("text","Volunteer offers assistance — identity is not an official credential")
        check(database.store(MeshPacket.signed(body,identity),now)) { "Offer could not be stored" }; notify()
    }
    @Synchronized fun closeRequest(id:String,outcome:String,offerId:String?=null) {
        require(outcome in setOf("accepted","cancelled","resolved"))
        val r=database.requests().firstOrNull { it.getString("id")==id }?:error("Request unavailable")
        val state=RequestState.valueOf(r.getString("state"))
        val target=when(outcome) { "accepted" -> RequestState.ACCEPTED; "resolved" -> RequestState.RESOLVED; else -> RequestState.CANCELLED }
        require(Lifecycle.transition(state,target)) { "Request cannot enter this state" }
        if(outcome=="accepted") {
            require(database.packets(System.currentTimeMillis()).any { it.id==offerId && it.kind=="offer" && it.root==id && it.requester==identity.id }) { "Offer unavailable" }
            r.put("acceptedOffer",offerId)
        }
        r.put("state",target.name).put("closure",outcome); database.saveRequest(r)
        if(r.has("position"))emit(r,outcome,"Request $outcome",r.getInt("stage")); notify()
    }
    override fun close() { worker.shutdownNow(); ble.close(); direct.close(); discovery.close(); transport.close(); /* SQLite closes with process; in-flight work may still finish. */ }
}
