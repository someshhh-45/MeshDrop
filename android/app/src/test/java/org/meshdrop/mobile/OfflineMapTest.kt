package org.meshdrop.mobile

import java.io.File
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class OfflineMapTest {
    private val dir=File(checkNotNull(System.getProperty("mesh.assets")))
    private val level=JSONObject(dir.resolve("routing-policy.json").readText()).getString("boundaryLevel")
    @Test fun loadActualGeneratedMap() {
        val map=BoundaryDatabase(level) { dir.resolve(it).inputStream() }
        assertEquals("Offline boundaries ready",map.status)
        if(level=="ADM1")assertEquals("93758946B52547011069700",map.region(Position(12.9716,77.5946,5.0,1000)))
        assertNull(map.region(Position(0.0,0.0,5.0,1000)))
    }
    @Test fun damagedAssetCannotRoute() {
        val map=BoundaryDatabase(level) {
            if(it=="active.mapdata") "damaged".byteInputStream() else dir.resolve(it).inputStream()
        }
        assertTrue(map.dataset.isEmpty())
        assertNull(map.region(Position(12.9716,77.5946,5.0,1000)))
    }
}
