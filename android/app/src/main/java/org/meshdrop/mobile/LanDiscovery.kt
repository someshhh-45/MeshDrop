package org.meshdrop.mobile

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.util.Log
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap

@Suppress("DEPRECATION")
class LanDiscovery(context: Context, private val name: String, private val changed: (Int) -> Unit, private val status: (String) -> Unit, private val serviceType: String = "_meshdrop-probe._tcp.") {
    private val manager = context.getSystemService(NsdManager::class.java)
    private val peers = ConcurrentHashMap<String, InetSocketAddress>()
    @Volatile private var active = false
    @Volatile private var registeredName = name
    private var registered = false
    private var discovering = false
    private val pending = ArrayDeque<NsdServiceInfo>()
    private val visible = mutableSetOf<String>()
    private var resolving = false
    fun endpoints(): List<InetSocketAddress> = peers.values.distinct()
    private val registration = object : NsdManager.RegistrationListener {
        override fun onServiceRegistered(info: NsdServiceInfo) { registeredName = info.serviceName; peers.remove(registeredName); changed(peers.size) }
        override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) { status("Advertisement failed: $code") }
        override fun onServiceUnregistered(info: NsdServiceInfo) {}
        override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) { Log.w("MeshDrop", "Unregister: $code") }
    }
    @Synchronized private fun resolveNext() {
        if (!active || resolving || pending.isEmpty()) return
        val next = pending.removeFirst()
        resolving = true
        try {
            manager.resolveService(next, object : NsdManager.ResolveListener {
                override fun onResolveFailed(info: NsdServiceInfo, code: Int) { finished(); Log.w("MeshDrop", "Resolve: $code") }
                override fun onServiceResolved(info: NsdServiceInfo) {
                    synchronized(this@LanDiscovery) {
                        val host = info.host
                        if (active && info.serviceName in visible && info.serviceName != registeredName && info.serviceName != name && host != null && info.port in 1..65535 && peers.size < 64) {
                            peers[info.serviceName] = InetSocketAddress(host, info.port)
                            changed(peers.size)
                        }
                    }
                    finished()
                }
            })
        } catch (e: Exception) { resolving = false; Log.w("MeshDrop", "Resolve failed", e) }
    }
    @Synchronized private fun finished() { resolving = false; resolveNext() }
    private val discovery = object : NsdManager.DiscoveryListener {
        override fun onDiscoveryStarted(type: String) { status("Discovering local devices") }
        override fun onDiscoveryStopped(type: String) {}
        override fun onStartDiscoveryFailed(type: String, code: Int) { status("Discovery failed: $code") }
        override fun onStopDiscoveryFailed(type: String, code: Int) { Log.w("MeshDrop", "Stop: $code") }
        override fun onServiceFound(info: NsdServiceInfo) {
            synchronized(this@LanDiscovery) {
                if (active && info.serviceName != name && info.serviceName != registeredName && visible.size < 64 && visible.add(info.serviceName)) {
                    pending.addLast(info); resolveNext()
                }
            }
        }
        override fun onServiceLost(info: NsdServiceInfo) {
            synchronized(this@LanDiscovery) {
                visible.remove(info.serviceName); pending.removeAll { it.serviceName == info.serviceName }
                peers.remove(info.serviceName); changed(peers.size)
            }
        }
    }
    @Synchronized fun start(port: Int) {
        check(!active)
        active = true
        val info = NsdServiceInfo().apply { serviceName = name; serviceType = this@LanDiscovery.serviceType; setPort(port) }
        manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, registration)
        registered = true
        manager.discoverServices(info.serviceType, NsdManager.PROTOCOL_DNS_SD, discovery)
        discovering = true
    }
    @Synchronized fun close() {
        active = false
        if (discovering) runCatching { manager.stopServiceDiscovery(discovery) }
        if (registered) runCatching { manager.unregisterService(registration) }
        peers.clear(); visible.clear(); pending.clear()
    }
}
