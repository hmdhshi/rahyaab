import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View, useWindowDimensions } from "react-native";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { C, InfoTip } from "@/components/survey-ui";
import { useSurvey, type CurrentFix } from "@/components/survey-provider";
import GoogleSurveyMap from "@/components/GoogleSurveyMap";
import { isUTMDomainValid, toUTM } from "@/lib/surveying";

type CaptureMode = "off" | "manual" | "polygon";
function fixFromLocation(position: Location.LocationObject): CurrentFix {
  return { latitude: position.coords.latitude, longitude: position.coords.longitude, altitude: position.coords.altitude, accuracy: position.coords.accuracy, speed: position.coords.speed, capturedAt: new Date(position.timestamp).toISOString() };
}
function ToolButton({ icon, label, active, onPress, disabled = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; active?: boolean; onPress: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ width: 58, minHeight: 60, borderRadius: 19, alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: active ? C.greenDeep : "rgba(255,255,255,.97)", borderWidth: 1, borderColor: active ? C.lime : "#E1E9E2", opacity: disabled ? 0.45 : pressed ? 0.76 : 1, elevation: 6, shadowColor: "#17382F", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } })}>
    <Ionicons name={icon} size={22} color={active ? "#FFFFFF" : C.greenDeep} />
    <Text style={{ color: active ? "#FFFFFF" : C.greenDeep, fontSize: 9, fontWeight: "800" }}>{label}</Text>
  </Pressable>;
}
export default function CaptureScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { points, shapes, currentFix, setCurrentFix, addPoint, removePoint, createShape, updateShape, ready, storageError, ntripStatus } = useSurvey();
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [message, setMessage] = useState("");
  const [mode, setMode] = useState<CaptureMode>("off");
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [mapError, setMapError] = useState("");
  const [mapCenter, setMapCenter] = useState<{ latitude: number; longitude: number } | null>(() => currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude } : points[0] ? { latitude: points[0].latitude, longitude: points[0].longitude } : null);
  const [recenterPosition, setRecenterPosition] = useState<{ latitude: number; longitude: number } | null>(null);
  const subscription = useRef<Location.LocationSubscription | null>(null);
  const autoPolygonId = useRef<string | null>(null);
  const hasInitializedMap = useRef(Boolean(mapCenter));
  const compact = width < 390;
  const mapPoints = points;
  const mapFixLabel = ntripStatus === "receiving" ? "GPS گوشی · جریان NTRIP دریافت می‌شود؛ RTK تأیید نشده" : "GPS گوشی · RTK تأیید نشده";
  const draftPoints = useMemo(() => draftIds.map((id) => points.find((point) => point.id === id)).filter((point): point is NonNullable<typeof point> => Boolean(point)), [draftIds, points]);
  const utm = currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude) ? toUTM(currentFix.latitude, currentFix.longitude) : null;
  const applyFix = useCallback((fix: CurrentFix) => {
    setCurrentFix(fix);
    if (!hasInitializedMap.current) {
      hasInitializedMap.current = true;
      const next = { latitude: fix.latitude, longitude: fix.longitude };
      setMapCenter(next);
      setRecenterPosition(next);
    }
  }, [setCurrentFix]);

  useEffect(() => () => subscription.current?.remove(), []);

  const startWatch = useCallback(async () => {
    if (subscription.current) return;
    try {
      subscription.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 1, timeInterval: 1000 }, (position) => {
        const fix = fixFromLocation(position);
        if (isUTMDomainValid(fix.latitude, fix.longitude)) applyFix(fix);
      });
      setWatching(true);
    } catch { setMessage("دریافت خودکار موقعیت شروع نشد؛ از دکمهٔ مکان‌یابی استفاده کنید."); }
  }, [applyFix]);
  useEffect(() => {
    let mounted = true;
    void Location.getForegroundPermissionsAsync().then((permission) => { if (mounted && permission.status === "granted") void startWatch(); }).catch(() => undefined);
    return () => { mounted = false; };
  }, [startWatch]);

  const captureOnce = useCallback(async () => {
    setBusy(true); setMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") { setMessage("برای دریافت موقعیت، مجوز مکان‌یابی هنگام استفاده از برنامه را فعال کنید."); return null; }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const fix = fixFromLocation(position);
      if (!isUTMDomainValid(fix.latitude, fix.longitude)) { setCurrentFix(null); setMessage("موقعیت خارج از محدودهٔ معتبر UTM است."); return null; }
      applyFix(fix); return fix;
    } catch { setMessage("موقعیت دریافت نشد؛ GPS و مجوز مکان‌یابی را بررسی کنید."); return null; }
    finally { setBusy(false); }
  }, [applyFix]);

  const appendPolygonVertex = (pointId: string) => {
    setDraftIds((ids) => {
      const next = [...ids, pointId];
      if (next.length >= 3) {
        const existing = autoPolygonId.current ? shapes.find((shape) => shape.id === autoPolygonId.current && shape.kind === "polygon") : undefined;
        if (existing) updateShape(existing.id, next);
        else { const created = createShape("polygon", next); if (created) autoPolygonId.current = created.id; }
      }
      return next;
    });
  };
  const recordPoint = async () => {
    if (!ready || busy) return;
    const fix = currentFix ?? await captureOnce();
    if (!fix || !isUTMDomainValid(fix.latitude, fix.longitude)) return;
    const point = addPoint(fix, undefined, "phone");
    if (mode === "polygon") appendPolygonVertex(point.id);
    setMessage(`${point.name} ثبت شد.${mode === "polygon" ? " به پلیگون افزوده شد." : ""}`);
  };
  const mapTap = (latitude: number, longitude: number) => {
    if (mode === "off") return;
    const point = addPoint({ latitude, longitude, altitude: null, accuracy: null, capturedAt: new Date().toISOString() }, undefined, "manual");
    if (mode === "polygon") appendPolygonVertex(point.id);
    setMessage(mode === "polygon" ? `رأس ${point.name} ثبت شد؛ پلیگون خودکار به‌روزرسانی شد.` : `نقطهٔ دستی ${point.name} ثبت شد.`);
  };
  const undoLastPoint = () => {
    const last = points[points.length - 1];
    if (!last) { setMessage("نقطه‌ای برای بازگشت وجود ندارد."); return; }
    removePoint(last.id);
    setDraftIds((ids) => ids.filter((id) => id !== last.id));
    setMessage(`${last.name} حذف شد و پلیگون به‌روزرسانی شد.`);
  };
  const exitCaptureMode = () => { setMode("off"); setDraftIds([]); autoPolygonId.current = null; setMessage("از حالت ثبت نقطه خارج شدید."); };

  const toggleWatch = async () => {
    if (watching) { subscription.current?.remove(); subscription.current = null; setWatching(false); return; }
    setBusy(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") { setMessage("مجوز مکان‌یابی لازم است."); return; }
      subscription.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 1, timeInterval: 1200 }, (position) => {
        const fix = fixFromLocation(position);
        if (isUTMDomainValid(fix.latitude, fix.longitude)) applyFix(fix);
      });
      setWatching(true);
    } catch { setMessage("شروع برداشت زنده ناموفق بود."); }
    finally { setBusy(false); }
  };

  return <View style={{ flex: 1, backgroundColor: "#E8EEE8" }}>
    <GoogleSurveyMap initialCenter={mapCenter} points={mapPoints} draftPoints={draftPoints.length >= 3 ? [] : draftPoints} shapes={shapes} draftIsPolygon={true} drawMode={mode !== "off"} onMapTap={mapTap} onLoadError={setMapError} height="100%" recenterPosition={recenterPosition} currentFix={currentFix} fixLabel={mapFixLabel} />
    <View pointerEvents="box-none" style={{ position: "absolute", top: 10, left: 12, right: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <View style={{ backgroundColor: "rgba(21,56,47,.94)", paddingHorizontal: 13, paddingVertical: 10, borderRadius: 17, gap: 3, borderWidth: 1, borderColor: "rgba(255,255,255,.16)" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "900", textAlign: "right" }}>رَه‌یاب · برداشت</Text><InfoTip title="راهنمای صفحه برداشت" body="ابزارهای کنار نقشه برای مکان‌یابی، ثبت نقطه، ثبت دستی و ترسیم پلیگون هستند. برای ساخت پلیگون، حالت پلیگون را فعال کنید و رأس‌ها را روی نقشه ثبت کنید؛ از رأس سوم به بعد پلیگون و مساحت/محیط آن خودکار ذخیره و به‌روزرسانی می‌شود. دکمه حذف آخرین، نقطه آخر را برمی‌گرداند. مختصات زنده از منبع موقعیت فعلی دستگاه می‌آید." /></View>
        <Text style={{ color: "#C9D9D0", fontSize: 10, textAlign: "right" }}>{`${watching ? "موقعیت‌یابی زنده" : "موقعیت‌یابی"} · فیکس: GPS گوشی${ntripStatus === "receiving" ? " · NTRIP در حال دریافت (بدون تأیید RTK)" : ""}`}</Text>
      </View>
      <Pressable onPress={() => router.push("/(tabs)/receiver")} style={{ width: 43, height: 43, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF", elevation: 4 }}><Ionicons name="radio-outline" size={21} color={C.greenDeep} /></Pressable>
    </View>

    <View pointerEvents="box-none" style={{ position: "absolute", right: 10, top: "27%", gap: 9, alignItems: "center" }}>
      <ToolButton icon="locate" label="مکان من" onPress={() => { void captureOnce().then((fix) => { if (fix) setRecenterPosition({ latitude: fix.latitude, longitude: fix.longitude }); }); }} disabled={busy} />
      <ToolButton icon="add-circle" label="ثبت نقطه" onPress={() => { void recordPoint(); }} disabled={!ready || busy} />
      <ToolButton icon="hand-left-outline" label="نقطه دستی" active={mode === "manual"} onPress={() => { setDraftIds([]); setMode((value) => value === "manual" ? "off" : "manual"); }} />
      <ToolButton icon="shapes-outline" label="پلیگون" active={mode === "polygon"} onPress={() => { setDraftIds([]); setMode((value) => value === "polygon" ? "off" : "polygon"); }} />
      {mode !== "off" ? <ToolButton icon="arrow-undo" label="برگشت" onPress={exitCaptureMode} /> : null}
      <ToolButton icon="backspace-outline" label="حذف آخرین" onPress={undoLastPoint} disabled={!points.length} />
      <ToolButton icon="pulse-outline" label={watching ? "توقف زنده" : "برداشت زنده"} active={watching} onPress={() => { void toggleWatch(); }} disabled={busy} />
      <ToolButton icon="options-outline" label="ابزارها" onPress={() => router.push("/(tabs)/map")} />
    </View>

    <View pointerEvents="box-none" style={{ position: "absolute", left: 12, right: 82, bottom: 12, gap: 7 }}>
      <View style={{ backgroundColor: "rgba(18,48,40,.96)", borderRadius: 20, padding: 13, gap: 8, borderWidth: 1, borderColor: "rgba(255,255,255,.14)", elevation: 8 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={{ color: "#D5E4DB", fontSize: 10 }}>{points.length} نقطه · {shapes.length} هندسه</Text><InfoTip title="وضعیت پروژه" body="تعداد نقاط و هندسه‌های ذخیره‌شده در پروژه جاری را نشان می‌دهد. رأس‌های پلیگون در حال ترسیم تا زمان ذخیره، پیش‌نویس هستند." /></View>
          <Text style={{ color: "#FFFFFF", fontSize: 11, fontWeight: "800" }}>{mode === "polygon" ? `رأس‌های پلیگون: ${draftIds.length}` : mode === "manual" ? "روی نقشه بزنید تا نقطه ثبت شود" : "آمادهٔ برداشت"}</Text>
        </View>
        {utm ? <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 9 }}>X · Easting (m)</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: compact ? 13 : 15, fontWeight: "900", textAlign: "left" }}>{utm.easting.toFixed(4)}</Text></View>
          <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 9 }}>Y · Northing (m)</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: compact ? 13 : 15, fontWeight: "900", textAlign: "left" }}>{utm.northing.toFixed(4)}</Text></View>
          <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 9 }}>Z · ارتفاع بیضوی (m)</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: compact ? 13 : 15, fontWeight: "900", textAlign: "left" }}>{currentFix?.altitude == null ? "—" : currentFix.altitude.toFixed(3)}</Text></View>
          <View style={{ justifyContent: "center" }}><Text style={{ color: "#FFFFFF", fontSize: 10 }}>زون {utm.zone}{utm.band}</Text></View>
        </View> : <Text style={{ color: "#FFFFFF", textAlign: "right", fontSize: 11 }}>برای نمایش مختصات، موقعیت را دریافت کنید.</Text>}
        {busy ? <ActivityIndicator color={C.lime} /> : null}
      </View>
      {message || storageError || mapError ? <View style={{ backgroundColor: "#FFFFFF", borderRadius: 12, padding: 9 }}><Text style={{ color: C.greenDeep, fontSize: 11, textAlign: "right" }}>{message || storageError || mapError}</Text></View> : null}
    </View>
    <View pointerEvents="none" style={{ position: "absolute", top: "16%", left: 13, width: 40, height: 40, borderRadius: 20, backgroundColor: "rgba(255,255,255,.92)", alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#B23A32", fontWeight: "900", fontSize: 11 }}>N</Text><Ionicons name="arrow-up" size={18} color={C.greenDeep} />
    </View>
  </View>;
}
