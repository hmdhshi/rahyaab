import { useEffect, useMemo, useRef, useState } from "react";
import * as Location from "expo-location";
import {
  addSatelliteStatusListener,
  isGnssTelemetryAvailable,
  startGnssTelemetry,
  stopGnssTelemetry,
  type GnssSatellite,
  type GnssSatelliteStatusEvent,
} from "@/modules/gnss-telemetry";
import { computeDop } from "@/lib/gnss-quality";

export type LiveCompass = {
  degrees: number;
  reference: "true_north" | "magnetic_north";
  magneticDeclinationDegrees: number | null;
  calibration: 0 | 1 | 2 | 3;
};

export type SatelliteState = "idle" | "unsupported" | "starting" | "listening" | "error";

const normalizeDegrees = (value: number) => ((value % 360) + 360) % 360;

function circularMean(samples: number[]): number | null {
  if (!samples.length) return null;
  const radians = samples.map((degrees) => (normalizeDegrees(degrees) * Math.PI) / 180);
  const sin = radians.reduce((sum, value) => sum + Math.sin(value), 0);
  const cos = radians.reduce((sum, value) => sum + Math.cos(value), 0);
  if (Math.hypot(sin, cos) < 1e-6) return null;
  return normalizeDegrees((Math.atan2(sin, cos) * 180) / Math.PI);
}

/** compassEnabled is true after foreground location permission has been granted.
 * Satellite status additionally requires an active continuous location watch.
 */
export function useLiveGnss(compassEnabled: boolean, satelliteEnabled: boolean) {
  const [compass, setCompass] = useState<LiveCompass | null>(null);
  const [compassError, setCompassError] = useState<string | null>(null);
  const headingHistory = useRef<number[]>([]);
  const previousReference = useRef<LiveCompass["reference"] | null>(null);
  const [satelliteEvent, setSatelliteEvent] = useState<GnssSatelliteStatusEvent | null>(null);
  const [satelliteState, setSatelliteState] = useState<SatelliteState>("idle");

  useEffect(() => {
    if (!compassEnabled) {
      setCompass(null);
      setCompassError(null);
      headingHistory.current = [];
      previousReference.current = null;
      return;
    }

    let cancelled = false;
    let subscription: Location.LocationSubscription | null = null;
    void Location.watchHeadingAsync((heading) => {
      if (cancelled || !Number.isFinite(heading.magHeading)) return;
      const trueAvailable = Number.isFinite(heading.trueHeading) && heading.trueHeading >= 0;
      const reference: LiveCompass["reference"] = trueAvailable ? "true_north" : "magnetic_north";
      const value = trueAvailable ? heading.trueHeading : heading.magHeading;
      const magneticDeclinationDegrees = trueAvailable && Number.isFinite(heading.magHeading) && heading.magHeading >= 0
        ? ((heading.trueHeading - heading.magHeading + 540) % 360) - 180
        : null;
      const calibration = Math.max(0, Math.min(3, Math.round(heading.accuracy))) as LiveCompass["calibration"];
      if (previousReference.current !== reference) headingHistory.current = [];
      previousReference.current = reference;
      headingHistory.current = [...headingHistory.current, normalizeDegrees(value)].slice(-5);
      const degrees = circularMean(headingHistory.current);
      if (degrees != null) setCompass({ degrees, reference, magneticDeclinationDegrees, calibration });
      setCompassError(null);
    })
      .then((created) => {
        if (cancelled) created.remove();
        else subscription = created;
      })
      .catch((error: unknown) => {
        if (!cancelled) setCompassError(error instanceof Error ? error.message : "قطب‌نما در دسترس نیست.");
      });

    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [compassEnabled]);

  useEffect(() => {
    if (!satelliteEnabled) {
      setSatelliteEvent(null);
      setSatelliteState("idle");
      return;
    }
    if (!isGnssTelemetryAvailable) {
      setSatelliteState("unsupported");
      setSatelliteEvent(null);
      return;
    }

    let cancelled = false;
    setSatelliteState("starting");
    const subscription = addSatelliteStatusListener((event) => {
      if (!cancelled) setSatelliteEvent(event);
    });

    void startGnssTelemetry()
      .then((started) => {
        if (cancelled) {
          void stopGnssTelemetry();
        } else {
          setSatelliteState(started ? "listening" : "error");
        }
      })
      .catch(() => {
        if (!cancelled) setSatelliteState("error");
      });

    return () => {
      cancelled = true;
      subscription?.remove();
      void stopGnssTelemetry();
    };
  }, [satelliteEnabled]);

  const satellites: GnssSatellite[] = satelliteEvent?.satellites ?? [];
  const dop = useMemo(() => computeDop(satellites), [satellites]);

  return { compass, compassError, satellites, satelliteEvent, satelliteState, dop };
}
