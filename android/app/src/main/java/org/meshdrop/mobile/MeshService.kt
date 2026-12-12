package org.meshdrop.mobile

import android.app.*
import android.content.Intent
import android.os.Binder
import android.os.IBinder

class MeshService : Service() {
    inner class LocalBinder : Binder() { val service get()=this@MeshService }
    private val binder=LocalBinder()
    @Volatile var engine:MeshEngine?=null; private set
    private val startup=java.util.concurrent.Executors.newSingleThreadExecutor()
    @Volatile private var stopping=false
    var startupStatus="Offline communication is stopped"
        private set
    private var initializing=false
    private var generation=0
    private var gnss:GnssLocation?=null
    private val listeners=java.util.concurrent.CopyOnWriteArraySet<() -> Unit>()
    fun subscribe(listener:()->Unit) { listeners.add(listener) }
    fun unsubscribe(listener:()->Unit) { listeners.remove(listener) }
    override fun onBind(intent:Intent):IBinder=binder
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        if(intent?.action=="STOP") { stopCommunication(); return START_NOT_STICKY }
        val manager=getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("mesh", "Offline communication",NotificationManager.IMPORTANCE_LOW))
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
        val stop=PendingIntent.getService(this,1,Intent(this,MeshService::class.java).setAction("STOP"),PendingIntent.FLAG_IMMUTABLE)
        startForeground(1,Notification.Builder(this,"mesh").setContentTitle("MeshDrop is active")
            .setContentText("Discovering local devices and sharing location with participating peers")
            .setSmallIcon(android.R.drawable.stat_notify_chat).setContentIntent(open).setOngoing(true)
            .addAction(Notification.Action.Builder(null,"Stop",stop).build()).build())
        manager.createNotificationChannel(NotificationChannel("responses","Assistance updates",NotificationManager.IMPORTANCE_HIGH))
        engine?.enableDiscovery()
        if(engine==null && (!initializing || stopping)) {
            stopping=false
            initializing=true
            startupStatus="Starting encrypted storage and local networking…"
            val currentGeneration=++generation
            startup.execute {
                try {
                    val ready=MeshEngine(this,{ message ->
                        if(!stopping && currentGeneration==generation && manager.areNotificationsEnabled() &&
                            (android.os.Build.VERSION.SDK_INT<33 || checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)==android.content.pm.PackageManager.PERMISSION_GRANTED)) {
                            runCatching {
                                manager.notify(2,Notification.Builder(this,"responses").setContentTitle("MeshDrop")
                                    .setContentText(message).setStyle(Notification.BigTextStyle().bigText(message))
                                    .setVisibility(Notification.VISIBILITY_SECRET).setAutoCancel(true)
                                    .setSmallIcon(android.R.drawable.stat_notify_chat).setContentIntent(open).build())
                            }
                        }
                    }) { listeners.forEach { it() } }
                    android.os.Handler(mainLooper).post {
                        if(stopping || currentGeneration!=generation) ready.close() else {
                            engine=ready
                            gnss=GnssLocation(this,{ engine?.locationStatus(it) },{ engine?.updatePosition(it) }).also { it.start() }
                            listeners.forEach { it() }
                        }
                    }
                } catch(_:Exception) {
                    android.os.Handler(mainLooper).post {
                        if(currentGeneration==generation && !stopping) {
                            initializing=false
                            startupStatus="Unable to open local storage or networking. Check permissions and retry."
                            stopForeground(STOP_FOREGROUND_REMOVE)
                            listeners.forEach { it() }
                            stopSelf()
                        }
                    }
                }
            }
        }
        return START_NOT_STICKY
    }
    fun stopCommunication() {
        startupStatus="Offline communication is stopped"
        getSystemService(NotificationManager::class.java).cancel(2)
        generation++; stopping=true; gnss?.stop(); gnss=null; engine?.close(); engine=null
        stopForeground(STOP_FOREGROUND_REMOVE); listeners.forEach { it() }; stopSelf()
    }
    override fun onDestroy() { startup.shutdownNow(); stopCommunication(); listeners.clear(); super.onDestroy() }
}
