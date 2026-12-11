package org.meshdrop.mobile

import android.bluetooth.*
import android.bluetooth.le.*
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import java.net.*
import java.nio.ByteBuffer
import java.util.UUID

/** BLE GATT negotiates a local TCP endpoint. BLE alone is not a message bearer. */
@Suppress("MissingPermission", "DEPRECATION")
class BleDiscovery(private val context:Context,private val endpoint:(InetSocketAddress)->Unit,private val status:(String)->Unit) : AutoCloseable {
    private val manager=context.getSystemService(BluetoothManager::class.java)
    private val adapter=manager?.adapter
    private val handler=Handler(Looper.getMainLooper())
    private var active=false
    private var server:BluetoothGattServer?=null
    private val links=java.util.concurrent.ConcurrentHashMap.newKeySet<BluetoothGatt>()
    private val seen=mutableMapOf<String,Long>()
    private val serviceId=UUID.fromString("afc30001-337a-4d28-9b73-6f153f98de21")
    private val endpointId=UUID.fromString("afc30002-337a-4d28-9b73-6f153f98de21")
    private val advert=object:AdvertiseCallback() {
        override fun onStartFailure(code:Int) { status("BLE advertisement unavailable ($code)") }
    }
    private val callbacks=object:BluetoothGattCallback() {
        override fun onConnectionStateChange(gatt:BluetoothGatt,code:Int,state:Int) {
            if(code==BluetoothGatt.GATT_SUCCESS && state==BluetoothProfile.STATE_CONNECTED)gatt.discoverServices()
            else if(state==BluetoothProfile.STATE_DISCONNECTED || code!=BluetoothGatt.GATT_SUCCESS)dispose(gatt)
        }
        override fun onServicesDiscovered(gatt:BluetoothGatt,code:Int) {
            val c=gatt.getService(serviceId)?.getCharacteristic(endpointId)
            if(code==BluetoothGatt.GATT_SUCCESS && c!=null)gatt.readCharacteristic(c) else dispose(gatt)
        }
        override fun onCharacteristicRead(gatt:BluetoothGatt,c:BluetoothGattCharacteristic,code:Int) { receive(gatt,c.value,code) }
        override fun onCharacteristicRead(gatt:BluetoothGatt,c:BluetoothGattCharacteristic,value:ByteArray,code:Int) { receive(gatt,value,code) }
    }
    private fun receive(gatt:BluetoothGatt,value:ByteArray?,code:Int) {
        if(active && code==BluetoothGatt.GATT_SUCCESS && value?.size==7 && value[0].toInt()==1) {
            val address=InetAddress.getByAddress(value.copyOfRange(1,5)); val port=ByteBuffer.wrap(value,5,2).short.toInt() and 65535
            if(address.isSiteLocalAddress && port==42420)endpoint(InetSocketAddress(address,port))
        }; dispose(gatt)
    }
    private fun dispose(gatt:BluetoothGatt) { links.remove(gatt); runCatching { gatt.disconnect(); gatt.close() } }
    private val scan=object:ScanCallback() {
        override fun onScanResult(type:Int,result:ScanResult) {
            if(!active || links.size>=4)return
            val now=System.currentTimeMillis(); val id=result.device.address
            synchronized(seen) {
                seen.entries.removeAll { now-it.value>60000 }
                if(id in seen || seen.size>=128)return
                seen[id]=now
            }
            val gatt=result.device.connectGatt(context,false,callbacks,BluetoothDevice.TRANSPORT_LE)
            links.add(gatt); handler.postDelayed({ if(gatt in links)dispose(gatt) },10000)
        }
        override fun onScanFailed(code:Int) { status("BLE discovery unavailable ($code)") }
    }
    private fun capability():ByteArray? {
        val address=NetworkInterface.getNetworkInterfaces()?.toList()?.filter { it.isUp && !it.isLoopback }?.flatMap { it.inetAddresses.toList() }
            ?.firstOrNull { it is Inet4Address && it.isSiteLocalAddress }?:return null
        return ByteBuffer.allocate(7).put(1.toByte()).put(address.address).putShort(42420.toShort()).array()
    }
    fun start() {
        if(adapter?.isEnabled!=true) { status("Bluetooth off or unavailable; using Wi-Fi"); return }
        if(active)return
        active=true
        server=manager.openGattServer(context,object:BluetoothGattServerCallback() {
            override fun onCharacteristicReadRequest(device:BluetoothDevice,id:Int,offset:Int,c:BluetoothGattCharacteristic) {
                val data=capability()
                if(c.uuid==endpointId && data!=null && offset in 0..data.size)server?.sendResponse(device,id,BluetoothGatt.GATT_SUCCESS,offset,data.copyOfRange(offset,data.size))
                else server?.sendResponse(device,id,BluetoothGatt.GATT_FAILURE,offset,null)
            }
        })
        val service=BluetoothGattService(serviceId,BluetoothGattService.SERVICE_TYPE_PRIMARY)
        service.addCharacteristic(BluetoothGattCharacteristic(endpointId,BluetoothGattCharacteristic.PROPERTY_READ,BluetoothGattCharacteristic.PERMISSION_READ))
        server?.addService(service)
        adapter.bluetoothLeAdvertiser?.startAdvertising(AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_POWER).setConnectable(true).build(),AdvertiseData.Builder().addServiceUuid(ParcelUuid(serviceId)).build(),advert)
        cycle()
    }
    private fun cycle() {
        if(!active)return
        runCatching { adapter?.bluetoothLeScanner?.startScan(listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(serviceId)).build()),ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_POWER).build(),scan) }
        handler.postDelayed({ runCatching { adapter?.bluetoothLeScanner?.stopScan(scan) } },10000)
        handler.postDelayed({ cycle() },60000)
    }
    override fun close() {
        active=false; handler.removeCallbacksAndMessages(null)
        runCatching { adapter?.bluetoothLeScanner?.stopScan(scan); adapter?.bluetoothLeAdvertiser?.stopAdvertising(advert) }
        links.toList().forEach { dispose(it) }; server?.close(); server=null
    }
}
