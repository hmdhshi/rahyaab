# GNSS telemetry implementation references

This implementation uses current platform/API behavior rather than inferring satellite or RTK values from generic location fixes.

## Expo Location

- Expo Location API: https://docs.expo.dev/versions/latest/sdk/location/
  - `watchHeadingAsync` returns magnetic heading, true heading when available, and a compass-calibration level. A true heading of `-1` means unavailable; do not substitute course-over-ground.
  - `LocationObjectCoords.altitude` is documented as meters above the WGS 84 reference ellipsoid; `altitudeAccuracy` is vertical uncertainty when provided.
  - `speed` is the instantaneous speed in meters per second; `heading` is direction of travel, not device orientation.
  - `mslAltitude` is platform/version-dependent (Android 14+ and iOS in the current docs); this project keeps it optional and does not derive it from ellipsoidal height.

## Expo local native modules

- Expo Modules API, local module setup: https://docs.expo.dev/modules/get-started/
- `create-expo-module` reference: https://docs.expo.dev/more/create-expo-module/
  - Local modules in the app's modules directory are discovered by Expo Autolinking.
  - Native source changes require rebuilding the app binary; Web/Expo Go does not contain this app-specific Android module.
  - SDK 56–58 uses the API-1 Module DSL when generated with compatible templates; API 2 templates require a later SDK.

## Android location/altitude and GNSS status

- Android `Location` reference: https://developer.android.com/reference/android/location/Location
  - `getAltitude()` is meters above the WGS84 reference ellipsoid.
- Android `GnssStatus` reference: https://developer.android.com/reference/android/location/GnssStatus
- Android `LocationManager` reference: https://developer.android.com/reference/android/location/LocationManager
  - `GnssStatus.Callback` supplies platform-reported satellite IDs, constellation, C/N0, elevation, azimuth and whether a satellite is used in the fix. This is receiver/device telemetry, not proof of RTK Fix and not a per-frequency/band list.

## DOP calculation

The app computes classic unweighted DOP using a local line-of-sight design matrix from azimuth/elevation for satellites marked `usedInFix`. It requires at least four valid, non-singular rows and returns unavailable otherwise. DOP is a geometry indicator and is not an accuracy estimate in meters. Tests are in `tests/gnss-quality.test.ts`.
