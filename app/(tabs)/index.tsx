import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, useWindowDimensions, View, type ViewProps } from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSurvey, type CurrentFix } from "@/components/survey-provider";
import SurveyMap, { type MapLayer } from "@/components/SurveyMapV2";
import { haversineMeters, isUTMDomainValid, polygonAreaSquareMeters, shapeLength, toDms, toUTM, utmConvergenceDegrees, utmScaleFactor } from "@/lib/surveying";

type DrawMode = "idle" | "point" | "line" | "polygon";
type CoordMode = "all" | "utm" | "dms" | "dd";

const DARK = {
  bg: "#0E1410",
  panel: "rgba(14,20,16,0.94)",
  panelSolid: "#141B17",
  border: "#2C3534",
  ink: "#F2F5F2",
  muted: "#93A19B",
  orange: "#E08A45",
  orangeDim: "#AB7245",
  blue: "#3DA5FF",
  green: "#58C9A5",
  red: "#E06C75",
};
const LAYERS: { key: MapLayer; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "google", label: "Google Maps", icon: "map-outline" },
  { key: "sat", label: "ماهواره‌ای (Esri)", icon: "earth-outline" },
  { key: "hyb", label: "ترکیبی (Esri)", icon: "layers-outline" },
  { key: "street", label: "خیابانی (OSM)", icon: "compass-outline" },
  { key: "topo", label: "توپوگرافی", icon: "trail-sign-outline" },
  { key: "shade", label: "سایه‌روشن", icon: "sunny-outline" },
];
const COORD_MODES: { key: CoordMode; label: string }[] = [
  { key: "all", label: "UTM + DMS" },
  { key: "utm", label: "UTM / m" },
  { key: "dms", label: "DMS" },
  { key: "dd", label: "Lat / Lon" },
];
function toFix(p: Location.LocationObject): CurrentFix {
  return { latitude: p.coords.latitude, longitude: p.coords.longitude, altitude: p.coords.altitude, accuracy: p.coords.accuracy, speed: p.coords.speed, capturedAt: new Date(p.timestamp).toISOString() };
}
function formatGamma(degrees: number): string {
  const sign = degrees < 0 ? "-" : "+";
  const abs = Math.abs(degrees);
  const whole = Math.floor(abs);
  const minutes = (abs - whole) * 60;
  return `${sign}${whole}°${minutes.toFixed(4).padStart(7, "0")}'`;
}
type DragHandleProps = Pick<ViewProps, "onStartShouldSetResponder" | "onResponderGrant" | "onResponderMove">;
function useDraggable(screenW: number, screenH: number, topInset: number) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const current = useRef({ x: 0, y: 0 });
  const start = useRef({ x: 0, y: 0 });
  const touchStart = useRef({ x: 0, y: 0 });
  const base = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const gripProps: DragHandleProps = {
    onStartShouldSetResponder: () => true,
    onResponderGrant: (e) => {
      start.current = current.current;
      touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
    },
    onResponderMove: (e) => {
      const b = base.current;
      if (!b) return;
      const minX = Math.min(4 - b.x, screenW - 4 - b.width - b.x);
      const maxX = Math.max(4 - b.x, screenW - 4 - b.width - b.x);
      const minY = Math.min(topInset - b.y, screenH - 4 - b.height - b.y);
      const maxY = Math.max(topInset - b.y, screenH - 4 - b.height - b.y);
      const next = {
        x: Math.max(minX, Math.min(maxX, start.current.x + e.nativeEvent.pageX - touchStart.current.x)),
        y: Math.max(minY, Math.min(maxY, start.current.y + e.nativeEvent.pageY - touchStart.current.y)),
      };
      current.current = next;
      setOffset(next);
    },
  };
  const onLayout = useCallback((e: { nativeEvent: { layout: { x: number; y: number; width: number; height: number } } }) => { base.current = e.nativeEvent.layout; }, []);
  return { transform: [{ translateX: offset.x }, { translateY: offset.y }], gripProps, onLayout };
}
function Grip({ handlers }: { handlers: DragHandleProps }) {
  return <View {...handlers} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ paddingHorizontal: 6, paddingVertical: 4, alignItems: "center", justifyContent: "center" }}><Ionicons name="move-outline" size={16} color="#71837D" /></View>;
}
function DarkAction({ icon, label, onPress, active = false, disabled = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} style={({ pressed }) => ({ minWidth: 56, height: 52, borderRadius: 14, backgroundColor: active ? DARK.orangeDim : DARK.panel, borderWidth: 1, borderColor: active ? DARK.orange : DARK.border, alignItems: "center", justifyContent: "center", gap: 2, opacity: disabled ? 0.4 : pressed ? 0.72 : 1, elevation: 5, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 7, shadowOffset: { width: 0, height: 2 } })}>
    <Ionicons name={icon} size={19} color={active ? "#FFFFFF" : DARK.ink} />
    <Text style={{ fontSize: 9, fontWeight: "800", color: active ? "#FFFFFF" : DARK.muted }}>{label}</Text>
  </Pressable>;
}
function ReadoutRow({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
    <Text style={{ fontSize: 11, fontWeight: "800", color: DARK.muted }}>{label}</Text>
    <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 16, fontWeight: "900", fontVariant: ["tabular-nums"], color: accent ? DARK.orange : DARK.ink, textAlign: "left", writingDirection: "ltr" }}>{value}</Text>
  </View>;
}
function MetricBox({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <View style={{ flex: 1, minWidth: 0, backgroundColor: "#1B241F", borderRadius: 10, padding: 7, gap: 2, borderWidth: 1, borderColor: DARK.border }}><Text style={{ fontSize: 9, color: DARK.muted, textAlign: "right" }}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 12, fontWeight: "900", color: DARK.orange, textAlign: "left", writingDirection: "ltr" }}>{value}{unit ? " " + unit : ""}</Text></View>;
}
function MenuRow({ icon, label, onPress, active = false, danger = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; danger?: boolean }) {
  return <Pressable onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 9, paddingVertical: 9, borderRadius: 9, backgroundColor: active ? "#2A241C" : "transparent" }}>
    <Ionicons name={icon} size={16} color={danger ? DARK.red : active ? DARK.orange : DARK.muted} />
    <Text style={{ flex: 1, fontSize: 11, fontWeight: active ? "900" : "700", color: danger ? DARK.red : DARK.ink, textAlign: "right" }}>{label}</Text>
    {active ? <Ionicons name="checkmark" size={14} color={DARK.orange} /> : null}
  </Pressable>;
}
export default function CaptureScreen() {
  const router = useRouter(), insets = useSafeAreaInsets(), { width: screenW, height: screenH } = useWindowDimensions();
  const { points, shapes, currentFix, setCurrentFix, addPoint, removePoint, createShape, updateShape, clearActiveProjectData, storageError, ntripStatus, activeProject } = useSurvey();
  const [mode, setMode] = useState<DrawMode>("idle"), [draftIds, setDraftIds] = useState<string[]>([]), [watching, setWatching] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [recenter, setRecenter] = useState<{ latitude: number; longitude: number } | null>(null);
  const [layer, setLayer] = useState<MapLayer>("google"), [layerMenu, setLayerMenu] = useState(false), [drawMenu, setDrawMenu] = useState(false), [showEdges, setShowEdges] = useState(false), [coordMode, setCoordMode] = useState<CoordMode>("all");
  const subscription = useRef<Location.LocationSubscription | null>(null), autoShapeId = useRef<string | null>(null), firstFixRef = useRef(true);
  const headerDrag = useDraggable(screenW, screenH, 0), actionsDrag = useDraggable(screenW, screenH, insets.top), cardDrag = useDraggable(screenW, screenH, insets.top);
  const [mapCenter] = useState<{ latitude: number; longitude: number } | null>(() => currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude } : points.length ? { latitude: points[points.length - 1]!.latitude, longitude: points[points.length - 1]!.longitude } : null);
  const draftPoints = useMemo(() => draftIds.map(id => points.find(p => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p)), [draftIds, points]);
  const fixValid = Boolean(currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude));
  const utm = fixValid ? toUTM(currentFix!.latitude, currentFix!.longitude) : null;
  const scale = fixValid ? utmScaleFactor(currentFix!.latitude, currentFix!.longitude, utm?.zone) : null;
  const convergence = fixValid ? utmConvergenceDegrees(currentFix!.latitude, currentFix!.longitude, utm?.zone) : null;
  const dmsLat = fixValid ? toDms(currentFix!.latitude, "lat") : "—";
  const dmsLon = fixValid ? toDms(currentFix!.longitude, "lon") : "—";
  const draftEdges = useMemo(() => {
    const edges = draftPoints.slice(1).map((p, i) => haversineMeters(draftPoints[i]!, p));
    if (mode === "polygon" && draftPoints.length >= 3) edges.push(haversineMeters(draftPoints[draftPoints.length - 1]!, draftPoints[0]!));
    return edges;
  }, [draftPoints, mode]);
  const draftArea = mode === "polygon" && draftPoints.length >= 3 ? polygonAreaSquareMeters(draftPoints) : 0;
  const draftLength = mode === "polygon"
    ? (draftPoints.length >= 3 ? shapeLength([...draftPoints, draftPoints[0]!]) : 0)
    : shapeLength(draftPoints);
  const lastEdge = draftEdges[draftEdges.length - 1];
  const stopWatch = useCallback(() => { subscription.current?.remove(); subscription.current = null; setWatching(false); }, []);
  const applyFix = useCallback((fix: CurrentFix) => { setCurrentFix(fix); setRecenter({ latitude: fix.latitude, longitude: fix.longitude }); }, [setCurrentFix]);
  const watchPosition = useCallback(async () => {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== "granted") return false;
    subscription.current?.remove();
    subscription.current = await Location.watchPositionAsync({ accuracy: Location.Accuracy.High, timeInterval: 500, distanceInterval: 1 }, p => {
      const f = toFix(p);
      if (!isUTMDomainValid(f.latitude, f.longitude)) return;
      setCurrentFix(f);
      if (firstFixRef.current) { firstFixRef.current = false; setRecenter({ latitude: f.latitude, longitude: f.longitude }); }
    });
    return true;
  }, [setCurrentFix]);
  const startWatch = useCallback(async () => {
    const ok = await watchPosition();
    if (ok) setWatching(true);
    else setMessage("برای نمایش زندهٔ مختصات UTM و نشانگر موقعیت، مجوز GPS را فعال کنید.");
  }, [watchPosition]);
  useEffect(() => {
    let cancelled = false;
    void watchPosition().then(ok => {
      if (cancelled) return;
      if (ok) setWatching(true);
      else setMessage("برای نمایش زندهٔ مختصات UTM و نشانگر موقعیت، مجوز GPS را فعال کنید.");
    }).catch(() => {});
    return () => { cancelled = true; subscription.current?.remove(); subscription.current = null; };
  }, [watchPosition]);
  const toggleWatch = async () => { if (watching) { stopWatch(); return; } setBusy(true); try { await startWatch(); } catch { setMessage("شروع موقعیت‌یابی زنده ناموفق بود."); } finally { setBusy(false); } };
  const locate = useCallback(async () => { setBusy(true); setMessage(""); try { const perm = await Location.requestForegroundPermissionsAsync(); if (perm.status !== "granted") { setMessage("برای مکان‌یابی، مجوز موقعیت مکانی را فعال کنید."); return null; } const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }); const fix = toFix(pos); if (!isUTMDomainValid(fix.latitude, fix.longitude)) { setMessage("موقعیت دریافتی خارج از محدوده معتبر UTM است."); return null; } applyFix(fix); return fix; } catch { setMessage("موقعیت دریافت نشد؛ GPS و مجوز مکان‌یابی را بررسی کنید."); return null; } finally { setBusy(false); } }, [applyFix]);
  const addDraftPoint = (latitude: number, longitude: number, source: "manual" | "phone" = "manual", fix?: CurrentFix) => {
    const p = addPoint(fix ?? { latitude, longitude, altitude: null, accuracy: null, capturedAt: new Date().toISOString() }, undefined, source);
    if (mode === "line" || mode === "polygon") {
      const next = [...draftIds, p.id];
      setDraftIds(next);
      const minimum = mode === "line" ? 2 : 3;
      if (next.length >= minimum) {
        const existing = autoShapeId.current ? shapes.find(s => s.id === autoShapeId.current) : undefined;
        if (existing) updateShape(existing.id, next);
        else { const made = createShape(mode, next); if (made) autoShapeId.current = made.id; }
      }
    }
    setMessage(mode === "idle" ? "نقطه " + p.name + " ثبت شد." : "رأس " + p.name + " ثبت شد؛ طول اضلاع به‌روز شد.");
  };
  const tapMap = (lat: number, lng: number) => { if (mode !== "idle") addDraftPoint(lat, lng, "manual"); };
  const recordGps = async () => { const f = await locate(); if (f) addDraftPoint(f.latitude, f.longitude, "phone", f); };
  const begin = (next: DrawMode) => {
    setDraftIds([]); autoShapeId.current = null; setMode(next);
    setDrawMenu(false); setShowEdges(next === "line" || next === "polygon");
    setMessage(next === "polygon" ? "ترسیم پلیگون: رأس‌ها را روی نقشه لمس کنید؛ طول اضلاع زنده است." : next === "line" ? "ترسیم خط: نقاط مسیر را روی نقشه لمس کنید؛ طول هر ضلع زنده است." : next === "point" ? "ثبت دستی: محل نقطه را روی نقشه لمس کنید." : "");
  };
  const undoVertex = () => { const id = draftIds[draftIds.length - 1]; if (!id) { setMessage("رأسی برای بازگشت وجود ندارد."); return; } removePoint(id); setDraftIds(ids => ids.slice(0, -1)); setMessage("آخرین رأس حذف شد."); };
  const finishDrawing = () => {
    const min = mode === "polygon" ? 3 : 2;
    if ((mode === "line" || mode === "polygon") && draftIds.length < min) { setMessage(`برای تکمیل ${mode === "polygon" ? "پلیگون" : "خط"} حداقل ${min} رأس لازم است.`); return; }
    setMode("idle"); setDraftIds([]); autoShapeId.current = null; setShowEdges(false); setDrawMenu(false); setMessage("ترسیم ذخیره شد.");
  };
  const clearDraft = () => {
    setDrawMenu(false);
    if (!draftIds.length && mode === "idle") { setMessage("ترسیمی برای پاک کردن وجود ندارد."); return; }
    draftIds.forEach(id => removePoint(id));
    setDraftIds([]); autoShapeId.current = null; setMode("idle"); setShowEdges(false); setMessage("ترسیم جاری پاک شد.");
  };
  const clearAllData = () => {
    Alert.alert("پاک کردن همه داده‌ها", "تمام نقاط، خطوط و پلیگون‌های پروژهٔ فعلی حذف شوند؟", [
      { text: "انصراف", style: "cancel" },
      { text: "پاک کردن", style: "destructive", onPress: () => { clearActiveProjectData(); setDraftIds([]); autoShapeId.current = null; setMode("idle"); setShowEdges(false); setMessage("داده‌های پروژه پاک شد."); } },
    ]);
  };
  const undoLastSaved = () => { const last = points[points.length - 1]; if (!last) return; Alert.alert("حذف آخرین نقطه", "نقطه " + last.name + " و وابستگی آن به هندسه حذف شود؟", [{ text: "انصراف", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => { removePoint(last.id); setMessage(last.name + " حذف شد."); } }]); };
  const cycleCoordMode = () => setCoordMode(current => COORD_MODES[(COORD_MODES.findIndex(m => m.key === current) + 1) % COORD_MODES.length]!.key);
  const activeLayerLabel = LAYERS.find(l => l.key === layer)?.label ?? layer;
  const mapFixLabel = ntripStatus === "receiving" ? "GPS گوشی · NTRIP؛ RTK تأیید نشده" : "GPS گوشی · RTK تأیید نشده";
  const showUtm = coordMode === "all" || coordMode === "utm";
  const showDms = coordMode === "all" || coordMode === "dms";

  return <View style={{ flex: 1, backgroundColor: DARK.bg }}>
    <SurveyMap initialCenter={mapCenter} points={points} draftPoints={draftPoints} shapes={shapes} draftIsPolygon={mode === "polygon"} drawMode={mode !== "idle"} onMapTap={tapMap} onLoadError={setMessage} onGoogleFailed={() => setLayer("sat")} height="100%" recenterPosition={recenter} currentFix={currentFix} fixLabel={mapFixLabel} layer={layer} showEdges={showEdges} />
    <DraggableHeader drag={headerDrag} insets={insets} router={router} activeProject={activeProject.name} ntripStatus={ntripStatus} watching={watching} />

    <View pointerEvents="box-none" style={{ position: "absolute", right: 9, top: Math.max(insets.top, 7) + 62, transform: actionsDrag.transform }} onLayout={actionsDrag.onLayout}>
      <View style={{ alignItems: "center", gap: 7 }}>
        <View style={{ backgroundColor: DARK.panel, borderRadius: 12, borderWidth: 1, borderColor: DARK.border }}><Grip handlers={actionsDrag.gripProps} /></View>
        {layerMenu ? <View style={{ position: "absolute", right: 66, top: 32, width: 192, backgroundColor: DARK.panelSolid, borderRadius: 14, borderWidth: 1, borderColor: DARK.border, padding: 6, elevation: 10, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 12 }}>
          <Text style={{ fontSize: 10, fontWeight: "900", color: DARK.orange, paddingHorizontal: 9, paddingVertical: 5 }}>لایه نقشه</Text>
          {LAYERS.map(item => <MenuRow key={item.key} icon={item.icon} label={item.label} active={layer === item.key} onPress={() => { setLayer(item.key); setLayerMenu(false); setMessage("لایهٔ " + item.label + " انتخاب شد."); }} />)}
          <View style={{ height: 1, backgroundColor: DARK.border, marginVertical: 4 }} />
          <MenuRow icon="swap-horizontal-outline" label="طول اضلاع هندسه‌ها" active={showEdges} onPress={() => setShowEdges(v => !v)} />
        </View> : null}
        {drawMenu ? <View style={{ position: "absolute", right: 66, top: 100, width: 194, backgroundColor: DARK.panelSolid, borderRadius: 14, borderWidth: 1, borderColor: DARK.border, padding: 6, elevation: 10, shadowColor: "#000", shadowOpacity: 0.4, shadowRadius: 12 }}>
          <Text style={{ fontSize: 10, fontWeight: "900", color: DARK.orange, paddingHorizontal: 9, paddingVertical: 5 }}>ترسیم و برداشت</Text>
          <MenuRow icon="hand-left-outline" label="نقطه دستی" active={mode === "point"} onPress={() => begin("point")} />
          <MenuRow icon="git-commit-outline" label="ترسیم خط" active={mode === "line"} onPress={() => begin("line")} />
          <MenuRow icon="shapes-outline" label="ترسیم پلیگون" active={mode === "polygon"} onPress={() => begin("polygon")} />
          <MenuRow icon="add-circle-outline" label="ثبت نقطه GPS" onPress={() => { setDrawMenu(false); void recordGps(); }} />
          {mode !== "idle" ? <>
            <View style={{ height: 1, backgroundColor: DARK.border, marginVertical: 4 }} />
            <MenuRow icon="arrow-undo-outline" label="بازگشت یک رأس" onPress={() => { setDrawMenu(false); undoVertex(); }} />
            <MenuRow icon="checkmark-circle-outline" label="تکمیل ترسیم" onPress={finishDrawing} />
            <MenuRow icon="close-circle-outline" label="لغو و پاک ترسیم" danger onPress={clearDraft} />
          </> : null}
        </View> : null}
        <DarkAction icon="layers-outline" label="لایه" active={layerMenu} onPress={() => { setLayerMenu(v => !v); setDrawMenu(false); }} />
        <DarkAction icon="brush-outline" label="ترسیم" active={drawMenu || mode !== "idle"} onPress={() => { setDrawMenu(v => !v); setLayerMenu(false); }} />
        <DarkAction icon="locate" label="مکان من" onPress={() => { void locate().then(f => { if (f) setRecenter({ latitude: f.latitude, longitude: f.longitude }); }); }} disabled={busy} />
        <DarkAction icon={watching ? "pause-outline" : "pulse-outline"} label={watching ? "توقف" : "زنده"} active={watching} onPress={() => { void toggleWatch(); }} disabled={busy} />
        <DarkAction icon="trash-outline" label="پاک ترسیم" onPress={clearDraft} disabled={!draftIds.length && mode === "idle"} />
        <DarkAction icon="trash-bin-outline" label="پاک داده" onPress={clearAllData} disabled={!points.length && !shapes.length} />
        <DarkAction icon="list-outline" label="نقاط" onPress={() => router.push("/(tabs)/map")} />
      </View>
    </View>

    <View pointerEvents="box-none" style={{ position: "absolute", left: 9, right: 76, bottom: Math.max(insets.bottom, 7) + 7, transform: cardDrag.transform }} onLayout={cardDrag.onLayout}>
      <View style={{ backgroundColor: DARK.panel, borderRadius: 16, padding: 11, gap: 8, borderWidth: 1, borderColor: DARK.border, elevation: 8, shadowColor: "#000", shadowOpacity: 0.35, shadowRadius: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><Grip handlers={cardDrag.gripProps} /><Text style={{ fontSize: 10, color: DARK.muted }}>{points.length} نقطه · {shapes.length} هندسه</Text></View>
          <Pressable onPress={() => setLayerMenu(true)} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: watching ? DARK.green : DARK.muted }} /><Text style={{ fontSize: 10, fontWeight: "900", color: DARK.orange }}>{activeLayerLabel}</Text></Pressable>
        </View>

        <Pressable onPress={cycleCoordMode} style={{ backgroundColor: "#1B241F", borderRadius: 12, padding: 10, gap: 6, borderWidth: 1, borderColor: DARK.border }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Text style={{ fontSize: 9, fontWeight: "900", color: DARK.green }}>GPS</Text><Text style={{ fontSize: 9, fontWeight: "800", color: DARK.muted }}>WGS84</Text></View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#2A241C", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 }}><Text style={{ fontSize: 9, fontWeight: "900", color: DARK.orange }}>{COORD_MODES.find(m => m.key === coordMode)?.label}</Text><Ionicons name="swap-horizontal" size={11} color={DARK.orange} /></View>
          </View>
          {showUtm ? <>
            <ReadoutRow label="X · Easting" value={utm ? utm.easting.toFixed(4) : "—————————"} accent />
            <ReadoutRow label="Y · Northing" value={utm ? utm.northing.toFixed(4) : "—————————"} accent />
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}><Text style={{ fontSize: 9, color: DARK.muted }}>{utm ? `UTM ${utm.zone}${utm.band}` : "UTM"}</Text><Text style={{ fontSize: 9, color: DARK.muted }}>{scale != null ? "k " + scale.toFixed(6) : "k —"} · {convergence != null ? "γ " + formatGamma(convergence) : "γ —"}</Text></View>
          </> : null}
          {showDms ? <>
            <ReadoutRow label="Lat · عرض" value={dmsLat} />
            <ReadoutRow label="Lon · طول" value={dmsLon} />
          </> : null}
          {coordMode === "dd" ? <>
            <ReadoutRow label="Lat · عرض" value={fixValid ? currentFix!.latitude.toFixed(6) + "°" : "—"} />
            <ReadoutRow label="Lon · طول" value={fixValid ? currentFix!.longitude.toFixed(6) + "°" : "—"} />
          </> : null}
          <View style={{ flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: DARK.border, paddingTop: 5 }}>
            <Text style={{ fontSize: 9, color: DARK.muted }}>Z {currentFix?.altitude == null ? "—" : currentFix.altitude.toFixed(2)} m · دقت {currentFix?.accuracy == null ? "—" : currentFix.accuracy.toFixed(1) + " m"}</Text>
            <Text style={{ fontSize: 9, color: DARK.orange }}>لمس: تغییر مقیاس</Text>
          </View>
        </Pressable>

        {mode !== "idle" ? <View style={{ backgroundColor: "#251E16", borderRadius: 12, padding: 9, gap: 6, borderWidth: 1, borderColor: "#4A3825" }}>
          <Text style={{ fontSize: 11, fontWeight: "900", color: DARK.orange, textAlign: "right" }}>{mode === "polygon" ? "ترسیم پلیگون" : mode === "line" ? "ترسیم خط" : "ثبت نقطه دستی"} · {draftIds.length} رأس</Text>
          {mode !== "point" ? <>
            <View style={{ flexDirection: "row", gap: 5 }}>
              <MetricBox label="آخرین ضلع" value={lastEdge == null ? "—" : lastEdge.toFixed(3)} unit="m" />
              <MetricBox label={mode === "polygon" ? "محیط" : "طول کل"} value={draftLength ? draftLength.toFixed(3) : "—"} unit="m" />
              {mode === "polygon" ? <MetricBox label="مساحت" value={draftArea ? draftArea.toFixed(2) : "—"} unit="m²" /> : null}
            </View>
            {draftEdges.length ? <Text numberOfLines={2} style={{ fontSize: 9, color: DARK.muted, textAlign: "left", writingDirection: "ltr" }}>اضلاع: {draftEdges.map(e => e.toFixed(2)).join(" · ")} m</Text> : null}
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Pressable onPress={undoVertex} disabled={!draftIds.length} style={{ flex: 1, backgroundColor: "#151B17", borderRadius: 9, padding: 8, alignItems: "center", borderWidth: 1, borderColor: DARK.border, opacity: draftIds.length ? 1 : 0.4 }}><Text style={{ fontSize: 10, fontWeight: "800", color: DARK.ink }}>بازگشت</Text></Pressable>
              <Pressable onPress={clearDraft} style={{ flex: 1, backgroundColor: "#151B17", borderRadius: 9, padding: 8, alignItems: "center", borderWidth: 1, borderColor: DARK.border }}><Text style={{ fontSize: 10, fontWeight: "800", color: DARK.red }}>لغو ترسیم</Text></Pressable>
              <Pressable onPress={finishDrawing} disabled={draftIds.length < (mode === "polygon" ? 3 : 2)} style={{ flex: 1, backgroundColor: DARK.orangeDim, borderRadius: 9, padding: 8, alignItems: "center", opacity: draftIds.length >= (mode === "polygon" ? 3 : 2) ? 1 : 0.4 }}><Text style={{ fontSize: 10, fontWeight: "900", color: "#FFF" }}>تکمیل</Text></Pressable>
            </View>
          </> : <Pressable onPress={() => setMode("idle")} style={{ alignSelf: "flex-end" }}><Text style={{ fontSize: 10, fontWeight: "900", color: DARK.orange }}>خروج از ثبت دستی</Text></Pressable>}
        </View> : null}

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: 9, color: DARK.muted }}>{utm ? `زنده · ${watching ? "GPS در حال ردیابی" : "ردیابی متوقف"}` : "در انتظار GPS..."}</Text>
          {busy ? <ActivityIndicator color={DARK.orange} /> : <Pressable onPress={undoLastSaved} disabled={!points.length} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, backgroundColor: "#341F22", opacity: points.length ? 1 : 0.4 }}><Text style={{ fontSize: 9, color: DARK.red, fontWeight: "800" }}>حذف آخرین نقطه</Text></Pressable>}
        </View>
        {message || storageError ? <Text style={{ fontSize: 10, color: storageError ? DARK.red : DARK.green, textAlign: "right" }}>{message || storageError}</Text> : null}
      </View>
    </View>
  </View>;
}
function DraggableHeader({ drag, insets, router, activeProject, ntripStatus, watching }: { drag: ReturnType<typeof useDraggable>; insets: { top: number }; router: ReturnType<typeof useRouter>; activeProject: string; ntripStatus: string; watching: boolean }) {
  return <SafeAreaView pointerEvents="box-none" edges={["top"]} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: drag.transform }} onLayout={drag.onLayout as ViewProps["onLayout"]}>
    <View style={{ marginHorizontal: 9, marginTop: 4, backgroundColor: DARK.panel, borderRadius: 15, padding: 9, borderWidth: 1, borderColor: DARK.border, flexDirection: "row", alignItems: "center", gap: 7, elevation: 6 }}>
      <Grip handlers={drag.gripProps} />
      <Pressable accessibilityRole="button" accessibilityLabel="بازگشت" onPress={() => { if (router.canGoBack()) router.back(); else router.push("/(tabs)/map"); }} style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: "#1B241F", borderWidth: 1, borderColor: DARK.border, alignItems: "center", justifyContent: "center" }}><Ionicons name="arrow-back-outline" size={19} color={DARK.ink} /></Pressable>
      <View style={{ flex: 1, alignItems: "flex-end", gap: 1 }}><Text style={{ fontSize: 9, color: DARK.orange, fontWeight: "900" }}>رَه‌یاب · برداشت میدانی</Text><Text numberOfLines={1} style={{ fontSize: 14, color: DARK.ink, fontWeight: "900" }}>{activeProject}</Text></View>
      <View style={{ backgroundColor: "#1B241F", paddingHorizontal: 8, paddingVertical: 6, borderRadius: 9, borderWidth: 1, borderColor: DARK.border, flexDirection: "row", alignItems: "center", gap: 4 }}>
        <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: watching ? DARK.green : DARK.muted }} />
        <Text style={{ fontSize: 9, fontWeight: "800", color: ntripStatus === "receiving" ? DARK.green : DARK.muted }}>{ntripStatus === "receiving" ? "NTRIP" : "GPS"}</Text>
      </View>
    </View>
  </SafeAreaView>;
}
