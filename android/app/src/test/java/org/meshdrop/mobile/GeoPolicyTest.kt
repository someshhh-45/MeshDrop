package org.meshdrop.mobile

import org.junit.Assert.*
import org.junit.Test

class GeoPolicyTest {
    @Test fun urgentSearchStepsAndBoundaryUncertainty() {
        val policy=SearchPolicy(expansionMs=15000)
        assertEquals(listOf(0,0,1,2,3,3),listOf(0L,14999L,15000L,30000L,45000L,80000L).map { policy.stage(it,0,false) })
        assertEquals(2,policy.stage(30000,0,false,false))
        assertEquals(1,policy.stage(30000,0,false,true))
        assertEquals(2,policy.stage(30000,2,false,true))
        assertEquals(3,policy.stage(75000,0,false,true))
        val point=Position(0.0,0.0,5.0,1000)
        assertTrue(GeoPolicy.eligible(point,point.copy(latitude=0.0043),500.0,1000))
        assertFalse(GeoPolicy.eligible(point,point.copy(latitude=0.00449),500.0,1000))
    }
    private val now=1_000_000L
    private val origin=Position(12.0,77.0,5.0,now)
    @Test fun distanceAndUncertainty() {
        assertEquals(0.0,GeoPolicy.distance(origin,origin),0.001)
        assertTrue(GeoPolicy.eligible(origin,origin,20.0,now))
        assertFalse(GeoPolicy.eligible(origin,origin,5.0,now))
        assertFalse(GeoPolicy.eligible(origin,null,500.0,now))
        assertFalse(GeoPolicy.eligible(origin,origin.copy(timestamp=now-60001),500.0,now))
        assertFalse(GeoPolicy.eligible(origin,origin.copy(latitude=Double.NaN),500.0,now))
    }
    @Test fun cacheUncertaintyGrowsAndExpires() {
        assertEquals(25.0,origin.cached(now+10000)!!.accuracy,0.001)
        assertNull(origin.cached(now+60001)); assertNull(origin.cached(now-1))
    }
    @Test fun expansionStopsAtPolicyLimitAndCongestion() {
        val p=SearchPolicy()
        assertEquals(0,p.stage(20000,0,false)); assertEquals(1,p.stage(30000,0,false))
        assertEquals(3,p.stage(999999,0,false)); assertEquals(1,p.stage(999999,1,true))
    }
    @Test fun terminalStatesCannotReopenAndAckIsNotAcceptance() {
        assertFalse(Lifecycle.transition(RequestState.RESOLVED,RequestState.SEARCHING))
        assertFalse(Lifecycle.transition(RequestState.SEARCHING,RequestState.ACCEPTED))
        assertTrue(Lifecycle.transition(RequestState.OFFERED,RequestState.ACCEPTED))
        assertTrue(Lifecycle.transition(RequestState.ACCEPTED,RequestState.RESOLVED))
    }
    @Test fun rateLimiterIsBoundedAndRefills() {
        val a=AdmissionControl(1)
        assertTrue(a.allow("a",now,1)); assertFalse(a.allow("a",now,1)); assertFalse(a.allow("b",now,1))
        assertTrue(a.allow("a",now+60000,1))
    }
}
