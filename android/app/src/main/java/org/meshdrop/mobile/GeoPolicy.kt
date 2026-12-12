package org.meshdrop.mobile

import kotlin.math.*

data class Position(val latitude: Double, val longitude: Double, val accuracy: Double, val timestamp: Long) {
    fun reliable(now: Long) = latitude.isFinite() && longitude.isFinite() && accuracy.isFinite() &&
        latitude in -90.0..90.0 && longitude in -180.0..180.0 && accuracy in 0.0..100.0 &&
        timestamp in (now - 60_000)..(now + 5_000)
    fun cached(now: Long): Position? {
        if (now < timestamp || now - timestamp > 60_000) return null
        return copy(accuracy = accuracy + (now - timestamp) / 1000.0 * 2.0).takeIf { it.reliable(now) }
    }
}

data class SearchPolicy(
    val radii: List<Double> = listOf(500.0, 1000.0, 2000.0, 4000.0),
    val expansionMs: Long = 30_000, val lifetimeMs: Long = 30 * 60_000,
    val maxHops: Int = 8, val replication: Int = 16
) {
    init {
        require(radii.isNotEmpty() && radii.size <= 8 && radii.all { it.isFinite() && it > 0 && it <= 50_000 })
        require(radii.zipWithNext().all { (a,b) -> a < b })
        require(expansionMs >= 10_000 && lifetimeMs in 60_000..1_800_000 && maxHops in 1..8 && replication in 1..32)
    }
    fun stage(age: Long, current: Int, congested: Boolean, trustedOffer:Boolean=false): Int =
        if (congested) current else maxOf(current, minOf(radii.lastIndex, (age.coerceAtLeast(0) / expansionMs).toInt() - (if(trustedOffer) 1 else 0)))
}

object GeoPolicy {
    fun distance(a: Position, b: Position): Double {
        val r = Math.PI / 180
        val h = sin((b.latitude-a.latitude)*r/2).pow(2) + cos(a.latitude*r)*cos(b.latitude*r)*sin((b.longitude-a.longitude)*r/2).pow(2)
        return 6371008.8 * 2 * asin(sqrt(h.coerceIn(0.0,1.0)))
    }
    // Request origins are immutable historical evidence. Recipient evidence must be fresh.
    fun eligible(origin: Position, recipient: Position?, radius: Double, now: Long): Boolean =
        recipient != null && recipient.reliable(now) && origin.reliable(origin.timestamp) &&
        distance(origin, recipient) + origin.accuracy + recipient.accuracy <= radius
}

enum class RequestState { CREATED, AWAITING_LOCATION, QUEUED, SEARCHING, EXPANDING, OFFERED, ACCEPTED, RESOLVED, CANCELLED, EXPIRED, DISCONNECTED }
object Lifecycle {
    val terminal = setOf(RequestState.RESOLVED, RequestState.CANCELLED, RequestState.EXPIRED)
    fun transition(from: RequestState, to: RequestState): Boolean {
        if (from in terminal || from == to) return false
        if (to == RequestState.CANCELLED || to == RequestState.EXPIRED) return true
        return when (from) {
            RequestState.CREATED -> to in setOf(RequestState.AWAITING_LOCATION, RequestState.QUEUED)
            RequestState.AWAITING_LOCATION -> to == RequestState.QUEUED
            RequestState.QUEUED, RequestState.DISCONNECTED -> to in setOf(RequestState.SEARCHING, RequestState.DISCONNECTED, RequestState.OFFERED)
            RequestState.SEARCHING, RequestState.EXPANDING -> to in setOf(RequestState.EXPANDING, RequestState.OFFERED, RequestState.DISCONNECTED)
            RequestState.OFFERED -> to in setOf(RequestState.ACCEPTED, RequestState.EXPANDING, RequestState.DISCONNECTED)
            RequestState.ACCEPTED -> to == RequestState.RESOLVED
            else -> false
        }
    }
}
