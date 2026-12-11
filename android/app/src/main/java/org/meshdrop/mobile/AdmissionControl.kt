package org.meshdrop.mobile

/** Bounded per-link and per-identity token buckets. Identities do not prevent Sybil attacks. */
class AdmissionControl(private val maxKeys: Int = 1024) {
    private data class Bucket(var tokens: Double, var at: Long)
    private val buckets = LinkedHashMap<String,Bucket>()
    @Synchronized fun allow(key: String, now: Long, capacity: Int = 20): Boolean {
        buckets.entries.removeAll { now-it.value.at > 120_000 }
        if(key !in buckets && buckets.size >= maxKeys) return false
        val b=buckets.getOrPut(key) { Bucket(capacity.toDouble(),now) }
        b.tokens=minOf(capacity.toDouble(),b.tokens+(now-b.at).coerceAtLeast(0)*capacity/60000.0); b.at=now
        if(b.tokens<1) return false
        b.tokens--; return true
    }
}
