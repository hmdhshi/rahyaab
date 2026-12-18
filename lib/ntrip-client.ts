import type { NtripConfig } from "./ntrip-protocol";

type Fix = { latitude: number; longitude: number; altitude: number | null } | null;
type Listener = { onState: (state: "connecting" | "receiving" | "closed" | "error", message: string) => void; onBytes: (count: number) => void };
export type NtripSession = { disconnect: () => void; updateFix: (fix: Fix) => void };

export function connectNtrip(_config: NtripConfig, listener: Listener): NtripSession {
  listener.onState("error", "اتصال TCP فقط در ساخت native Android با ماژول شبکه فعال است؛ پیش‌نمایش وب اتصال مستقیم caster ندارد.");
  return { disconnect: () => undefined, updateFix: () => undefined };
}
