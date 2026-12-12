package org.meshdrop.mobile

import java.util.Locale

/** Prepared off the main thread. Rows carry stable IDs, never live database handles. */
data class RescueRow(val text:String,val action:String="",val id:String="",val detail:String="")
class RescueScreen(private val engine:MeshEngine) {
    private val db=engine.database
    private val now=System.currentTimeMillis()
    private val self=engine.identity.id
    private val fix=engine.currentPosition()
    private val packets by lazy { db.packets(now) }
    private val rows=mutableListOf<RescueRow>()
    private fun card(title:String,detail:String) { rows.add(RescueRow(title,"card",detail=detail)) }
    private fun action(text:String,kind:String,id:String="",detail:String="") { rows.add(RescueRow(text,kind,id,detail)) }
    private fun minutes(end:Long)=((end-now+59999)/60000).coerceAtLeast(0)
    private fun gps(p:Position)=String.format(Locale.US,"%.5f, %.5f  ±%d m",p.latitude,p.longitude,p.accuracy.toInt())
    private fun chat(packet:MeshPacket) {
        if(packet.body.has("encryptionKey"))action("Message "+packet.origin.take(10),"chat",packet.id,packet.origin)
    }
    fun read(page:String,offset:Int):List<RescueRow> {
        when(page) {
            "Nearby" -> nearby(offset)
            "Requests" -> requests(offset)
            "Messages" -> messages(offset)
        }
        if(offset>0)action("Previous page","previous")
        return rows
    }
    private fun nearby(offset:Int) {
        val groups=packets.filter { it.requester!=self }.groupBy { it.requester+it.root }
        val cases=groups.values.mapNotNull { group ->
            val request=group.filter { it.kind=="request" }.maxByOrNull { it.stage }?:return@mapNotNull null
            val mine=group.firstOrNull { it.kind=="offer" && it.origin==self }
            val accepted=group.firstOrNull { it.kind=="accepted" }
            if(db.closed(request.root,request.requester,now) &&
                (mine==null || accepted?.body?.optString("acceptedOffer")!=mine.id || group.any { it.kind in setOf("resolved","cancelled") }))return@mapNotNull null
            Triple(request,mine,accepted!=null)
        }.sortedWith(compareByDescending<Triple<MeshPacket,MeshPacket?,Boolean>> { it.third }
            .thenByDescending { it.first.category in setOf("Rescue","Medical") }.thenBy { it.first.expires })
        if(cases.isEmpty())card("No nearby requests yet","Keep offline communication active to receive eligible requests.")
        val role=engine.credentials.verify(engine.credentials.own(),self)?:"unverified volunteer"
        for((r,mine,accepted) in cases.drop(offset).take(10)) {
            val distance=fix?.let { " · about ${GeoPolicy.distance(r.position,it).toInt()} m" }?:""
            val status=when { accepted -> "Your offer was accepted"; mine==null -> "Needs help"; db.delivered(mine.id).isEmpty() -> "Offer queued"; else -> "Offer stored by a peer" }
            card("${r.category}$distance · $status","${r.body.getString("text")}\nInitial GPS · ${gps(r.position)}\nDevice ${r.origin.take(10)} · ${minutes(r.expires)} min left")
            if(mine==null)action("Offer help · $role","offer",r.id)
            chat(r)
        }
        if(cases.size>offset+10)action("More requests","next")
    }
    private fun requests(offset:Int) {
        val owned=db.requests().sortedByDescending { it.getLong("created") }
        val groups=packets.filter { it.requester==self }.groupBy { it.root }
        if(owned.isEmpty())card("No requests yet","Use Home to ask for help.")
        if(fix==null)action("Check location settings","gps")
        for(r in owned.drop(offset).take(10)) {
            val id=r.getString("id")
            val state=RequestState.valueOf(r.getString("state"))
            val group=groups[id].orEmpty()
            val expires=r.getLong("expires")
            val end=state in Lifecycle.terminal || expires<=now
            val accepted=state==RequestState.ACCEPTED
            val copies=group.filter { it.kind=="request" }.flatMap { db.delivered(it.id) }.toSet().size
            val status=when {
                state==RequestState.RESOLVED -> "Resolved"
                state==RequestState.CANCELLED -> "Cancelled"
                end -> "Expired · start a new request if needed"
                accepted -> "Offer accepted · waiting for help"
                engine.boundaries.dataset.isBlank() -> "Map unavailable · saved here only"
                fix==null -> "Waiting for GPS"
                !r.has("position") -> "Waiting for a map match"
                copies==0 -> "Searching · no delivery confirmed"
                else -> "$copies devices stored this · rescue unconfirmed"
            }
            val category=r.getString("category")
            val location=if(r.has("position"))"\nInitial GPS · "+gps(MeshPacket.position(r.getJSONArray("position"))) else ""
            val stage=if(end)"" else "\n${minutes(expires)} min left"+if(accepted)"" else " · ${engine.searchRadius(category,r.getInt("stage"))} m search limit"
            card("$category · $status",r.getString("text")+location+stage)
            if(end)continue
            val offers=group.filter { engine.matchesOffer(it,r) && (!accepted||it.id==r.optString("acceptedOffer")) }
            for(offer in offers.distinctBy { it.origin }.take(10)) {
                val role=engine.credentials.verify(offer.body.optJSONObject("credential"),offer.origin)?:"Unverified volunteer"
                card(role,"Device "+offer.origin.take(10))
                chat(offer)
                if(!accepted)action("Accept this offer","accept",id,offer.id)
            }
            if(accepted)action("Help arrived · mark resolved","resolved",id)
            else action("Cancel request","cancelled",id)
        }
        if(owned.size>offset+10)action("Older requests","next")
        action("Enable discovery and alerts","permissions")
    }
    private fun messages(offset:Int) {
        card("Encrypted messages","Check fingerprints before sharing personal details. Device keys do not certify responders.")
        val contacts=packets.asReversed().filter { it.origin!=self && it.body.has("encryptionKey") &&
            (it.kind in setOf("request","offer") || (it.kind=="chat" && it.body.optString("recipient")==self)) }.distinctBy { it.origin }
        if(contacts.isEmpty())card("No active contacts","Exchange a request or offer to start a conversation.")
        contacts.drop(offset).take(10).forEach { chat(it) }
        val messages=db.recentMessages(offset)
        for(m in messages.take(10))card(m.getString("direction")+" · "+m.getString("peer").take(10),m.getString("text")+"\n"+m.getString("state"))
        if(messages.size>10 || contacts.size>offset+10)action("More messages and contacts","next")
        action("View my device fingerprint","identity",self,engine.identity.publicKey)
    }
}
