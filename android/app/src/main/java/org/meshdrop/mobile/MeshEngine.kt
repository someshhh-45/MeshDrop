package org.meshdrop.mobile

import android.content.Context
import org.json.JSONObject
import java.util.UUID
import java.net.InetSocketAddress
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Owns lifecycle and scheduling; UI never owns the radio or persistent state. */
class MeshEngine(private val context: Context, private val alert:(String)->Unit, private val notify: () -> Unit) : AutoCloseable {
    val identity=DeviceIdentity()
    val database=MeshDatabase(context,identity)
    private val privateMessages=PrivateMessages(context)
    val credentials=ResponderCredentials(context,identity)
    private val configuration=RoutingConfiguration(context)
    val boundaries=BoundaryDatabase(context,configuration.boundaryLevel)
    val policy=configuration.forCategory("Other")
    private val admission=AdmissionControl()
    private val worker=Executors.newSingleThreadScheduledExecutor()
    @Volatile private var fix:Position?=null
    @Volatile var status="Starting local network"; private set
    val peerCount:Int get()=(discovery.endpoints()+directPeers.filterValues { System.currentTimeMillis()-it<=120000 }.keys).distinct().size
    @Volatile var locationStatus="Waiting for satellite positioning"; private set
    private val directPeers=java.util.concurrent.ConcurrentHashMap<InetSocketAddress,Long>()
    private val transport=MeshTransport(identity,{ currentPosition() },{ packet ->
        val now=System.currentTimeMillis()
        if(!admission.allow("packet:"+packet.origin,now,30)) false else receivePacket(packet,now)
    },{ packet,p -> eligible(packet,p) },policy,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() })
    private val discovery=LanDiscovery(context,"MeshDrop-"+identity.id.take(12),{ notify() },{ status=it; notify() },"_meshdrop-app._tcp.")
    private val direct=WifiDirectTransport(context,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() },{ status=it; notify() })
    private val ble=BleDiscovery(context,{ endpoint -> if(directPeers.size<64)directPeers[endpoint]=System.currentTimeMillis() },{ status=it; notify() })
    private val retries=mutableMapOf<String,Pair<Int,Long>>()
    init {
        try {
            transport.start()
            discovery.start(transport.port)
        } catch (failure:Exception) {
            close()
            throw failure
        }
        enableDiscovery()
        worker.scheduleWithFixedDelay({ runCatching { tick() }.onFailure { status="Operation failed; saved requests retained"; notify() } },1,5,TimeUnit.SECONDS)
    }
    fun enableDiscovery() {
        val version=android.os.Build.VERSION.SDK_INT
        if(version<31 || listOf("BLUETOOTH_SCAN","BLUETOOTH_CONNECT","BLUETOOTH_ADVERTISE").all {
                context.checkSelfPermission("android.permission."+it)==android.content.pm.PackageManager.PERMISSION_GRANTED
            }) {
            runCatching { ble.start() }.onFailure { status="BLE permission unavailable; using Wi-Fi" }
        }
        if(version<33 || context.checkSelfPermission("android.permission.NEARBY_WIFI_DEVICES")==android.content.pm.PackageManager.PERMISSION_GRANTED) {
            runCatching { direct.start() }.onFailure { status="Wi-Fi Direct permission unavailable; using LAN" }
        }
    }
    fun currentPosition():Position?=fix?.cached(System.currentTimeMillis())
    fun updatePosition(value:Position) { if(value.reliable(System.currentTimeMillis()))fix=value; notify() }
    fun locationStatus(value:String) { locationStatus=value; notify() }
    private fun eligible(packet:MeshPacket,p:Position?):Boolean {
        if(packet.kind in setOf("request","offer") && database.closed(packet.root,packet.requester,System.currentTimeMillis()))return false
        if(packet.body.optString("policy")!=configuration.digest || packet.body.getString("dataset")!=boundaries.dataset || boundaries.region(packet.position)!=packet.body.getString("region"))return false
        // Default distance geocast allows useful responders across administrative borders.
        if((configuration.strictRegion || packet.body.optBoolean("strictRegion",false)) && (p==null || boundaries.region(p)!=packet.body.getString("region")))return false
        return GeoPolicy.eligible(packet.position,p,configuration.forCategory(packet.body.getString("category")).radii[packet.stage],System.currentTimeMillis())
    }
    fun searchRadius(category:String,stage:Int)=configuration.forCategory(category).radii[stage].toInt()
    @Synchronized fun request(category:String,text:String) {
        val saved=database.requests()
        val existing=saved.any {
            it.getString("text")==text.trim() && it.getString("category")==category &&
            it.getLong("expires")>System.currentTimeMillis() && !it.has("closure")
        }
        if(existing)return
        require(category in setOf("Medical","Rescue","Supplies","Other") && text.trim().length in 1..1000)
        require(saved.size<100) { "Saved request storage full; retention cleanup is pending" }
        require(saved.count { it.getString("state") !in Lifecycle.terminal.map { s -> s.name } }<10) { "Active request limit reached" }
        require(admission.allow("local-request",System.currentTimeMillis(),3)) { "Please wait before creating another request" }
        val now=System.currentTimeMillis()
        database.saveRequest(JSONObject().put("id",UUID.randomUUID().toString()).put("category",category).put("text",text.trim())
            .put("created",now).put("expires",now+policy.lifetimeMs).put("state",RequestState.AWAITING_LOCATION.name).put("stage",0))
        notify()
    }
    private fun emit(r:JSONObject,kind:String,text:String,stage:Int):Boolean {
        val root=r.getString("id")
        val packetId=UUID.nameUUIDFromBytes((identity.id+root+kind+stage).toByteArray()).toString()
        if(database.hasPacket(packetId))return true
        val body=JSONObject().put("version",1).put("id",packetId)
            .put("root",root).put("origin",identity.id).put("requester",identity.id).put("kind",kind).put("text",text)
            .put("category",r.getString("category")).put("created",r.getLong("created")).put("expires",r.getLong("expires"))
            .put("position",r.getJSONArray("position")).put("stage",stage).put("dataset",r.getString("dataset")).put("region",r.getString("region"))
            .put("strictRegion",configuration.strictRegion).put("policy",configuration.digest).put("encryptionKey",privateMessages.publicKey)
        if(r.has("acceptedOffer"))body.put("acceptedOffer",r.getString("acceptedOffer"))
        return database.store(MeshPacket.signed(body,identity),System.currentTimeMillis())
    }
    private fun tick() {
        val now=System.currentTimeMillis()
        database.prune(now)
        runCatching { privateMessages.rotateIfDue(now) }.onFailure { status="Private key rotation delayed" }
        val packets=database.packets(now)
        synchronized(this) {
        for(r in database.requests()) {
            val state=RequestState.valueOf(r.getString("state"))
            if(r.getLong("expires")<=now) {
                if(state !in Lifecycle.terminal) {
                    r.put("state",RequestState.EXPIRED.name); database.saveRequest(r)
                    alert("Search expired. If you still need help, start a new request.")
                }; continue
            }
            val close=r.optString("closure","")
            if(close.isNotEmpty()) { if(r.has("position"))emit(r,close,"Request $close",r.getInt("stage")); continue }
            if(state in Lifecycle.terminal || state==RequestState.ACCEPTED)continue
            if(!r.has("position")) {
                val p=currentPosition()?:continue; val region=boundaries.region(p)?:continue
                r.put("position",MeshPacket.coordinates(p)).put("dataset",boundaries.dataset).put("region",region).put("state",RequestState.QUEUED.name)
                // Origin fix time can follow creation while awaiting positioning.
                r.put("created",now); database.saveRequest(r)
            }
            val matching=packets.filter { matchesOffer(it,r) }
            val offers=matching.isNotEmpty()
            val trusted=matching.any { credentials.verify(it.body.optJSONObject("credential"),it.origin,now)!=null }
            val stage=configuration.forCategory(r.getString("category")).stage(now-r.getLong("created"),r.getInt("stage"),packets.size>=450,trusted)
            if(emit(r,"request",r.getString("text"),stage)) {
                r.put("stage",stage).put("state",when { offers -> RequestState.OFFERED; peerCount==0 -> RequestState.DISCONNECTED; stage>0 -> RequestState.EXPANDING; else -> RequestState.SEARCHING }.name)
                database.saveRequest(r)
            }
        }
        }
        directPeers.entries.removeAll { now-it.value>120000 }
        runCatching { direct.discover() }.onFailure { status="Wi-Fi Direct unavailable. LAN discovery continues." }
        val endpoints=(discovery.endpoints()+directPeers.keys).distinct().take(16)
        notify()
        val live=database.packets(now).sortedBy { when {
            it.kind in setOf("accepted","cancelled","resolved") -> 0
            it.kind in setOf("offer","receipt","chat") -> 1
            it.category in setOf("Rescue","Medical") -> 2
            else -> 3
        } }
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
            .put("origin",identity.id).put("encryptionKey",privateMessages.publicKey).put("kind","offer").put("text","Volunteer offers assistance — identity is not an official credential")
        credentials.own()?.let { body.put("credential",it) }
        check(database.store(MeshPacket.signed(body,identity),now)) { "Offer could not be stored" }; notify()
    }
    private fun receivePacket(packet:MeshPacket,now:Long):Boolean {
        val fresh=packet.kind in setOf("offer","chat","request") && !database.hasPacket(packet.id)
        if(!database.store(packet,now))return false
        if(fresh && packet.kind=="offer" && packet.requester==identity.id && database.requests().any {
            !it.has("closure") && matchesOffer(packet,it)
        })alert("Assistance offered. Review the device and credentials in Requests.")
        if(fresh && packet.kind=="request" && packet.requester!=identity.id &&
            packet.body.getString("category") in setOf("Medical","Rescue") &&
            admission.allow("alert:"+packet.root,now,1) && admission.allow("nearby-alert",now,3))
            alert("A nearby device requested urgent help. Review Nearby.")
        if(packet.kind=="chat" && packet.body.getString("recipient")==identity.id) {
            val context="meshdrop-private-v1:${packet.id}:${packet.origin}:${identity.id}"
            val text=privateMessages.decrypt(packet.body.getString("text"),context)
            database.conversation(JSONObject().put("id",packet.id).put("peer",packet.origin).put("text",text).put("at",now).put("direction","received").put("state","Decrypted on this device"))
            if(fresh)alert("New private message. Open Messages to review.")
            val receipt=JSONObject(packet.body.toString()).put("id",UUID.nameUUIDFromBytes((packet.id+"receipt"+identity.id).toByteArray()).toString())
                .put("kind","receipt").put("origin",identity.id).put("recipient",packet.origin).put("text",packet.id).put("encryptionKey",privateMessages.publicKey)
            check(database.store(MeshPacket.signed(receipt,identity),now))
        }
        if(packet.kind=="receipt" && packet.body.getString("recipient")==identity.id) {
            val row=database.conversations().firstOrNull { it.getString("id")==packet.body.getString("text") && it.getString("peer")==packet.origin && it.getString("direction")=="sent" }
            if(row!=null)database.conversation(row.put("state","Recipient confirmed decryption"))
        }
        notify(); return true
    }
    @Synchronized fun sendPrivate(contactId:String,text:String) {
        require(text.trim().length in 1..1000)
        val now=System.currentTimeMillis()
        require(admission.allow("local-chat",now,20)) { "Please wait before sending more messages" }
        val contact=database.packets(now).firstOrNull { it.id==contactId && it.origin!=identity.id && it.body.has("encryptionKey") }?:error("Contact unavailable")
        val id=UUID.randomUUID().toString()
        val encrypted=privateMessages.encrypt(contact.body.getString("encryptionKey"),text.trim(),"meshdrop-private-v1:$id:${identity.id}:${contact.origin}")
        val body=JSONObject(contact.body.toString()).put("id",id).put("origin",identity.id).put("kind","chat").put("recipient",contact.origin)
            .put("text",encrypted).put("encryptionKey",privateMessages.publicKey)
        val packet=MeshPacket.signed(body,identity)
        check(database.store(packet,now)) { "Message could not be stored" }
        database.conversation(JSONObject().put("id",id).put("peer",contact.origin).put("text",text.trim()).put("at",now).put("direction","sent").put("state","Queued; awaiting recipient confirmation"))
        notify()
    }
    fun matchesOffer(packet:MeshPacket,r:JSONObject):Boolean {
        if(packet.kind!="offer" || packet.origin==identity.id || packet.requester!=identity.id ||
            packet.root!=r.getString("id") || !r.has("position")) return false
        return packet.position==MeshPacket.position(r.getJSONArray("position")) &&
            packet.body.getLong("created")==r.getLong("created") && packet.expires==r.getLong("expires") &&
            packet.body.getString("category")==r.getString("category") && packet.stage<=r.getInt("stage")
    }
    @Synchronized fun closeRequest(id:String,outcome:String,offerId:String?=null) {
        require(outcome in setOf("accepted","cancelled","resolved"))
        val r=database.requests().firstOrNull { it.getString("id")==id }?:error("Request unavailable")
        require(r.getLong("expires")>System.currentTimeMillis()) { "Request expired" }
        val state=RequestState.valueOf(r.getString("state"))
        val target=when(outcome) { "accepted" -> RequestState.ACCEPTED; "resolved" -> RequestState.RESOLVED; else -> RequestState.CANCELLED }
        require(Lifecycle.transition(state,target) || (target==RequestState.ACCEPTED && state !in Lifecycle.terminal && state!=RequestState.ACCEPTED)) { "Request cannot enter this state" }
        if(outcome=="accepted") {
            require(database.packets(System.currentTimeMillis()).any { it.id==offerId && matchesOffer(it,r) }) { "Offer unavailable" }
            r.put("acceptedOffer",offerId)
        }
        r.put("state",target.name).put("closure",outcome); database.saveRequest(r)
        if(r.has("position"))emit(r,outcome,"Request $outcome",r.getInt("stage")); notify()
    }
    override fun close() {
        worker.shutdownNow()
        runCatching { ble.close() }
        runCatching { direct.close() }
        runCatching { discovery.close() }
        transport.close()
        Thread { if(worker.awaitTermination(10,TimeUnit.SECONDS))database.close() }.start()
    }
}
