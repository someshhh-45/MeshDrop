package org.meshdrop.mobile

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONObject

/** Authenticated encrypted payloads in SQLite; indexes and timing metadata remain visible. */
class MeshDatabase(context: Context, private val identity: DeviceIdentity) : SQLiteOpenHelper(context,"meshdrop.db",null,1) {
    override fun onConfigure(db: SQLiteDatabase) { db.setForeignKeyConstraintsEnabled(true) }
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE packets(id TEXT PRIMARY KEY, root TEXT NOT NULL, requester TEXT NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL, payload BLOB NOT NULL)")
        db.execSQL("CREATE INDEX pending_expiry ON packets(expires)")
        db.execSQL("CREATE TABLE requests(id TEXT PRIMARY KEY, payload BLOB NOT NULL)")
        db.execSQL("CREATE TABLE closures(root TEXT NOT NULL, requester TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(root,requester))")
        db.execSQL("CREATE TABLE deliveries(packet TEXT NOT NULL REFERENCES packets(id) ON DELETE CASCADE, peer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(packet,peer))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { error("Unsupported schema migration $oldVersion to $newVersion") }
    @Synchronized fun requests(): List<JSONObject> = readableDatabase.rawQuery("SELECT id,payload FROM requests",null).use { c ->
        buildList { while(c.moveToNext()) add(JSONObject(identity.decrypt(c.getBlob(1),"request:"+c.getString(0)))) }
    }
    @Synchronized fun saveRequest(value: JSONObject) {
        val id=value.getString("id")
        writableDatabase.insertWithOnConflict("requests",null,ContentValues().apply {
            put("id",id); put("payload",identity.encrypt(value.toString(),"request:$id"))
        },SQLiteDatabase.CONFLICT_REPLACE).also { check(it != -1L) }
    }
    @Synchronized fun closed(root: String, requester: String, now: Long): Boolean = readableDatabase.rawQuery(
        "SELECT 1 FROM closures WHERE root=? AND requester=? AND expires>?",arrayOf(root,requester,now.toString())).use { it.moveToFirst() }
    @Synchronized fun packets(now: Long): List<MeshPacket> = readableDatabase.rawQuery("SELECT id,payload FROM packets WHERE expires>? ORDER BY rowid",arrayOf(now.toString())).use { c ->
        buildList { while(c.moveToNext()) add(MeshPacket.parse(JSONObject(identity.decrypt(c.getBlob(1),"packet:"+c.getString(0))))) }
    }
    @Synchronized fun store(packet: MeshPacket, now: Long): Boolean {
        val db=writableDatabase
        db.beginTransaction()
        try {
            db.delete("packets","expires<=?",arrayOf(now.toString()))
            db.delete("closures","expires<=?",arrayOf(now.toString()))
            db.rawQuery("SELECT payload FROM packets WHERE id=?",arrayOf(packet.id)).use {
                if(it.moveToFirst()) return MeshPacket.parse(JSONObject(identity.decrypt(it.getBlob(0),"packet:"+packet.id))).signature == packet.signature
            }
            if (packet.kind in setOf("request","offer") && closed(packet.root,packet.requester,now)) return false
            val count=db.rawQuery("SELECT COUNT(*) FROM packets",null).use { it.moveToFirst(); it.getInt(0) }
            if(count >= 500) return false
            db.insertOrThrow("packets",null,ContentValues().apply {
                put("id",packet.id); put("root",packet.root); put("requester",packet.requester); put("kind",packet.kind); put("expires",packet.expires)
                put("payload",identity.encrypt(packet.encode().toString(),"packet:"+packet.id))
            })
            if(packet.kind in setOf("accepted","cancelled","resolved")) {
                db.insertWithOnConflict("closures",null,ContentValues().apply {
                    put("root",packet.root); put("requester",packet.requester); put("expires",packet.expires)
                },SQLiteDatabase.CONFLICT_REPLACE)
            }
            db.setTransactionSuccessful(); return true
        } finally { db.endTransaction() }
    }
    @Synchronized fun delivered(id: String): Set<String> = readableDatabase.rawQuery("SELECT peer FROM deliveries WHERE packet=?",arrayOf(id)).use { c -> buildSet { while(c.moveToNext()) add(c.getString(0)) } }
    @Synchronized fun acknowledge(id: String, peer: String) {
        writableDatabase.insertWithOnConflict("deliveries",null,ContentValues().apply { put("packet",id); put("peer",peer); put("at",System.currentTimeMillis()) },SQLiteDatabase.CONFLICT_IGNORE)
    }
}
