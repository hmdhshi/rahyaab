import type { NtripConfig } from "./ntrip-protocol";

export type NtripProfile = {
  id: string;
  name: string;
  config: NtripConfig;
};

export type NtripProfileStore = {
  version: 2;
  selectedId: string;
  profiles: NtripProfile[];
};

export const NTRIP_PROFILES_VERSION = 2 as const;

export function isNtripConfig(value: unknown): value is NtripConfig {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<NtripConfig>;
  return typeof item.host === "string"
    && typeof item.port === "number"
    && typeof item.mountpoint === "string"
    && typeof item.username === "string"
    && typeof item.password === "string"
    && typeof item.sendGga === "boolean"
    && typeof item.useTls === "boolean"
    && (item.protocolVersion === "v1" || item.protocolVersion === "v2");
}

export function migrateNtripProfileStore(raw: string | null): NtripProfileStore | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const value = parsed as Record<string, unknown>;
    if (value.version === NTRIP_PROFILES_VERSION && Array.isArray(value.profiles)) {
      const profiles = value.profiles.flatMap((entry): NtripProfile[] => {
        if (!entry || typeof entry !== "object") return [];
        const profile = entry as Partial<NtripProfile>;
        if (typeof profile.id !== "string" || !profile.id || typeof profile.name !== "string" || !profile.name.trim() || !isNtripConfig(profile.config)) return [];
        return [{ id: profile.id, name: profile.name.trim().slice(0, 48), config: profile.config }];
      });
      if (!profiles.length) return null;
      const selectedId = typeof value.selectedId === "string" && profiles.some((profile) => profile.id === value.selectedId)
        ? value.selectedId
        : profiles[0]!.id;
      return { version: NTRIP_PROFILES_VERSION, selectedId, profiles };
    }
    // Legacy UI stored its port TextInput value as a string under the v1 key.
    const legacy = parsed as Partial<NtripConfig> & { port?: number | string };
    const legacyPort = typeof legacy.port === "string" && /^\d+$/.test(legacy.port) ? Number(legacy.port) : legacy.port;
    const normalizedLegacy = { ...legacy, port: legacyPort };
    if (isNtripConfig(normalizedLegacy)) {
      return {
        version: NTRIP_PROFILES_VERSION,
        selectedId: "legacy-default",
        profiles: [{ id: "legacy-default", name: "پروفایل واردشده", config: normalizedLegacy }],
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function serializeNtripProfileStore(store: NtripProfileStore): string {
  return JSON.stringify({ ...store, version: NTRIP_PROFILES_VERSION });
}
