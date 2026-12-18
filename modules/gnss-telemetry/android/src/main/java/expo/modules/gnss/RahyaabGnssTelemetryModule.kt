package expo.modules.gnss

import android.Manifest
import android.app.PendingIntent
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.location.GnssStatus
import android.location.LocationManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RahyaabGnssTelemetryModule : Module() {
  private var locationManager: LocationManager? = null
  private var registered = false
  private var bluetoothReceiverRegistered = false
  private var bluetoothAdapter: BluetoothAdapter? = null
  private val bluetoothResults = linkedMapOf<String, Map<String, Any?>>()
  private val mainHandler = Handler(Looper.getMainLooper())
  private var activeScanPromise: Promise? = null
  private var bleCallback: ScanCallback? = null
  private var scanTimeout: Runnable? = null
  private var usbReceiverRegistered = false

  private val callback = object : GnssStatus.Callback() {
    override fun onSatelliteStatusChanged(status: GnssStatus) {
      val satellites = (0 until status.satelliteCount).map { index ->
        mapOf(
          "svid" to status.getSvid(index),
          "constellation" to constellationName(status.getConstellationType(index)),
          "cn0DbHz" to status.getCn0DbHz(index).toDouble(),
          "elevationDegrees" to status.getElevationDegrees(index).toDouble(),
          "azimuthDegrees" to status.getAzimuthDegrees(index).toDouble(),
          "usedInFix" to status.usedInFix(index)
        )
      }
      sendEvent("onSatelliteStatus", mapOf(
        "satellites" to satellites,
        "visibleCount" to satellites.size,
        "usedInFixCount" to satellites.count { it["usedInFix"] == true },
        "timestampMs" to System.currentTimeMillis()
      ))
    }
  }

  private val bluetoothReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action != BluetoothDevice.ACTION_FOUND) return
      @Suppress("DEPRECATION")
      val device = intent.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE) as? BluetoothDevice ?: return
      rememberBluetoothDevice(device, paired = false, mode = "classic")
    }
  }

  private val usbReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      if (intent.action != USB_PERMISSION_ACTION) return
      @Suppress("DEPRECATION")
      val device = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE) as? UsbDevice ?: return
      val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
      sendEvent("onUsbPermission", mapOf("deviceId" to device.deviceName, "granted" to granted))
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RahyaabGnssTelemetry")
    Events("onSatelliteStatus", "onUsbPermission")

    AsyncFunction("start") {
      val context = appContext.reactContext ?: throw IllegalStateException("Android app context is unavailable")
      if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
        throw SecurityException("Foreground fine-location permission is required for satellite status")
      }
      val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        ?: throw IllegalStateException("Android location service is unavailable")
      locationManager = manager
      if (!registered) registered = manager.registerGnssStatusCallback(callback, Handler(Looper.getMainLooper()))
      registered
    }

    AsyncFunction("stop") { stopListening() }

    AsyncFunction("requestRadioPermissions") { promise: Promise ->
      val requested = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
      } else {
        arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
      }
      Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, *requested)
    }

    AsyncFunction("scanBluetooth") { promise: Promise -> scanBluetoothDevices(promise) }

    AsyncFunction("pairBluetooth") { address: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android app context is unavailable")
      ensureBluetoothPermission(context, connect = true)
      val adapter = BluetoothAdapter.getDefaultAdapter() ?: throw IllegalStateException("این دستگاه Bluetooth ندارد.")
      val device = adapter.getRemoteDevice(address)
      if (device.bondState == BluetoothDevice.BOND_BONDED) true else device.createBond()
    }

    AsyncFunction("listUsbDevices") {
      val context = appContext.reactContext ?: throw IllegalStateException("Android app context is unavailable")
      val manager = context.getSystemService(Context.USB_SERVICE) as? UsbManager
        ?: throw IllegalStateException("سرویس USB Host در دسترس نیست.")
      registerUsbReceiver(context)
      manager.deviceList.values.map { usbDeviceMap(it, manager.hasPermission(it)) }
    }

    AsyncFunction("requestUsbPermission") { deviceId: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android app context is unavailable")
      val manager = context.getSystemService(Context.USB_SERVICE) as? UsbManager
        ?: throw IllegalStateException("سرویس USB Host در دسترس نیست.")
      val device = manager.deviceList[deviceId] ?: throw IllegalArgumentException("دستگاه USB دیگر متصل نیست.")
      if (manager.hasPermission(device)) return@AsyncFunction true
      registerUsbReceiver(context)
      val intent = Intent(USB_PERMISSION_ACTION).setPackage(context.packageName)
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
      val permissionIntent = PendingIntent.getBroadcast(context, device.deviceId, intent, flags)
      manager.requestPermission(device, permissionIntent)
      false
    }

    OnDestroy {
      stopListening()
      stopBluetoothScan()
      activeScanPromise?.reject("E_SCAN_CANCELED", "اسکن Bluetooth با بسته‌شدن ماژول لغو شد.", null)
      activeScanPromise = null
      val context = appContext.reactContext
      if (context != null && bluetoothReceiverRegistered) {
        try { context.unregisterReceiver(bluetoothReceiver) } catch (_: IllegalArgumentException) { }
      }
      if (context != null && usbReceiverRegistered) {
        try { context.unregisterReceiver(usbReceiver) } catch (_: IllegalArgumentException) { }
      }
      bluetoothReceiverRegistered = false
      usbReceiverRegistered = false
    }
  }

  private fun scanBluetoothDevices(promise: Promise) {
    val context = appContext.reactContext ?: run { promise.reject("E_CONTEXT", "Android app context is unavailable", null); return }
    try {
      ensureBluetoothScanPermissions(context)
      val adapter = BluetoothAdapter.getDefaultAdapter()
      if (adapter == null) { promise.reject("E_NO_BLUETOOTH", "این دستگاه Bluetooth ندارد.", null); return }
      if (!adapter.isEnabled) { promise.reject("E_BLUETOOTH_OFF", "ابتدا Bluetooth دستگاه را از تنظیمات Android روشن کنید.", null); return }
      if (activeScanPromise != null) { promise.reject("E_SCAN_ACTIVE", "اسکن Bluetooth دیگری در حال اجراست.", null); return }
      bluetoothAdapter = adapter
      bluetoothResults.clear()
      activeScanPromise = promise
      adapter.bondedDevices.forEach { rememberBluetoothDevice(it, paired = true, mode = "classic") }
      if (!bluetoothReceiverRegistered) {
        registerBluetoothReceiver(context)
        bluetoothReceiverRegistered = true
      }
      try { adapter.startDiscovery() } catch (_: SecurityException) { }
      val scanner = adapter.bluetoothLeScanner
      if (scanner != null && Build.VERSION.SDK_INT >= 21) {
        val scan = object : ScanCallback() {
          override fun onScanResult(callbackType: Int, result: ScanResult) { rememberBluetoothDevice(result.device, paired = false, mode = "ble") }
          override fun onBatchScanResults(results: MutableList<ScanResult>) { results.forEach { rememberBluetoothDevice(it.device, paired = false, mode = "ble") } }
        }
        bleCallback = scan
        scanner.startScan(scan)
      }
      val timeout = Runnable {
        val result = bluetoothResults.values.toList()
        stopBluetoothScan()
        activeScanPromise?.resolve(result)
        activeScanPromise = null
      }
      scanTimeout = timeout
      mainHandler.postDelayed(timeout, 8_000)
    } catch (error: Throwable) {
      stopBluetoothScan()
      activeScanPromise = null
      promise.reject("E_BLUETOOTH_SCAN", error.message ?: "اسکن Bluetooth ناموفق بود.", error)
    }
  }

  private fun rememberBluetoothDevice(device: BluetoothDevice, paired: Boolean, mode: String) {
    try {
      val address = device.address ?: return
      val name = device.name?.takeIf { it.isNotBlank() } ?: "Bluetooth $address"
      bluetoothResults[address] = mapOf("id" to address, "name" to name, "transport" to "bluetooth", "bluetoothMode" to mode, "paired" to (paired || device.bondState == BluetoothDevice.BOND_BONDED))
    } catch (_: SecurityException) { }
  }

  private fun stopBluetoothScan() {
    scanTimeout?.let { mainHandler.removeCallbacks(it) }
    scanTimeout = null
    try { bluetoothAdapter?.cancelDiscovery() } catch (_: SecurityException) { }
    try { bleCallback?.let { bluetoothAdapter?.bluetoothLeScanner?.stopScan(it) } } catch (_: SecurityException) { }
    bleCallback = null
  }

  private fun ensureBluetoothPermission(context: Context, connect: Boolean) {
    val permission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      if (connect) Manifest.permission.BLUETOOTH_CONNECT else Manifest.permission.BLUETOOTH_SCAN
    } else Manifest.permission.ACCESS_FINE_LOCATION
    if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
      throw SecurityException("مجوز Bluetooth/موقعیت داده نشده است؛ ابتدا گزینهٔ درخواست مجوز را بزنید.")
    }
  }

  private fun ensureBluetoothScanPermissions(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val required = arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
      if (required.any { context.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }) {
        throw SecurityException("مجوزهای اسکن و دسترسی Bluetooth داده نشده‌اند؛ ابتدا مجوزها را تأیید کنید.")
      }
    } else {
      ensureBluetoothPermission(context, connect = false)
    }
  }

  @Suppress("DEPRECATION")
  private fun registerBluetoothReceiver(context: Context) {
    val filter = IntentFilter(BluetoothDevice.ACTION_FOUND)
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(bluetoothReceiver, filter, Context.RECEIVER_EXPORTED)
    else context.registerReceiver(bluetoothReceiver, filter)
  }

  @Suppress("DEPRECATION")
  private fun registerUsbReceiver(context: Context) {
    if (usbReceiverRegistered) return
    val filter = IntentFilter(USB_PERMISSION_ACTION)
    if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(usbReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
    else context.registerReceiver(usbReceiver, filter)
    usbReceiverRegistered = true
  }

  private fun usbDeviceMap(device: UsbDevice, hasPermission: Boolean): Map<String, Any?> = mapOf(
    "id" to device.deviceName,
    "name" to (device.productName ?: "USB ${device.vendorId}:${device.productId}"),
    "transport" to "usb",
    "vendorId" to device.vendorId,
    "productId" to device.productId,
    "hasPermission" to hasPermission
  )

  private fun stopListening() {
    if (registered) try { locationManager?.unregisterGnssStatusCallback(callback) } catch (_: RuntimeException) { }
    registered = false
    locationManager = null
  }

  private fun constellationName(type: Int): String = when (type) {
    GnssStatus.CONSTELLATION_GPS -> "GPS"
    GnssStatus.CONSTELLATION_SBAS -> "SBAS"
    GnssStatus.CONSTELLATION_GLONASS -> "GLONASS"
    GnssStatus.CONSTELLATION_QZSS -> "QZSS"
    GnssStatus.CONSTELLATION_BEIDOU -> "BEIDOU"
    GnssStatus.CONSTELLATION_GALILEO -> "GALILEO"
    GnssStatus.CONSTELLATION_IRNSS -> "IRNSS"
    else -> "UNKNOWN"
  }

  companion object {
    private const val USB_PERMISSION_ACTION = "expo.modules.gnss.USB_PERMISSION"
  }
}
