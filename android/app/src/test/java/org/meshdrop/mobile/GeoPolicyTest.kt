package org.meshdrop.mobile

import org.junit.Assert.*
import org.junit.Test

class GeoPolicyTest {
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
