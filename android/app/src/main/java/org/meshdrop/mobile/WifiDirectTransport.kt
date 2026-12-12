package org.meshdrop.mobile

import android.content.*
import android.net.wifi.p2p.*
import android.net.wifi.p2p.nsd.*
import android.os.Looper
import java.net.InetSocketAddress

/** Wi-Fi Direct discovers app services; TCP carries the same signed protocol as LAN. */
@Suppress("DEPRECATION", "MissingPermission")
class WifiDirectTransport(private val context:Context, private val endpoint:(InetSocketAddress)->Unit, private val status:(String)->Unit) : AutoCloseable {
    private val manager=context.getSystemService(Context.WIFI_P2P_SERVICE) as? WifiP2pManager
    private val channel=manager?.initialize(context,Looper.getMainLooper()) { status("Wi-Fi Direct channel disconnected") }
    private var started=false
    private var connecting=false
    private var lastDiscovery=0L
    private val action=object:WifiP2pManager.ActionListener {
        override fun onSuccess() {}
        override fun onFailure(reason:Int) { connecting=false; status(if(reason==WifiP2pManager.BUSY) "Wi-Fi Direct busy. Retrying on the next discovery cycle. Local Wi-Fi remains enabled." else "Wi-Fi Direct unavailable ($reason). Local Wi-Fi remains enabled.") }
    }
    private val receiver=object:BroadcastReceiver() {
        override fun onReceive(context:Context,intent:Intent) {
            if(intent.action==WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION)manager?.requestConnectionInfo(channel) { info ->
                connecting=info.groupFormed
                if(info.groupFormed && !info.isGroupOwner)info.groupOwnerAddress?.let { endpoint(InetSocketAddress(it,42420)); status("Wi-Fi Direct group connected") }
            }
        }
    }
    fun start() {
        if(manager==null || channel==null) { status("Wi-Fi Direct unsupported"); return }
        if(started)return
        context.registerReceiver(receiver,IntentFilter(WifiP2pManager.WIFI_P2P_CONNECTION_CHANGED_ACTION))
        started=true
        manager.setDnsSdResponseListeners(channel,{ name,_,device ->
            if(name=="MeshDrop" && !connecting) {
                connecting=true
                manager.connect(channel,WifiP2pConfig().apply { deviceAddress=device.deviceAddress },action)
            }
        },{ _,_,_ -> })
        manager.addLocalService(channel,WifiP2pDnsSdServiceInfo.newInstance("MeshDrop","_meshdrop-app._tcp",mapOf("version" to "1","port" to "42420")),action)
        manager.addServiceRequest(channel,WifiP2pDnsSdServiceRequest.newInstance(),action)
        discover()
    }
    fun discover() { val now=System.currentTimeMillis(); if(started && !connecting && now-lastDiscovery>30000) { lastDiscovery=now; manager?.discoverServices(channel,action) } }
    override fun close() {
        if(started) {
            runCatching { context.unregisterReceiver(receiver) }
            manager?.clearLocalServices(channel,action); manager?.clearServiceRequests(channel,action); manager?.stopPeerDiscovery(channel,action)
            manager?.removeGroup(channel,action); if(android.os.Build.VERSION.SDK_INT>=27)channel?.close()
        }; started=false
    }
}
