import { requireOptionalNativeModule } from "expo-modules-core";
import type { EventSubscription } from "expo";
import type { GnssSatelliteStatusEvent, GnssTelemetryNativeApi, RadioDevice, UsbPermissionEvent } from "./RahyaabGnssTelemetry.types";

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

export async function requestRadioPermissions() {
  if (!nativeModule) throw new Error("ماژول بومی فقط در Android نصب‌شده در دسترس است.");
  return nativeModule.requestRadioPermissions();
}

export async function scanBluetooth(): Promise<RadioDevice[]> {
  if (!nativeModule) throw new Error("اسکن Bluetooth به برنامهٔ Android بومی نیاز دارد.");
  return nativeModule.scanBluetooth();
}

export async function pairBluetooth(address: string): Promise<boolean> {
  if (!nativeModule) throw new Error("جفت‌سازی Bluetooth به برنامهٔ Android بومی نیاز دارد.");
  return nativeModule.pairBluetooth(address);
}

export async function listUsbDevices(): Promise<RadioDevice[]> {
  if (!nativeModule) throw new Error("فهرست USB به برنامهٔ Android بومی نیاز دارد.");
  return nativeModule.listUsbDevices();
}

export async function requestUsbPermission(deviceId: string): Promise<boolean> {
  if (!nativeModule) throw new Error("مجوز USB به برنامهٔ Android بومی نیاز دارد.");
  return nativeModule.requestUsbPermission(deviceId);
}

export function addUsbPermissionListener(listener: (event: UsbPermissionEvent) => void): EventSubscription | null {
  return nativeModule?.addListener("onUsbPermission", listener) ?? null;
}
