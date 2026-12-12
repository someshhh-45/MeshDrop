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
    private val io=java.util.concurrent.Executors.newSingleThreadExecutor()
    private val redraw=Runnable { refresh() }
    private val changed:()->Unit={ handler.removeCallbacks(redraw); handler.postDelayed(redraw,180) }
    private var loading=false
    private var dirty=false
    private var saving=false
    private var offset=0
    private var lastRows:List<RescueRow>?=null
    private var lastPage=""
    private val tabs=mutableListOf<Button>()
    private lateinit var scroll:ScrollView
    private fun dp(n:Int)=(n*resources.displayMetrics.density).toInt()
    private val ink=Color.rgb(16,42,57)
    private val teal=Color.rgb(0,100,96)
    private fun shape(color:Int)=android.graphics.drawable.GradientDrawable().apply {
        setColor(color); cornerRadius=dp(14).toFloat()
    }
    private fun toast(message:String) { Toast.makeText(this,message,Toast.LENGTH_LONG).show() }
    override fun onDestroy() { handler.removeCallbacksAndMessages(null); io.shutdown(); super.onDestroy() }
    private fun save(engine:MeshEngine,message:String,go:String?=null,work:()->Unit) {
        if(saving){ toast("Still saving. Please wait.");return }
        saving=true
        val source=page
        io.execute {
            val result=runCatching(work)
            handler.post {
                saving=false
                if(!isDestroyed && service?.engine===engine) {
                    result.onSuccess {
                        toast(message)
                        if(go!=null && page==source){page=go; offset=0}
                    }.onFailure { toast(it.message?:"Could not save. Please retry.") }
                    refresh()
                }
            }
        }
    }
    private val connection=object:ServiceConnection {
        override fun onServiceConnected(name:ComponentName,binder:IBinder) { service=(binder as MeshService.LocalBinder).service; service?.subscribe(changed); refresh() }
        override fun onServiceDisconnected(name:ComponentName) { service=null; refresh() }
    }
    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)
        val outer=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; setPadding(24,32,24,16); setBackgroundColor(Color.rgb(245,247,250)) }
        outer.addView(TextView(this).apply { text="MeshDrop   /   Rescue"; textSize=23f; setTypeface(null,android.graphics.Typeface.BOLD); setTextColor(Color.rgb(20,45,65)) })
        summary=TextView(this).apply { textSize=14f; setTextColor(teal); setPadding(0,dp(6),0,dp(8)) }; outer.addView(summary)
        val nav=LinearLayout(this)
        for(name in listOf("Home","Nearby","Requests","Messages"))nav.addView(Button(this).apply { text=name; tabs.add(this)
            isAllCaps=false
            setSingleLine()
            setPadding(2,0,2,0)
            setAutoSizeTextTypeUniformWithConfiguration(10,15,1,android.util.TypedValue.COMPLEX_UNIT_SP)
            setOnClickListener { page=name; offset=0; refresh() } },LinearLayout.LayoutParams(0,-2,1f))
        outer.addView(nav)
        outer.setOnApplyWindowInsetsListener { view,insets ->
            @Suppress("DEPRECATION")
            view.setPadding(24,32+insets.systemWindowInsetTop,24,16+insets.systemWindowInsetBottom)
            insets
        }
        scroll=ScrollView(this); content=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL }; scroll.addView(content); outer.addView(scroll)
        setContentView(outer); refresh()
    }
    override fun onStart() { super.onStart(); bindService(Intent(this,MeshService::class.java),connection,0).also { bound=it } }
    override fun onStop() { service?.unsubscribe(changed); if(bound)unbindService(connection); bound=false; service=null; super.onStop() }
    private fun line(value:String) { content.addView(TextView(this).apply { text=value; textSize=16f; setTextColor(ink); setPadding(dp(6),dp(10),dp(6),dp(8)) }) }
    private fun card(title:String,detail:String) {
        val box=LinearLayout(this).apply { orientation=LinearLayout.VERTICAL; background=shape(Color.WHITE);setPadding(dp(16),dp(14),dp(16),dp(14)) }
        box.addView(TextView(this).apply { text=title; textSize=19f; setTextColor(ink);setTypeface(null,android.graphics.Typeface.BOLD) })
        box.addView(TextView(this).apply { text=detail; textSize=16f; setTextColor(Color.rgb(50,73,89)); setPadding(0,dp(6),0,0) })
        content.addView(box,LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(12) })
    }
    private fun button(label:String,action:()->Unit) { content.addView(Button(this).apply { text=label; isAllCaps=false; textSize=16f
        background=shape(if(label.startsWith("Cancel"))Color.rgb(151,33,49) else teal)
        setTextColor(Color.WHITE); minHeight=dp(50)
        layoutParams=LinearLayout.LayoutParams(-1,-2).apply { topMargin=dp(7) }
        setOnClickListener { runCatching(action).onFailure { Toast.makeText(this@MainActivity,it.message?:"Operation failed",Toast.LENGTH_LONG).show() } } }) }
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
            background=shape(Color.rgb(166,25,44)); setTextColor(Color.WHITE); textSize=20f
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
        if(lastPage!=page) {
            lastPage=page; lastRows=null; renderedPage=""
            scroll.scrollTo(0,0)
        }
        tabs.forEach {
            val selected=it.text.toString()==page
            if(it.tag!=selected) {
                it.tag=selected;it.isSelected=selected
                it.background=shape(if(selected)ink else Color.TRANSPARENT)
                it.setTextColor(if(selected)Color.WHITE else ink)
            }
        }
        val engine=service?.engine
        if(engine==null) {
            content.removeAllViews(); renderedPage=""; lastRows=null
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
            save(engine,"SOS saved. Check delivery below.","Requests") { engine.request("Rescue",text) }
        }
        val gps=if(engine.currentPosition()==null)"Waiting for GPS" else "GPS ready"
        summary.text=if(engine.boundaries.dataset.isBlank())engine.boundaries.status else "$gps  ·  ${engine.peerCount} devices nearby  ·  Map ready"
        if(page!="Home") {
            if(renderedPage!=page) {
                content.removeAllViews(); line("Loading…"); renderedPage=page; lastRows=null
            }
            if(loading){dirty=true;return}
            loading=true
            val target=page
            val start=offset
            io.execute {
                val result=runCatching { RescueScreen(engine).read(target,start) }
                handler.post {
                    loading=false
                    if(!isDestroyed && service?.engine===engine && page==target && offset==start) {
                        result.onSuccess { rows ->
                            if(lastRows!=rows) {
                                lastRows=rows
                                content.removeAllViews()
                                if(target=="Requests")emergencyDial()
                                rows.forEach { showRow(engine,it) }
                            }
                        }.onFailure {
                            lastRows=null; content.removeAllViews(); line("Could not load saved activity.")
                            button("Try again") { refresh() }
                        }
                    }
                    if(dirty && !isDestroyed){dirty=false;refresh()}
                }
            }
            return
        }
        if(renderedPage=="Home")return
        content.removeAllViews(); renderedPage=page
        emergencyActions()
        card("What do you need?","Requests share your location publicly. Keep personal details in private messages.")
        val category=Spinner(this).apply { adapter=ArrayAdapter(this@MainActivity,android.R.layout.simple_spinner_dropdown_item,listOf("Medical","Rescue","Supplies","Other")) }; content.addView(category)
        val description=EditText(this).apply { hint="Briefly describe the help you need"; maxLines=5; filters=arrayOf(android.text.InputFilter.LengthFilter(1000)) }; content.addView(description)
        button("Send request") {
            val selected=category.selectedItem.toString()
            val text=description.text.toString().trim()
            if(text.isEmpty())description.error="Describe what you need"
            else save(engine,"Request saved on this phone","Requests") { engine.request(selected,text) }
        }
        button("Device settings and credentials") {
            AlertDialog.Builder(this).setTitle("Device settings").setMessage(engine.locationStatus+"\n"+engine.boundaries.status+"\n"+engine.status)
                .setPositiveButton("Enable discovery") { _,_-> start() }
                .setNeutralButton("Import credential") { _,_->
                    val input=EditText(this).apply { hint="Signed credential JSON" }
                    AlertDialog.Builder(this).setTitle("Responder enrollment").setView(input).setPositiveButton("Import") { _,_ ->
                        val value=input.text.toString()
                        save(engine,"Credential verified") { engine.credentials.enroll(value) }
                    }.setNegativeButton("Back",null).show()
                }.setNegativeButton("Stop network") { _,_->service?.stopCommunication(); refresh() }.show()
        }
    }
    private fun showRow(engine:MeshEngine,row:RescueRow) {
        if(row.action=="card"){card(row.text,row.detail); return}
        button(row.text) {
            when(row.action) {
                "permissions" -> start()
                "gps" -> startActivity(Intent(android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS))
                "next","previous" -> {offset=maxOf(0,offset+if(row.action=="next")10 else -10);scroll.scrollTo(0,0);refresh()}
                "identity" -> AlertDialog.Builder(this).setTitle("Your fingerprint").setMessage(row.id)
                    .setPositiveButton("Share public key") { _,_->
                        val pem="-----BEGIN PUBLIC KEY-----\n"+row.detail.chunked(64).joinToString("\n")+"\n-----END PUBLIC KEY-----"
                        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type="text/plain";putExtra(Intent.EXTRA_TEXT,pem) },"Share with issuer"))
                    }.setNegativeButton("Back",null).show()
                "chat" -> {
                    val input=EditText(this).apply { hint="Private message"; filters=arrayOf(android.text.InputFilter.LengthFilter(1000)) }
                    AlertDialog.Builder(this).setTitle("Encrypted message").setMessage(row.detail).setView(input)
                        .setPositiveButton("Send") { _,_->
                            val text=input.text.toString()
                            save(engine,"Message queued","Messages") { engine.sendPrivate(row.id,text) }
                        }.setNegativeButton("Back",null).show()
                }
                "offer" -> save(engine,"Offer queued. Wait for acceptance.") { engine.offer(row.id) }
                "accept","resolved","cancelled" -> {
                    val question=when(row.action) {
                        "accept" -> "Accept this offer and stop searching? Check the responder first. Acceptance does not confirm arrival."
                        "resolved" -> "Has help arrived and is this request resolved?"
                        else -> "Cancel this request and stop searching?"
                    }
                    AlertDialog.Builder(this).setTitle(row.text).setMessage(question).setNegativeButton("Go back",null)
                        .setPositiveButton("Confirm") { _,_->
                            save(engine,"Request updated") { engine.closeRequest(row.id,if(row.action=="accept")"accepted" else row.action,row.detail) }
                        }.show()
                }
            }
        }
    }
}
