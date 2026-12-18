import { requireOptionalNativeModule } from "expo-modules-core";
import type { EventSubscription } from "expo";
import type { GnssSatelliteStatusEvent, GnssTelemetryNativeApi } from "./RahyaabGnssTelemetry.types";

const nativeModule = requireOptionalNativeModule<GnssTelemetryNativeApi>("RahyaabGnssTelemetry");

export const isGnssTelemetryAvailable = nativeModule !== null;

export function addSatelliteStatusListener(
  listener: (event: GnssSatelliteStatusEvent) => void,
): EventSubscription | null {
  return nativeModule?.addListener("onSatelliteStatus", listener) ?? null;
}

export async function startGnssTelemetry(): Promise<boolean> {
  if (!nativeModule) return false;
  return nativeModule.start();
}

export async function stopGnssTelemetry(): Promise<void> {
  if (nativeModule) await nativeModule.stop();
}
