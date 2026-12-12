package org.meshdrop.mobile

import android.content.ContentValues
import android.content.Context
import net.zetetic.database.sqlcipher.SQLiteDatabase
import net.zetetic.database.sqlcipher.SQLiteOpenHelper
import org.json.JSONObject

/** Full SQLCipher database encryption plus row-bound Keystore AEAD payloads. */
class MeshDatabase(private val context: Context, private val identity: DeviceIdentity) : SQLiteOpenHelper(context,"meshdrop-v2.db",DatabaseKey.load(context,identity),null,1,0,null,null,true) {
    // Synchronized access below. Packet IDs are immutable until expiry.
    private val livePackets=mutableMapOf<String,MeshPacket>()
    private val requestCache=mutableMapOf<String,String>()
    init { migrateLegacy() }
    private fun migrateLegacy() {
        val legacy=context.getDatabasePath("meshdrop.db")
        if(!legacy.exists())return
        val db=writableDatabase
        db.execSQL("CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)")
        val migrated=db.rawQuery("SELECT 1 FROM migrations WHERE name='legacy-fields-v1'",null).use { it.moveToFirst() }
        if(!migrated) {
            android.database.sqlite.SQLiteDatabase.openDatabase(legacy.path,null,android.database.sqlite.SQLiteDatabase.OPEN_READONLY).use { old ->
                db.beginTransaction()
                try {
                    for(table in listOf("requests","packets","closures","deliveries"))old.rawQuery("SELECT * FROM $table",null).use { c ->
                        while(c.moveToNext()) {
                            val values=ContentValues()
                            for(i in 0 until c.columnCount)when(c.getType(i)) {
                                android.database.Cursor.FIELD_TYPE_BLOB -> values.put(c.getColumnName(i),c.getBlob(i))
                                android.database.Cursor.FIELD_TYPE_INTEGER -> values.put(c.getColumnName(i),c.getLong(i))
                                android.database.Cursor.FIELD_TYPE_NULL -> values.putNull(c.getColumnName(i))
                                else -> values.put(c.getColumnName(i),c.getString(i))
                            }
                            db.insertOrThrow(table,null,values)
                        }
                    }
                    db.execSQL("INSERT INTO migrations(name) VALUES('legacy-fields-v1')")
                    db.setTransactionSuccessful()
                } finally { db.endTransaction() }
            }
        }
        // Filesystem deletion cannot guarantee erasure on flash storage or in external backups.
        context.deleteDatabase("meshdrop.db")
    }
    override fun onConfigure(db: SQLiteDatabase) { db.setForeignKeyConstraintsEnabled(true) }
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE conversations(id TEXT PRIMARY KEY, at INTEGER NOT NULL, payload BLOB NOT NULL)")
        db.execSQL("CREATE TABLE packets(id TEXT PRIMARY KEY, root TEXT NOT NULL, requester TEXT NOT NULL, kind TEXT NOT NULL, expires INTEGER NOT NULL, payload BLOB NOT NULL)")
        db.execSQL("CREATE INDEX pending_expiry ON packets(expires)")
        db.execSQL("CREATE TABLE requests(id TEXT PRIMARY KEY, payload BLOB NOT NULL)")
        db.execSQL("CREATE TABLE closures(root TEXT NOT NULL, requester TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(root,requester))")
        db.execSQL("CREATE TABLE deliveries(packet TEXT NOT NULL REFERENCES packets(id) ON DELETE CASCADE, peer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(packet,peer))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) { error("Unsupported schema migration $oldVersion to $newVersion") }
    @Synchronized fun conversation(value:JSONObject) {
        val id=value.getString("id")
        val db=writableDatabase
        db.delete("conversations","at<?",arrayOf((System.currentTimeMillis()-7*24*3600000L).toString()))
        val count=db.rawQuery("SELECT COUNT(*) FROM conversations",null).use { it.moveToFirst(); it.getInt(0) }
        check(count<2000 || conversations().any { it.getString("id")==id }) { "Conversation storage full" }
        db.insertWithOnConflict("conversations",null,ContentValues().apply {
            put("id",id); put("at",value.getLong("at")); put("payload",identity.encrypt(value.toString(),"conversation:$id"))
        },SQLiteDatabase.CONFLICT_REPLACE).also { check(it != -1L) }
    }
    @Synchronized fun conversations():List<JSONObject> = readableDatabase.rawQuery("SELECT id,payload FROM conversations ORDER BY at",null).use { c ->
        buildList { while(c.moveToNext())add(JSONObject(identity.decrypt(c.getBlob(1),"conversation:"+c.getString(0)))) }
    }
    @Synchronized fun recentMessages(offset:Int):List<JSONObject> =
        readableDatabase.rawQuery("SELECT id,payload FROM conversations ORDER BY at DESC,rowid DESC LIMIT 11 OFFSET ?",arrayOf(offset.toString())).use { c ->
            buildList { while(c.moveToNext())add(JSONObject(identity.decrypt(c.getBlob(1),"conversation:"+c.getString(0)))) }
        }
    @Synchronized fun prune(now:Long) {
        livePackets.entries.removeAll { it.value.expires<=now }
        val db=writableDatabase
        db.delete("packets","expires<=?",arrayOf(now.toString()))
        db.delete("closures","expires<=?",arrayOf(now.toString()))
        db.delete("conversations","at<?",arrayOf((now-7*86400000L).toString()))
        for(r in requests())if(r.getLong("expires")<now-7*86400000L){ requestCache.remove(r.getString("id")); db.delete("requests","id=?",arrayOf(r.getString("id"))) }
    }
    @Synchronized fun requests(): List<JSONObject> = readableDatabase.rawQuery("SELECT id,payload FROM requests",null).use { c ->
        buildList { while(c.moveToNext()) {
            val id=c.getString(0)
            add(JSONObject(requestCache.getOrPut(id) { identity.decrypt(c.getBlob(1),"request:$id") }))
        } }
    }
    @Synchronized fun saveRequest(value: JSONObject) {
        val id=value.getString("id")
        val serialized=value.toString()
        if(requestCache[id]==serialized)return
        writableDatabase.insertWithOnConflict("requests",null,ContentValues().apply {
            put("id",id); put("payload",identity.encrypt(serialized,"request:$id"))
        },SQLiteDatabase.CONFLICT_REPLACE).also { check(it != -1L) }
        requestCache[id]=serialized
    }
    @Synchronized fun closed(root: String, requester: String, now: Long): Boolean = readableDatabase.rawQuery(
        "SELECT 1 FROM closures WHERE root=? AND requester=? AND expires>?",arrayOf(root,requester,now.toString())).use { it.moveToFirst() }
    @Synchronized fun packets(now: Long): List<MeshPacket> = readableDatabase.rawQuery("SELECT id,payload FROM packets WHERE expires>? ORDER BY rowid",arrayOf(now.toString())).use { c ->
        buildList { while(c.moveToNext()) {
            val id=c.getString(0)
            add(livePackets.getOrPut(id) { MeshPacket.parse(JSONObject(identity.decrypt(c.getBlob(1),"packet:$id"))) })
        } }
    }
    @Synchronized fun hasPacket(id:String):Boolean =
        readableDatabase.rawQuery("SELECT 1 FROM packets WHERE id=?",arrayOf(id)).use { it.moveToFirst() }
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
            if(count >= 500 || (count>=480 && packet.kind=="request")) return false
            db.insertOrThrow("packets",null,ContentValues().apply {
                put("id",packet.id); put("root",packet.root); put("requester",packet.requester); put("kind",packet.kind); put("expires",packet.expires)
                put("payload",identity.encrypt(packet.encode().toString(),"packet:"+packet.id))
            })
            if(packet.kind in setOf("accepted","cancelled","resolved")) {
                db.insertWithOnConflict("closures",null,ContentValues().apply {
                    put("root",packet.root); put("requester",packet.requester); put("expires",packet.expires)
                },SQLiteDatabase.CONFLICT_REPLACE)
            }
            livePackets.remove(packet.id)
            db.setTransactionSuccessful(); return true
        } finally { db.endTransaction() }
    }
    @Synchronized fun delivered(id: String): Set<String> = readableDatabase.rawQuery("SELECT peer FROM deliveries WHERE packet=?",arrayOf(id)).use { c -> buildSet { while(c.moveToNext()) add(c.getString(0)) } }
    @Synchronized fun acknowledge(id: String, peer: String) {
        writableDatabase.insertWithOnConflict("deliveries",null,ContentValues().apply { put("packet",id); put("peer",peer); put("at",System.currentTimeMillis()) },SQLiteDatabase.CONFLICT_IGNORE)
    }
}
