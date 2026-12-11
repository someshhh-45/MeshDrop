package org.meshdrop.mobile

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.security.SecureRandom

object DatabaseKey {
    @Synchronized fun load(context:Context,identity:DeviceIdentity):ByteArray {
        System.loadLibrary("sqlcipher")
        val file=AtomicFile(File(context.noBackupFilesDir,"database-key.enc"))
        if(file.baseFile.exists())return DeviceIdentity.decode(identity.decrypt(file.readFully(),"sqlcipher-key-v1"))
        check(!context.getDatabasePath("meshdrop-v2.db").exists()) { "Encrypted database key is missing" }
        val key=ByteArray(32).also { SecureRandom().nextBytes(it) }
        val out=file.startWrite()
        try { out.write(identity.encrypt(DeviceIdentity.encode(key),"sqlcipher-key-v1"));file.finishWrite(out) }
        catch(e:Exception) { file.failWrite(out); throw e }
        return key
    }
}
