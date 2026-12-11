package org.meshdrop.mobile

import android.app.Activity
import android.os.Bundle
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.UUID

class MainActivity : Activity() {
    private var discovery: LanDiscovery? = null
    private var transport: ProbeTransport? = null
    private lateinit var status: TextView
    private lateinit var count: TextView
    private lateinit var result: TextView
    private lateinit var test: Button
    private var received = 0
    private var gnss: GnssLocation? = null
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(32, 48, 32, 32) }
        fun line(value: String) = TextView(this).apply { text = value; textSize = 18f; layout.addView(this) }
        line("MeshDrop — Connectivity test")
        line("Use the same local Wi-Fi network on both phones. No internet server is used. Test probes only; not an emergency service.")
        status = line("Starting")
        count = line("Discovered devices: 0")
        result = line("No test results")
        val gps = line("GPS not enabled")
        gnss = GnssLocation(this) { gps.text = it }
        layout.addView(Button(this).apply { text = "Test native GPS"; setOnClickListener { if (checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) != android.content.pm.PackageManager.PERMISSION_GRANTED) requestPermissions(arrayOf(android.Manifest.permission.ACCESS_FINE_LOCATION, android.Manifest.permission.ACCESS_COARSE_LOCATION), 20) else gnss?.start() } })
        test = Button(this).apply { text = "Test connection"; isEnabled = false; layout.addView(this) }
        setContentView(layout)
        test.setOnClickListener {
            val peers = discovery?.endpoints().orEmpty()
            if (peers.isEmpty()) { result.text = "No devices discovered"; return@setOnClickListener }
            test.isEnabled = false
            transport?.probe(peers) { ok, total -> runOnUiThread {
                if (!isFinishing && !isDestroyed) { result.text = "Acknowledged test probes: $ok / $total"; test.isEnabled = true }
            } }
        }
    }
    override fun onStart() {
        super.onStart()
        received = 0
        try {
            val link = ProbeTransport { runOnUiThread { if (!isDestroyed) { received++; status.text = "Received test probes: $received" } } }
            transport = link
            link.start()
            val local = LanDiscovery(this, "MeshDrop-" + UUID.randomUUID().toString().take(12),
                { n -> runOnUiThread { if (!isDestroyed) count.text = "Discovered devices: $n" } },
                { s -> runOnUiThread { if (!isDestroyed) status.text = s } })
            discovery = local
            local.start(link.port)
            test.isEnabled = true
        } catch (e: Exception) {
            discovery?.close(); transport?.close(); discovery = null; transport = null
            status.text = "Unable to start local network: " + (e.message ?: "unknown error")
        }
    }
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 20) gnss?.start()
    }
    override fun onStop() {
        gnss?.stop()
        discovery?.close(); discovery = null
        transport?.close(); transport = null
        test.isEnabled = false
        super.onStop()
    }
}
