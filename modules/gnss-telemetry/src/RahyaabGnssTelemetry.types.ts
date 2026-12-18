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

export type RadioDevice = { id: string; name: string; transport: "bluetooth" | "usb"; bluetoothMode?: "classic" | "ble"; paired?: boolean; vendorId?: number; productId?: number; hasPermission?: boolean };
export type UsbPermissionEvent = { deviceId: string; granted: boolean };

export type GnssTelemetryNativeApi = {
  start(): Promise<boolean>;
  stop(): Promise<void>;
  requestRadioPermissions(): Promise<{ status?: string; granted?: boolean; permissions?: Record<string, { status?: string; granted?: boolean }> }>;
  scanBluetooth(): Promise<RadioDevice[]>;
  pairBluetooth(address: string): Promise<boolean>;
  listUsbDevices(): Promise<RadioDevice[]>;
  requestUsbPermission(deviceId: string): Promise<boolean>;
  addListener(eventName: "onSatelliteStatus", listener: (event: GnssSatelliteStatusEvent) => void): EventSubscription;
  addListener(eventName: "onUsbPermission", listener: (event: UsbPermissionEvent) => void): EventSubscription;
};
