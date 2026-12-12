package org.meshdrop.mobile

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.*
import android.content.pm.PackageManager
import android.os.*
import android.graphics.Color
import android.widget.*

class MainActivity : Activity() {
    private var service:MeshService?=null
    private var bound=false
    private lateinit var content:LinearLayout
    private lateinit var summary:TextView
    private var pendingSOS:String?=null
    private var page="Home"
    private var renderedPage=""
    private val handler=Handler(Looper.getMainLooper())
    private val changed:()->Unit={ handler.post { refresh() } }
    private val connection=object:ServiceConnection {
        override fun onServiceConnected(name:ComponentName,binder:IBinder) { service=(binder as MeshService.LocalBinder).service; service?.subscribe(changed); refresh() }
        override fun onServiceDisconnected(name:ComponentName) { service=null; refresh() }
    }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        val outer=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; setPadding(24,32,24,16); setBackgroundColor(Color.rgb(245,247,250)) }
        outer.addView(TextView(this).apply { text="MeshDrop"; textSize=30f; setTextColor(Color.rgb(20,45,65)) })
        summary=TextView(this).apply { textSize=14f; setPadding(0,12,0,12) }; outer.addView(summary)
        val nav=LinearLayout(this)
        for(name in listOf("Home","Nearby","Requests","Messages"))nav.addView(Button(this).apply { text=name
            isAllCaps=false
            setSingleLine()
            setPadding(2,0,2,0)
            setAutoSizeTextTypeUniformWithConfiguration(10,15,1,android.util.TypedValue.COMPLEX_UNIT_SP)
            setOnClickListener { page=name; refresh() } },LinearLayout.LayoutParams(0,-2,1f))
        outer.addView(nav)
        outer.setOnApplyWindowInsetsListener { view,insets ->
            @Suppress("DEPRECATION")
            view.setPadding(24,32+insets.systemWindowInsetTop,24,16+insets.systemWindowInsetBottom)
            insets
        }
        val scroll=ScrollView(this); content=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }; scroll.addView(content); outer.addView(scroll)
        setContentView(outer); refresh()
    }
    override fun onStart() { super.onStart(); bindService(Intent(this,MeshService::class.java),connection,0).also { bound=it } }
    override fun onStop() { service?.unsubscribe(changed); if(bound)unbindService(connection); bound=false; service=null; super.onStop() }
    private fun line(value:String) { content.addView(TextView(this).apply { text=value; textSize=17f; setTextColor(Color.rgb(30,45,60)); setPadding(8,12,8,12) }) }
    private fun button(label:String,action:()->Unit) { content.addView(Button(this).apply { text=label; setOnClickListener { runCatching(action).onFailure { Toast.makeText(this@MainActivity,it.message?:"Operation failed",Toast.LENGTH_LONG).show() } } }) }
    private fun emergencyDial() {
        button("Open dialer · 112 (India)") {
            startActivity(Intent(Intent.ACTION_DIAL,android.net.Uri.parse("tel:112")))
        }
    }
    private fun emergencyActions() {
        button("Flood SOS · I need rescue") {
            val details=EditText(this).apply {
                hint="Optional: people, floor, landmark, injuries"
                filters=arrayOf(android.text.InputFilter.LengthFilter(300))
            }
            AlertDialog.Builder(this).setTitle("Request flood rescue")
                .setMessage("Shares your GPS and request with participating devices. Anyone nearby can join. This does not contact emergency services. Without GPS or peers, delivery waits.")
                .setView(details).setNegativeButton("Back",null)
                .setPositiveButton("Queue SOS") { _,_ ->
                    pendingSOS="Flood rescue needed. "+details.text.toString().trim()
                    if(service?.engine==null)runCatching { start() }.onFailure {
                        pendingSOS=null
                        Toast.makeText(this,"SOS could not start. Try 112 in India.",Toast.LENGTH_LONG).show()
                    } else refresh()
                }.show()
        }
        (content.getChildAt(content.childCount-1) as Button).apply {
            setBackgroundColor(Color.rgb(166,25,44)); setTextColor(Color.WHITE); textSize=20f
            minHeight=(64*resources.displayMetrics.density).toInt()
        }
        emergencyDial()
    }
    private fun start(askPermissions:Boolean=true) {
        val permissions=mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION)
        if(pendingSOS==null && Build.VERSION.SDK_INT>=31)permissions.addAll(listOf(Manifest.permission.BLUETOOTH_SCAN,Manifest.permission.BLUETOOTH_CONNECT,Manifest.permission.BLUETOOTH_ADVERTISE))
        if(pendingSOS==null && Build.VERSION.SDK_INT>=33)permissions.addAll(listOf(Manifest.permission.POST_NOTIFICATIONS,Manifest.permission.NEARBY_WIFI_DEVICES))
        if(askPermissions && permissions.any { checkSelfPermission(it)!=PackageManager.PERMISSION_GRANTED }) { requestPermissions(permissions.toTypedArray(),20); return }
        startForegroundService(Intent(this,MeshService::class.java))
        if(bound)unbindService(connection)
        bound=bindService(Intent(this,MeshService::class.java),connection,0)
        handler.postDelayed({ refresh() },500)
    }
    override fun onRequestPermissionsResult(requestCode:Int,permissions:Array<out String>,grantResults:IntArray) {
        super.onRequestPermissionsResult(requestCode,permissions,grantResults)
        if(requestCode==20 && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED) {
            runCatching { start(false) }.onFailure {
                pendingSOS=null
                Toast.makeText(this,"Unable to start. Check permissions and retry.",Toast.LENGTH_LONG).show()
            }
        }
        else {
            pendingSOS=null
            Toast.makeText(this,"Request not queued. Allow precise location or use the dialer.",Toast.LENGTH_LONG).show()
        }
    }
    private fun refresh() {
        if(isDestroyed || isFinishing)return
        val engine=service?.engine
        if(engine==null) {
            content.removeAllViews(); renderedPage=""
            summary.text=service?.startupStatus ?: "Offline communication is stopped"
            if(pendingSOS!=null) {
                line("Starting SOS. Nothing has been sent yet.")
                button("Discard pending SOS") { pendingSOS=null; refresh() }
            } else emergencyActions()
            line("Communicate with participating devices on your local Wi-Fi network. Internet access is not required. MeshDrop supplements emergency services.")
            line("Starting shares your GPS position with connected participants for routing. Assistance announcements are public to eligible peers. Keep sensitive personal details out of requests.")
            button("Start offline communication") { start() }; return
        }
        pendingSOS?.let { text ->
            pendingSOS=null
            runCatching { engine.request("Rescue",text); page="Requests" }
                .onFailure { Toast.makeText(this,"SOS not saved. "+it.message,Toast.LENGTH_LONG).show() }
        }
        summary.text="${engine.peerCount} discovered devices · ${engine.locationStatus}\n${engine.boundaries.status} · ${engine.status}"
        if(page=="Home" && renderedPage=="Home")return
        content.removeAllViews(); renderedPage=page
        when(page) {
            "Home" -> {
                emergencyActions()
                line("Other assistance")
                button("Enable optional nearby discovery and notifications") { start() }
                val category=Spinner(this).apply { adapter=ArrayAdapter(this@MainActivity,android.R.layout.simple_spinner_dropdown_item,listOf("Medical","Rescue","Supplies","Other")) }; content.addView(category)
                val description=EditText(this).apply { hint="Briefly describe the help you need"; maxLines=5; filters=arrayOf(android.text.InputFilter.LengthFilter(1000)) }; content.addView(description)
                button("Submit assistance request") { engine.request(category.selectedItem.toString(),description.text.toString()); page="Requests"; refresh() }
                button("Import responder credential") {
                    val input=EditText(this).apply { hint="Signed credential JSON"; filters=arrayOf(android.text.InputFilter.LengthFilter(8192)) }
                    AlertDialog.Builder(this).setTitle("Responder enrollment").setView(input).setPositiveButton("Import") { _,_ ->
                        runCatching { engine.credentials.enroll(input.text.toString()); Toast.makeText(this,"Credential verified",Toast.LENGTH_LONG).show() }
                            .onFailure { Toast.makeText(this,it.message,Toast.LENGTH_LONG).show() }
                    }.setNegativeButton("Cancel",null).show()
                }
                line("Requests wait locally when location or connectivity is unavailable. A peer acknowledgement confirms storage, not rescue.")
                button("Stop offline communication") { service?.stopCommunication(); refresh() }
            }
            "Nearby" -> {
                val now=System.currentTimeMillis()
                val requests=engine.database.packets(now).filter { it.kind=="request" && it.requester!=engine.identity.id && !engine.database.closed(it.root,it.requester,now) }
                    .groupBy { it.requester+it.root }.values.map { it.maxBy { p -> p.stage } }
                if(requests.isEmpty())line("No eligible emergency requests received.")
                for(r in requests) {
                    val distance=engine.currentPosition()?.let { " · approximately ${GeoPolicy.distance(r.position,it).toInt()} m" }?:""
                    line("${r.body.getString("category")}$distance\n${r.body.getString("text")}")
                    button(engine.credentials.verify(engine.credentials.own(),engine.identity.id)?.let { "Offer assistance · $it" }?:"Offer assistance as an unverified volunteer") { engine.offer(r.id); Toast.makeText(this,"Offer stored; awaiting delivery",Toast.LENGTH_LONG).show() }
                }
            }
            "Messages" -> {
                line("Private messages use HPKE encryption and signed device identities. Verify the device fingerprint with your contact; device identity is not responder certification.")
                line("Your device fingerprint: ${engine.identity.id}")
                button("Share public enrollment key") {
                    val pem="-----BEGIN PUBLIC KEY-----\n"+engine.identity.publicKey.chunked(64).joinToString("\n")+"\n-----END PUBLIC KEY-----"
                    startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply {
                        type="text/plain"; putExtra(Intent.EXTRA_TEXT,pem)
                    },"Share public key with your issuer"))
                }
                val contacts=engine.database.packets(System.currentTimeMillis()).filter { it.origin!=engine.identity.id && it.body.has("encryptionKey") }.distinctBy { it.origin }
                if(contacts.isEmpty())line("Contacts appear after an eligible assistance request or offer is received.")
                for(contact in contacts)button("Message ${contact.origin.take(12)}…") {
                    val input=EditText(this).apply { hint="Private message"; filters=arrayOf(android.text.InputFilter.LengthFilter(1000)) }
                    AlertDialog.Builder(this).setTitle("Device ${contact.origin}").setView(input).setPositiveButton("Send") { _,_ ->
                        runCatching { engine.sendPrivate(contact.id,input.text.toString()); refresh() }.onFailure { Toast.makeText(this,it.message,Toast.LENGTH_LONG).show() }
                    }.setNegativeButton("Cancel",null).show()
                }
                for(m in engine.database.conversations().takeLast(100))line("${m.getString("direction")} · ${m.getString("peer").take(12)}…\n${m.getString("text")}\n${m.getString("state")}")
            }
            "Requests" -> {
                emergencyDial()
                button("Enable nearby discovery and alerts") { start() }
                if(engine.currentPosition()==null)button("Check location settings") {
                    startActivity(Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                }
                val requests=engine.database.requests().sortedBy { it.getLong("created") }
                if(requests.isEmpty())line("You have no assistance requests.")
                for(r in requests.reversed()) {
                    val id=r.getString("id"); val state=RequestState.valueOf(r.getString("state"))
                    val packets=engine.database.packets(System.currentTimeMillis()).filter { it.root==id && it.requester==engine.identity.id }
                    val acknowledgements=packets.filter { it.kind=="request" }.flatMap { engine.database.delivered(it.id) }.toSet().size
                    line("${r.getString("category")} · ${state.name.lowercase().replace('_',' ')}\n${r.getString("text")}\n$acknowledgements peers acknowledged storage")
                    if(r.getLong("expires")<=System.currentTimeMillis() && state !in Lifecycle.terminal) {
                        line("Expired. Start a new request if you still need help.")
                        continue
                    }
                    if(state==RequestState.EXPIRED)line("Search ended. Start another request if you still need help.")
                    if(state !in Lifecycle.terminal && state!=RequestState.ACCEPTED) {
                        val minutes=(r.getLong("expires")-System.currentTimeMillis()+59999)/60000
                        val radius=engine.searchRadius(r.getString("category"),r.getInt("stage"))
                        line(when {
                            engine.boundaries.dataset.isBlank() -> "Map unavailable. This request cannot be forwarded."
                            !r.has("position") -> "Saved here only. Waiting for a reliable location and offline boundary match."
                            engine.currentPosition()==null -> "Forwarding paused. Waiting for a fresh location."
                            acknowledgements==0 -> "No device has confirmed storage yet. Retrying automatically."
                            else -> "Storage confirmed. Rescue is still unconfirmed."
                        })
                        line("Search limit ${radius} m from initial fix · ${minutes} min left. Reach depends on connected devices.")
                        if(r.has("position")) {
                            val p=MeshPacket.position(r.getJSONArray("position"))
                            line("Initial GPS: ${p.latitude}, ${p.longitude} (±${p.accuracy.toInt()} m)")
                        }
                        for(offer in packets.filter { engine.matchesOffer(it,r) })button("Accept ${engine.credentials.verify(offer.body.optJSONObject("credential"),offer.origin)?:"unverified volunteer"} ${offer.origin.take(8)}…") {
                            AlertDialog.Builder(this).setTitle("Accept assistance?").setMessage((engine.credentials.verify(offer.body.optJSONObject("credential"),offer.origin)?.let { "Credential verified: $it. " }?:"This participant has no verified responder credential. ")+"Accepting stops further search; it does not confirm that help has arrived.")
                                .setPositiveButton("Accept") { _,_ -> runCatching { engine.closeRequest(id,"accepted",offer.id); refresh() }.onFailure { Toast.makeText(this,it.message,Toast.LENGTH_LONG).show() } }.setNegativeButton("Keep searching",null).show()
                        }
                        button("Cancel request") { engine.closeRequest(id,"cancelled"); refresh() }
                    }
                    if(state==RequestState.ACCEPTED)button("Mark assistance resolved") { engine.closeRequest(id,"resolved"); refresh() }
                }
            }
        }
    }
}
