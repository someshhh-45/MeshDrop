package org.meshdrop.mobile

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import kotlin.math.*

/** Offline polygons with bounding-box indexing and conservative uncertainty exclusion. */
class BoundaryDatabase internal constructor(level:String, open:(String)->java.io.InputStream) {
    constructor(context:Context,level:String="ADM1"):this(level,{ context.assets.open(it) })
    private data class Point(val x: Double,val y: Double)
    private data class Zone(val id: String,val polygons: List<List<List<Point>>>,val minX:Double,val minY:Double,val maxX:Double,val maxY:Double)
    private var zones: List<Zone> = emptyList()
    var dataset: String = ""; private set
    var status: String = "Boundary dataset unavailable"; private set
    init {
        runCatching {
            require(level in setOf("ADM0","ADM1","ADM2"))
            val stem=if(level=="ADM1")"boundaries" else "boundaries-$level"
            val bytes=open("active.mapdata").use { it.readBytes() }
            val meta=JSONObject(open("$stem.metadata.json").bufferedReader().use { it.readText() })
            val hash=MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }
            require(hash==meta.getString("sha256")) { "Boundary integrity check failed" }
            zones=parse(JSONObject(String(bytes,Charsets.UTF_8)))
            dataset=hash; status="Offline boundaries ready"
        }.onFailure { error ->
            runCatching { android.util.Log.e("MeshDrop", "Offline boundary initialization failed for $level", error) }
            status="Map unavailable · ${error.javaClass.simpleName}. Requests stay on this device."
        }
    }
    private fun parse(json:JSONObject):List<Zone> {
        require(json.getString("type")=="FeatureCollection")
        val features=json.getJSONArray("features"); require(features.length() in 1..10000)
        val ids=mutableSetOf<String>()
        return (0 until features.length()).map { i ->
            val f=features.getJSONObject(i); val id=f.getJSONObject("properties").getString("shapeID")
            require(id.length in 1..128 && ids.add(id))
            val g=f.getJSONObject("geometry"); val coords=g.getJSONArray("coordinates")
            val polys=when(g.getString("type")) { "Polygon" -> JSONArray().put(coords); "MultiPolygon" -> coords; else -> error("Unsupported geometry") }
            val polygons=(0 until polys.length()).map { p ->
                val rings=polys.getJSONArray(p); require(rings.length()>0)
                (0 until rings.length()).map { r ->
                    val ring=rings.getJSONArray(r); require(ring.length()>=4)
                    (0 until ring.length()).map { v -> val a=ring.getJSONArray(v)
                        Point(a.getDouble(0),a.getDouble(1)).also { require(it.x.isFinite() && it.y.isFinite() && it.x in -180.0..180.0 && it.y in -90.0..90.0) }
                    }.also { require(it.first()==it.last()); require(it.zipWithNext().all { (a,b) -> abs(a.x-b.x)<=180 }) }
                }
            }
            val points=polygons.flatten().flatten(); require(points.isNotEmpty())
            Zone(id,polygons,points.minOf { it.x },points.minOf { it.y },points.maxOf { it.x },points.maxOf { it.y })
        }
    }
    fun region(f: Position):String? {
        if(!f.reliable(f.timestamp) || abs(f.latitude)>85) return null
        val dy=(f.accuracy+1)/110000; val dx=dy/cos((abs(f.latitude)+dy)*Math.PI/180)
        if(abs(f.longitude)+dx>=180) return null
        val candidates=zones.filter { f.longitude+dx>=it.minX && f.longitude-dx<=it.maxX && f.latitude+dy>=it.minY && f.latitude-dy<=it.maxY }
        for(z in candidates) for(p in z.polygons) for(r in p) for(i in 1 until r.size) {
            if(intersects(r[i-1],r[i],f.longitude,f.latitude,dx,dy)) return null
        }
        return candidates.filter { z -> z.polygons.any { p -> inside(f,p.first()) && p.drop(1).none { inside(f,it) } } }.singleOrNull()?.id
    }
    private fun inside(f:Position,ring:List<Point>):Boolean {
        var result=false
        for(i in 1 until ring.size) {
            val a=ring[i-1]; val b=ring[i]
            if((a.y>f.latitude)!=(b.y>f.latitude) && f.longitude<(b.x-a.x)*(f.latitude-a.y)/(b.y-a.y)+a.x) result=!result
        }
        return result
    }
    private fun intersects(a:Point,b:Point,x:Double,y:Double,dx:Double,dy:Double):Boolean {
        var lo=0.0; var hi=1.0
        for(v in listOf(doubleArrayOf(a.x,b.x-a.x,x-dx,x+dx),doubleArrayOf(a.y,b.y-a.y,y-dy,y+dy))) {
            if(v[1]==0.0) { if(v[0]<v[2] || v[0]>v[3]) return false; continue }
            val t1=(v[2]-v[0])/v[1]; val t2=(v[3]-v[0])/v[1]
            lo=max(lo,min(t1,t2)); hi=min(hi,max(t1,t2)); if(lo>hi)return false
        }
        return true
    }
}
