import * as base64 from "base-64";

export type NtripConfig = {
  host: string;
  port: number;
  mountpoint: string;
  username: string;
  password: string;
  sendGga: boolean;
  useTls: boolean;
  protocolVersion: "v1" | "v2";
};

export type NtripMountpoint = { mountpoint: string; format: string; network: string; country: string; latitude: number | null; longitude: number | null; requiresGga: boolean };

export function validateNtripConfig(config: NtripConfig, sourceTable = false): string | null {
  if (!config.host.trim()) return "نشانی یا IP کستر را وارد کنید.";
  if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) return "درگاه باید عددی بین ۱ و ۶۵۵۳۵ باشد.";
  if (!sourceTable && !config.mountpoint.trim()) return "نام mountpoint را وارد کنید.";
  if (config.mountpoint.trim() && /[\s/\\?#]/.test(config.mountpoint.trim())) return "نام mountpoint نباید فاصله یا جداکنندهٔ مسیر داشته باشد.";
  if (!sourceTable && !config.username.trim()) return "نام کاربری سرویس را وارد کنید.";
  return null;
}

function toLatin1(value: string): string {
  return encodeURIComponent(value).replace(/%([0-9A-F]{2})/g, (_match, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}

export function buildNtripRequest(config: NtripConfig, sourceTable = false): string {
  const host = config.host.trim().replace(/^\[|\]$/g, "");
  const authority = host.includes(":") ? `[${host}]:${config.port}` : `${host}:${config.port}`;
  const authorization = config.username ? `Authorization: Basic ${base64.encode(toLatin1(`${config.username}:${config.password}`))}` : "";
  const lines = [`GET ${sourceTable || !config.mountpoint.trim() ? "/" : `/${config.mountpoint.trim()}`} HTTP/${config.protocolVersion === "v1" ? "1.0" : "1.1"}`];
  if (config.protocolVersion === "v2") {
    lines.push(`Host: ${authority}`, "Ntrip-Version: Ntrip/2.0", "Accept: */*", "Connection: keep-alive");
  }
  lines.push("User-Agent: NTRIP Rahyaab/1.0");
  if (authorization) lines.push(authorization);
  lines.push("", "");
  return lines.join("\r\n");
}

export function parseNtripMountpoints(body: string): NtripMountpoint[] {
  return body.split(/\r?\n/).flatMap((line) => {
    if (!line.startsWith("STR;")) return [];
    const fields = line.split(";");
    const numberOrNull = (value: string | undefined) => value && Number.isFinite(Number(value)) ? Number(value) : null;
    const mountpoint = fields[1]?.trim();
    if (!mountpoint) return [];
    return [{ mountpoint, format: fields[3] || "نامشخص", network: fields[7] || "", country: fields[8] || "", latitude: numberOrNull(fields[9]), longitude: numberOrNull(fields[10]), requiresGga: fields[11] === "1" }];
  });
}

export function decodeSourceTableResponse(bytes: Uint8Array): string | null {
  const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const icy = text.match(/^SOURCETABLE\s+200[^\r\n]*\r?\n/i);
  if (icy) return text.slice(icy[0].length);
  const headerEnd = text.indexOf("\r\n\r\n");
  if (headerEnd < 0) return null;
  const status = text.slice(0, text.indexOf("\r\n"));
  if (!/^HTTP\/\d(?:\.\d)?\s+200\b/i.test(status)) return null;
  return text.slice(headerEnd + 4);
}

export type NtripHandshake = { accepted: boolean; message: string; headerBytes: number; initialPayloadBytes: number };

export function parseNtripHandshake(bytes: Uint8Array): NtripHandshake | null {
  const text = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const firstLineEnd = text.indexOf("\r\n");
  if (firstLineEnd < 0) return null;
  const firstLine = text.slice(0, firstLineEnd).trim();
  const isIcy = /^ICY\s+200\b/i.test(firstLine);
  const headerEnd = text.indexOf("\r\n\r\n");
  const hasHttpHeaders = headerEnd >= 0;
  if (!isIcy && !hasHttpHeaders) return null;
  const end = isIcy ? firstLineEnd + 2 : headerEnd + 4;
  const accepted = isIcy || /^HTTP\/\d(?:\.\d)?\s+200\b/i.test(firstLine);
  let message = "پاسخ کستر قابل تشخیص نیست.";
  if (accepted) message = "اتصال کستر برقرار شد؛ جریان تصحیحات دریافت می‌شود.";
  else if (/\s401\b|\s403\b/.test(firstLine)) message = "احراز هویت رد شد؛ نام کاربری، گذرواژه یا دسترسی mountpoint را بررسی کنید.";
  else if (/\s404\b/.test(firstLine)) message = "mountpoint پیدا نشد؛ نام آن را از اپراتور سرویس بررسی کنید.";
  else if (/sourcetable/i.test(firstLine)) message = "کستر جدول mountpoint فرستاد؛ نام mountpoint را انتخاب کنید، نه مسیر جدول را.";
  else message = `کستر اتصال را نپذیرفت (${firstLine.slice(0, 120)}).`;
  return { accepted, message, headerBytes: end, initialPayloadBytes: Math.max(0, bytes.byteLength - end) };
}

function coordinate(value: number, latitude: boolean): { value: string; hemisphere: string } {
  const hemisphere = latitude ? (value < 0 ? "S" : "N") : (value < 0 ? "W" : "E");
  const absolute = Math.abs(value);
  const degrees = Math.floor(absolute);
  const minutes = (absolute - degrees) * 60;
  const degreeWidth = latitude ? 2 : 3;
  return { value: `${String(degrees).padStart(degreeWidth, "0")}${minutes.toFixed(4).padStart(7, "0")}`, hemisphere };
}

export function buildGgaSentence(latitude: number, longitude: number, altitudeMeters = 0, now = new Date()): string {
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
    throw new RangeError("مختصات برای ساخت پیام GGA معتبر نیست.");
  }
  const lat = coordinate(latitude, true);
  const lon = coordinate(longitude, false);
  const time = `${String(now.getUTCHours()).padStart(2, "0")}${String(now.getUTCMinutes()).padStart(2, "0")}${String(now.getUTCSeconds()).padStart(2, "0")}.00`;
  const body = `GPGGA,${time},${lat.value},${lat.hemisphere},${lon.value},${lon.hemisphere},1,08,1.0,${Number.isFinite(altitudeMeters) ? altitudeMeters.toFixed(1) : "0.0"},M,0.0,M,,`;
  let checksum = 0;
  for (const character of body) checksum ^= character.charCodeAt(0);
  return `$${body}*${checksum.toString(16).toUpperCase().padStart(2, "0")}\r\n`;
}
