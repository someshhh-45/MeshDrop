package org.meshdrop.mobile

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Looper
import android.os.SystemClock

class GnssLocation(private val context: Context, private val status: (String) -> Unit, private val fix: (Position) -> Unit = {}) : LocationListener {
    private val manager = context.getSystemService(LocationManager::class.java)
    private var active = false
    fun start() {
        if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            status("Precise location permission required"); return
        }

        if (active) return
        try {
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, this, Looper.getMainLooper())
            active = true
            status(if(manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) "Waiting for satellite positioning" else "GPS disabled")
        } catch (e: Exception) { status("GPS unavailable: " + e.message) }
    }
    override fun onLocationChanged(location: Location) {
        val age = (SystemClock.elapsedRealtimeNanos() - location.elapsedRealtimeNanos) / 1_000_000
        @Suppress("DEPRECATION")
        val mocked = location.isFromMockProvider
        if (mocked || age !in 0..60000 || !location.hasAccuracy() || location.accuracy !in 0f..100f) {
            status("Position rejected: stale, mock or uncertain"); return
        }
        fix(Position(location.latitude, location.longitude, location.accuracy.toDouble(), location.time))
        status("GNSS fix acquired; accuracy " + location.accuracy.toInt() + " m.")
    }
    override fun onProviderDisabled(provider: String) { status("GPS disabled") }
    override fun onProviderEnabled(provider: String) { status(if(manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) "Waiting for satellite positioning" else "GPS disabled") }
    @Deprecated("Legacy callback")
    override fun onStatusChanged(provider: String?, state: Int, extras: Bundle?) {}
    fun stop() { if (active) manager.removeUpdates(this); active = false }
}
