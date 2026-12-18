import type { EventSubscription } from "expo";

export type GnssSatellite = {
  svid: number;
  constellation: "GPS" | "SBAS" | "GLONASS" | "QZSS" | "BEIDOU" | "GALILEO" | "IRNSS" | "UNKNOWN";
  cn0DbHz: number;
  elevationDegrees: number;
  azimuthDegrees: number;
  usedInFix: boolean;
};

export type GnssSatelliteStatusEvent = {
  satellites: GnssSatellite[];
  visibleCount: number;
  usedInFixCount: number;
  timestampMs: number;
};

export type GnssTelemetryNativeApi = {
  start(): Promise<boolean>;
  stop(): Promise<void>;
  addListener(
    eventName: "onSatelliteStatus",
    listener: (event: GnssSatelliteStatusEvent) => void,
  ): EventSubscription;
};
