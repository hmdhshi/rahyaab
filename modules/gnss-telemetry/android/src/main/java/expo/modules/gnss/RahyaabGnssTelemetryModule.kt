package expo.modules.gnss

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.LocationManager
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RahyaabGnssTelemetryModule : Module() {
  private var locationManager: LocationManager? = null
  private var registered = false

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

      sendEvent(
        "onSatelliteStatus",
        mapOf(
          "satellites" to satellites,
          "visibleCount" to satellites.size,
          "usedInFixCount" to satellites.count { it["usedInFix"] == true },
          "timestampMs" to System.currentTimeMillis()
        )
      )
    }
  }

  override fun definition() = ModuleDefinition {
    Name("RahyaabGnssTelemetry")
    Events("onSatelliteStatus")

    AsyncFunction("start") {
      val context = appContext.reactContext
        ?: throw IllegalStateException("Android app context is unavailable")
      if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
        throw SecurityException("Foreground fine-location permission is required for satellite status")
      }

      val manager = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
        ?: throw IllegalStateException("Android location service is unavailable")
      locationManager = manager
      if (!registered) {
        registered = manager.registerGnssStatusCallback(callback, Handler(Looper.getMainLooper()))
      }
      registered
    }

    AsyncFunction("stop") {
      stopListening()
    }

    OnDestroy {
      stopListening()
    }
  }

  private fun stopListening() {
    if (registered) {
      try {
        locationManager?.unregisterGnssStatusCallback(callback)
      } catch (_: RuntimeException) {
        // The Android location service may already be shutting down.
      }
    }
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
}
