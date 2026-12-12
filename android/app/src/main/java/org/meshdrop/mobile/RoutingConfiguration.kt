package org.meshdrop.mobile

import android.content.Context
import org.json.JSONObject
import java.security.MessageDigest

class RoutingConfiguration(context:Context) {
    private val bytes=context.assets.open("routing-policy.json").use { it.readBytes() }
    private val value=JSONObject(String(bytes,Charsets.UTF_8))
    val digest=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
    val boundaryLevel=value.getString("boundaryLevel").also { require(it in setOf("ADM0","ADM1","ADM2")) }
    val strictRegion=value.getBoolean("strictRegion")
    private val policies=mapOf("Medical" to read("Medical"),"Rescue" to read("Rescue"),"Supplies" to read("Supplies"),"Other" to read("Other"))
    init { require(value.getInt("version")==1); require(policies.values.map { it.radii.size }.distinct().size==1) }
    private fun read(category:String):SearchPolicy {
        val radii=value.getJSONObject("categories").getJSONArray(category)
        return SearchPolicy((0 until radii.length()).map { radii.getDouble(it) },value.getLong(if(category=="Rescue" || category=="Medical") "urgentExpansionMs" else "expansionMs"),value.getLong("lifetimeMs"),value.getInt("maxHops"),value.getInt("replication"))
    }
    fun forCategory(category:String)=policies.getValue(category)
}
