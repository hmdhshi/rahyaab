import { Buffer } from "buffer";
import TcpSocket from "react-native-tcp-socket";
import { buildGgaSentence, buildNtripRequest, decodeSourceTableResponse, parseNtripHandshake, parseNtripMountpoints, type NtripConfig, type NtripMountpoint } from "./ntrip-protocol";

type Fix = { latitude: number; longitude: number; altitude: number | null } | null;
type Listener = { onState: (state: "connecting" | "receiving" | "closed" | "error", message: string) => void; onBytes: (count: number) => void };

export type NtripSession = { disconnect: () => void; updateFix: (fix: Fix) => void };
export type NtripSourceTableSession = { cancel: () => void };
export type SourceTableListener = { onResult: (mountpoints: NtripMountpoint[]) => void; onError: (message: string) => void };

export function fetchNtripSourceTable(config: NtripConfig, listener: SourceTableListener): NtripSourceTableSession {
  const options = { host: config.host.trim().replace(/^\[|\]$/g, ""), port: config.port, connectTimeout: 15000, reuseAddress: true };
  let socket: ReturnType<typeof TcpSocket.createConnection>;
  const connected = () => socket.write(buildNtripRequest(config, true));
  socket = config.useTls ? TcpSocket.connectTLS({ ...options, tlsCheckValidity: true }, connected) : TcpSocket.createConnection(options, connected);
  let response = Buffer.alloc(0);
  let settled = false;
  const finish = (error?: string) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    if (error) listener.onError(error);
    else {
      const body = decodeSourceTableResponse(response);
      if (body === null) listener.onError("پاسخ caster جدول Sourcetable معتبر نیست.");
      else {
        const mountpoints = parseNtripMountpoints(body);
        if (mountpoints.length) listener.onResult(mountpoints);
        else listener.onError("جدول دریافت شد، اما رکورد STR قابل انتخابی در آن نبود.");
      }
    }
    socket.destroy();
  };
  const timer = setTimeout(() => finish("دریافت جدول mountpointها بیش از حد طول کشید."), 20000);
  socket.on("data", (data) => {
    response = Buffer.concat([response, Buffer.isBuffer(data) ? data : Buffer.from(data, "binary")]);
    if (response.length > 2_000_000) { finish("حجم Sourcetable از حد مجاز ۲ مگابایت بیشتر شد."); return; }
    const text = response.toString("latin1");
    if (/\bENDSOURCETABLE\b/i.test(text)) finish();
    else if (/^HTTP\/\d(?:\.\d)?\s+(401|403|404)\b/im.test(text)) finish("caster دسترسی به جدول را رد کرد؛ اعتبارنامه یا مجوز حساب را بررسی کنید.");
  });
  socket.on("error", (error) => finish(`خطای شبکه هنگام دریافت Sourcetable: ${error.message}`));
  socket.on("close", () => { if (!settled) finish(); });
  socket.setTimeout(20000);
  socket.on("timeout", () => finish("اتصال به caster هنگام دریافت جدول timeout شد."));
  return { cancel: () => { if (!settled) { settled = true; clearTimeout(timer); socket.destroy(); } } };
}

export function connectNtrip(config: NtripConfig, listener: Listener): NtripSession {
  const options = { host: config.host.trim().replace(/^\[|\]$/g, ""), port: config.port, connectTimeout: 15000, reuseAddress: true };
  const onConnected = () => {
    socket.setKeepAlive(true);
    socket.setNoDelay(true);
    socket.write(buildNtripRequest(config));
  };
  const socket = config.useTls
    ? TcpSocket.connectTLS({ ...options, tlsCheckValidity: true }, onConnected)
    : TcpSocket.createConnection(options, onConnected);
  let handshakeComplete = false;
  let receivedBytes = 0;
  let headerBuffer: number[] = [];
  let latestFix: Fix = null;
  let closed = false;
  let terminalError = false;
  let ggaTimer: ReturnType<typeof setInterval> | null = null;

  const sendGga = () => {
    if (!config.sendGga || !handshakeComplete || !latestFix || socket.destroyed) return;
    try {
      socket.write(buildGgaSentence(latestFix.latitude, latestFix.longitude, latestFix.altitude ?? 0));
    } catch { /* Keep the correction stream alive if the fix is temporarily unavailable. */ }
  };

  socket.on("data", (data) => {
    const chunk = Buffer.isBuffer(data) ? data : Buffer.from(data, "binary");
    if (!handshakeComplete) {
      headerBuffer.push(...chunk);
      if (headerBuffer.length > 65536) {
        terminalError = true;
        listener.onState("error", "پاسخ اولیهٔ کستر بیش از حد بزرگ است.");
        socket.destroy();
        return;
      }
      const handshake = parseNtripHandshake(Uint8Array.from(headerBuffer));
      if (!handshake) return;
      handshakeComplete = handshake.accepted;
      if (!handshake.accepted) {
        terminalError = true;
        listener.onState("error", handshake.message);
        socket.destroy();
        return;
      }
      receivedBytes += handshake.initialPayloadBytes;
      listener.onState("receiving", handshake.message);
      listener.onBytes(receivedBytes);
      if (config.sendGga) {
        sendGga();
        ggaTimer = setInterval(sendGga, 10000);
      }
      return;
    }
    receivedBytes += chunk.length;
    listener.onBytes(receivedBytes);
  });

  socket.on("error", (error) => {
    if (!closed) {
      terminalError = true;
      listener.onState("error", `خطای شبکه: ${error.message}`);
    }
  });
  socket.on("timeout", () => {
    terminalError = true;
    listener.onState("error", "اتصال بدون دریافت داده بیش از حد منتظر ماند.");
    socket.destroy();
  });
  socket.setTimeout(45000);
  socket.on("close", () => {
    closed = true;
    if (ggaTimer) clearInterval(ggaTimer);
    if (!terminalError) listener.onState("closed", "اتصال کستر بسته شد.");
  });

  return {
    disconnect: () => {
      if (ggaTimer) clearInterval(ggaTimer);
      closed = true;
      socket.destroy();
    },
    updateFix: (fix) => { latestFix = fix; },
  };
}
