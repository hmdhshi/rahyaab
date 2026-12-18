/**
 * Sample only: compass heading + GNSS height/UTM coordinates for Expo SDK 58.
 * Uses expo-location (already present in this project). This does not modify
 * the app's production screens or claim survey-grade accuracy.
 */
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import * as Location from "expo-location";
import { toUTM } from "../lib/surveying";

export type SurveyPositionSample = {
  latitude: number;
  longitude: number;
  /** X = UTM Easting, meters. */
  x: number;
  /** Y = UTM Northing, meters. */
  y: number;
  /** Z uses MSL when available, otherwise ellipsoidal height; see zDatum. */
  z: number | null;
  zDatum: "MSL" | "WGS84_ELLIPSOID" | null;
  /** Keep the ellipsoidal value even when Z is MSL. */
  ellipsoidalHeightM: number | null;
  /** MSL value is not available on every OS/device. */
  mslAltitudeM: number | null;
  verticalAccuracyM: number | null;
  horizontalAccuracyM: number | null;
  crs: string;
  capturedAt: string;
};

export type CompassSample = {
  /** Smoothed 0..360° heading, clockwise from north. */
  degrees: number;
  reference: "true_north" | "magnetic_north";
  /** Expo's calibration level: 0 none, 1 low, 2 medium, 3 high. */
  calibration: 0 | 1 | 2 | 3;
};

type SensorState = {
  position: SurveyPositionSample | null;
  compass: CompassSample | null;
  error: string | null;
};

const normalizeDegrees = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** Circular mean avoids the 359° -> 0° averaging error. */
class CircularHeadingFilter {
  private readonly values: number[] = [];

  constructor(private readonly windowSize = 5) {}

  reset(): void {
    this.values.length = 0;
  }

  push(degrees: number): number {
    this.values.push(normalizeDegrees(degrees));
    if (this.values.length > this.windowSize) this.values.shift();

    const radians = this.values.map((value) => (value * Math.PI) / 180);
    const sinMean = radians.reduce((sum, value) => sum + Math.sin(value), 0);
    const cosMean = radians.reduce((sum, value) => sum + Math.cos(value), 0);
    return normalizeDegrees((Math.atan2(sinMean, cosMean) * 180) / Math.PI);
  }
}

function toSurveyPosition(location: Location.LocationObject): SurveyPositionSample {
  const { latitude, longitude, altitude, altitudeAccuracy, accuracy } = location.coords;
  // Some Expo SDK/type versions do not expose this property even though the
  // native platform may provide it (Android 14+ / iOS in current Expo docs).
  const coordsWithMsl = location.coords as Location.LocationObjectCoords & { mslAltitude?: number | null };
  const mslAltitude = coordsWithMsl.mslAltitude ?? null;
  const utm = toUTM(latitude, longitude);
  const hasMsl = mslAltitude != null && Number.isFinite(mslAltitude);

  // Expo documents altitude as WGS84 ellipsoidal height. mslAltitude is only
  // supplied on supported OS versions. Never convert between them by guessing.
  const z = hasMsl ? mslAltitude : altitude;
  const zDatum = z == null ? null : hasMsl ? "MSL" : "WGS84_ELLIPSOID";

  // Expo documents altitudeAccuracy as applying to MSL altitude on iOS. On
  // Android, do not reuse ellipsoid accuracy as MSL accuracy without a native
  // mslAltitudeAccuracy field; keep it unknown instead.
  const verticalAccuracyM = hasMsl && Platform.OS === "android" ? null : altitudeAccuracy;

  return {
    latitude,
    longitude,
    x: utm.easting,
    y: utm.northing,
    z,
    zDatum,
    ellipsoidalHeightM: altitude,
    mslAltitudeM: mslAltitude,
    verticalAccuracyM,
    horizontalAccuracyM: accuracy,
    crs: `WGS 84 / UTM zone ${utm.zone}${utm.hemisphere}`,
    capturedAt: new Date(location.timestamp).toISOString(),
  };
}

/**
 * Start these watchers from a mounted screen/component.
 * True north is preferred when provided; otherwise magnetic north is used and
 * the reference is included so callers can label the displayed value.
 */
export function useCompassAndElevation(): SensorState {
  const [state, setState] = useState<SensorState>({ position: null, compass: null, error: null });
  const headingFilter = useRef(new CircularHeadingFilter(5));
  const previousReference = useRef<CompassSample["reference"] | null>(null);

  useEffect(() => {
    let cancelled = false;
    let positionSubscription: Location.LocationSubscription | null = null;
    let headingSubscription: Location.LocationSubscription | null = null;

    const start = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status !== "granted") {
          if (!cancelled) setState((current) => ({ ...current, error: "مجوز مکان داده نشد." }));
          return;
        }

        positionSubscription = await Location.watchPositionAsync(
          {
            accuracy: Location.Accuracy.BestForNavigation,
            timeInterval: 1000,
            distanceInterval: 0,
          },
          (location) => {
            if (cancelled) return;
            try {
              setState((current) => ({ ...current, position: toSurveyPosition(location), error: null }));
            } catch (error) {
              // UTM is only defined in its supported latitude range; keep the
              // latest valid sample rather than presenting invalid coordinates.
              setState((current) => ({
                ...current,
                error: error instanceof Error ? error.message : "مختصات قابل تبدیل به UTM نیست.",
              }));
            }
          }
        );
        if (cancelled) {
          positionSubscription.remove();
          return;
        }

        headingSubscription = await Location.watchHeadingAsync((heading) => {
          if (cancelled || !Number.isFinite(heading.magHeading)) return;
          const hasTrueHeading = Number.isFinite(heading.trueHeading) && heading.trueHeading >= 0;
          const reference: CompassSample["reference"] = hasTrueHeading ? "true_north" : "magnetic_north";
          const rawDegrees = hasTrueHeading ? heading.trueHeading : heading.magHeading;

          if (previousReference.current !== reference) headingFilter.current.reset();
          previousReference.current = reference;

          const calibration = Math.max(0, Math.min(3, Math.round(heading.accuracy))) as CompassSample["calibration"];
          setState((current) => ({
            ...current,
            compass: { degrees: headingFilter.current.push(rawDegrees), reference, calibration },
            error: null,
          }));
        });

        if (cancelled) headingSubscription.remove();
      } catch (error) {
        positionSubscription?.remove();
        headingSubscription?.remove();
        if (!cancelled) {
          setState((current) => ({
            ...current,
            error: error instanceof Error ? error.message : "حسگر مکان یا قطب‌نما در دسترس نیست.",
          }));
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      positionSubscription?.remove();
      headingSubscription?.remove();
    };
  }, []);

  return state;
}

/* Example use in a React Native screen:

const { position, compass, error } = useCompassAndElevation();

// Show position.x/y in meters and position.z with its datum, e.g.:
// `${position.z?.toFixed(2) ?? "—"} m (${position.zDatum ?? "بدون ارتفاع"})`
// Show compass.degrees with compass.reference and calibration; do not call
// location.coords.heading a compass heading (it is course/direction of travel).
*/
