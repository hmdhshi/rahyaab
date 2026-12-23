import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, useWindowDimensions, View, type ViewProps } from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useSurvey, type CurrentFix } from "@/components/survey-provider";
import SurveyMap, { type MapLayer } from "@/components/SurveyMapV2";
import { haversineMeters, isUTMDomainValid, toUTM, polygonAreaSquareMeters } from "@/lib/surveying";

type Mode = "idle" | "point" | "polygon";
const LAYERS: { key: MapLayer; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: "google", label: "Google Maps", icon: "map-outline" },
  { key: "sat", label: "ماهواره‌ای (Esri)", icon: "earth-outline" },
  { key: "hyb", label: "ترکیبی (Esri)", icon: "layers-outline" },
  { key: "street", label: "خیابانی (OSM)", icon: "compass-outline" },
  { key: "topo", label: "توپوگرافی", icon: "trail-sign-outline" },
  { key: "shade", label: "سایه‌روشن", icon: "sunny-outline" },
];
function toFix(p: Location.LocationObject): CurrentFix {
  return { latitude: p.coords.latitude, longitude: p.coords.longitude, altitude: p.coords.altitude, accuracy: p.coords.accuracy, speed: p.coords.speed, capturedAt: new Date(p.timestamp).toISOString() };
}
function RoundAction({ icon, label, onPress, active = false, disabled = false }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; active?: boolean; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} style={({ pressed }) => ({ minWidth: 58, height: 54, borderRadius: 15, backgroundColor: active ? "#123c43" : "#fff", borderWidth: 1, borderColor: active ? "#bdebe0" : "#dce6e6", alignItems: "center", justifyContent: "center", gap: 3, opacity: disabled ? 0.4 : pressed ? 0.75 : 1, elevation: 3, shadowColor: "#123c43", shadowOpacity: 0.12, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } })}>
    <Ionicons name={icon} size={20} color={active ? "#fff" : "#123c43"} /><Text style={{ fontSize: 9, fontWeight: "800", color: active ? "#fff" : "#123c43" }}>{label}</Text>
  </Pressable>;
}
function MetricBox({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return <View style={{ flex: 1, minWidth: 0, backgroundColor: "#f2f6f4", borderRadius: 12, padding: 9, gap: 3 }}><Text style={{ fontSize: 10, color: "#647773", textAlign: "right" }}>{label}</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 14, fontWeight: "900", color: "#123c43", textAlign: "left" }}>{value}{unit ? " " + unit : ""}</Text></View>;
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
  return <View {...handlers} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ paddingHorizontal: 6, paddingVertical: 4, alignItems: "center", justifyContent: "center" }}><Ionicons name="move-outline" size={17} color="#7a9692" /></View>;
}
export default function CaptureScreen() {
  const router = useRouter(), insets = useSafeAreaInsets(), { width: screenW, height: screenH } = useWindowDimensions();
  const { points, shapes, currentFix, setCurrentFix, addPoint, removePoint, createShape, updateShape, ready, storageError, ntripStatus, activeProject } = useSurvey();
  const [mode, setMode] = useState<Mode>("idle"), [draftIds, setDraftIds] = useState<string[]>([]), [watching, setWatching] = useState(false), [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [recenter, setRecenter] = useState<{ latitude: number; longitude: number } | null>(null);
  const [layer, setLayer] = useState<MapLayer>("google"), [layerMenu, setLayerMenu] = useState(false), [showEdges, setShowEdges] = useState(false);
  const subscription = useRef<Location.LocationSubscription | null>(null), autoShapeId = useRef<string | null>(null), firstFixRef = useRef(true);
  const headerDrag = useDraggable(screenW, screenH, 0), actionsDrag = useDraggable(screenW, screenH, insets.top), cardDrag = useDraggable(screenW, screenH, insets.top);
  const [mapCenter] = useState<{ latitude: number; longitude: number } | null>(() => currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude } : points.length ? { latitude: points[points.length - 1]!.latitude, longitude: points[points.length - 1]!.longitude } : null);
  const draftPoints = useMemo(() => draftIds.map(id => points.find(p => p.id === id)).filter((p): p is NonNullable<typeof p> => Boolean(p)), [draftIds, points]);
  const utm = currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude) ? toUTM(currentFix.latitude, currentFix.longitude) : null;
  const draftEdges = useMemo(() => {
    const edges = draftPoints.slice(1).map((p, i) => haversineMeters(draftPoints[i]!, p));
    if (mode === "polygon" && draftPoints.length >= 3) edges.push(haversineMeters(draftPoints[draftPoints.length - 1]!, draftPoints[0]!));
    return edges;
  }, [draftPoints, mode]);
  const draftArea = draftPoints.length >= 3 ? polygonAreaSquareMeters(draftPoints) : 0;
  const draftPerimeter = draftEdges.reduce((a, b) => a + b, 0);
  const lastEdge = draftEdges[draftEdges.length - 1];
  const stopWatch = useCallback(() => { subscription.current?.remove(); subscription.current = null; setWatching(false); }, []);
  useEffect(() => () => subscription.current?.remove(), []);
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
    if (mode === "polygon") {
      const next = [...draftIds, p.id];
      setDraftIds(next);
      if (next.length >= 3) {
        const existing = autoShapeId.current ? shapes.find(s => s.id === autoShapeId.current) : undefined;
        if (existing) updateShape(existing.id, next);
        else { const made = createShape("polygon", next); if (made) autoShapeId.current = made.id; }
      }
    }
    setMessage(mode === "polygon" ? "رأس " + p.name + " ثبت شد؛ " + (draftIds.length + 1) + " رأس در ترسیم." : "نقطه " + p.name + " ثبت شد.");
  };
  const tapMap = (lat: number, lng: number) => { if (mode !== "idle") addDraftPoint(lat, lng, "manual"); };
  const recordGps = async () => { const f = await locate(); if (f) addDraftPoint(f.latitude, f.longitude, "phone", f); };
  const begin = (next: Mode) => { setDraftIds([]); autoShapeId.current = null; setMode(next); setShowEdges(next === "polygon"); setMessage(next === "polygon" ? "حالت ترسیم پلیگون فعال شد؛ برای افزودن رأس‌ها روی نقشه بزنید." : next === "point" ? "حالت ثبت دستی فعال شد؛ محل نقطه را روی نقشه انتخاب کنید." : ""); };
  const undoVertex = () => { const id = draftIds[draftIds.length - 1]; if (!id) { setMessage("رأسی برای بازگشت وجود ندارد."); return; } removePoint(id); setDraftIds(ids => ids.slice(0, -1)); setMessage("آخرین رأس از ترسیم حذف شد."); };
  const finishPolygon = () => { if (draftIds.length < 3) { setMessage("برای تکمیل پلیگون حداقل ۳ رأس لازم است."); return; } setMode("idle"); setDraftIds([]); autoShapeId.current = null; setMessage("پلیگون ذخیره شد؛ مساحت و محیط در بخش هندسه‌ها قابل مشاهده است."); };
  const cancelDraft = () => { Alert.alert("لغو ترسیم", "نقاطی که در این ترسیم ثبت کرده‌اید حذف شوند؟", [{ text: "ادامه ترسیم", style: "cancel" }, { text: "لغو و حذف نقاط", style: "destructive", onPress: () => { draftIds.forEach(id => removePoint(id)); setDraftIds([]); autoShapeId.current = null; setMode("idle"); setMessage("ترسیم لغو شد."); } }]); };
  const undoLastSaved = () => { const last = points[points.length - 1]; if (!last) return; Alert.alert("حذف آخرین نقطه", "نقطه " + last.name + " و وابستگی آن به هندسه حذف شود؟", [{ text: "انصراف", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => { removePoint(last.id); setMessage(last.name + " حذف شد."); } }]); };
  const mapFixLabel = ntripStatus === "receiving" ? "GPS گوشی · NTRIP دریافت می‌شود؛ RTK تأیید نشده" : "GPS گوشی · RTK تأیید نشده";

  return <View style={{ flex: 1, backgroundColor: "#e9efed" }}>
    <SurveyMap initialCenter={mapCenter} points={points} draftPoints={draftPoints} shapes={shapes} draftIsPolygon={mode === "polygon"} drawMode={mode !== "idle"} onMapTap={tapMap} onLoadError={setMessage} onGoogleFailed={() => setLayer("sat")} height="100%" recenterPosition={recenter} currentFix={currentFix} fixLabel={mapFixLabel} layer={layer} showEdges={showEdges} />
    <DraggableHeader drag={headerDrag} insets={insets} router={router} activeProject={activeProject.name} ntripStatus={ntripStatus} />
    <View pointerEvents="box-none" style={{ position: "absolute", right: 9, top: Math.max(insets.top, 7) + 62, transform: actionsDrag.transform }} onLayout={actionsDrag.onLayout}>
      <View style={{ alignItems: "center", gap: 7 }}>
        <View style={{ backgroundColor: "rgba(255,255,255,.95)", borderRadius: 12, borderWidth: 1, borderColor: "#dce6e6", elevation: 3 }}><Grip handlers={actionsDrag.gripProps} /></View>
        {layerMenu ? <View style={{ position: "absolute", right: 66, top: 32, width: 186, backgroundColor: "#fff", borderRadius: 14, borderWidth: 1, borderColor: "#dce6e6", padding: 6, gap: 2, elevation: 8, shadowColor: "#123c43", shadowOpacity: 0.16, shadowRadius: 10 }}>
          <Text style={{ fontSize: 10, fontWeight: "900", color: "#647773", paddingHorizontal: 8, paddingVertical: 4 }}>لایه نقشه</Text>
          {LAYERS.map(item => <Pressable key={item.key} onPress={() => { setLayer(item.key); setLayerMenu(false); setMessage("لایهٔ " + item.label + " انتخاب شد."); }} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 9, backgroundColor: layer === item.key ? "#e4f3f1" : "transparent" }}>
            <Ionicons name={item.icon} size={16} color={layer === item.key ? "#147d78" : "#47605d"} /><Text style={{ flex: 1, fontSize: 11, fontWeight: layer === item.key ? "900" : "700", color: "#123c43", textAlign: "right" }}>{item.label}</Text>{layer === item.key ? <Ionicons name="checkmark" size={15} color="#147d78" /> : null}
          </Pressable>)}
          <Pressable onPress={() => setShowEdges(v => !v)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 9, marginTop: 3, borderTopWidth: 1, borderTopColor: "#e9efed" }}>
            <Ionicons name="swap-horizontal-outline" size={16} color={showEdges ? "#147d78" : "#47605d"} /><Text style={{ flex: 1, fontSize: 11, fontWeight: "800", color: "#123c43", textAlign: "right" }}>طول اضلاع روی نقشه</Text>{showEdges ? <Ionicons name="checkmark" size={15} color="#147d78" /> : null}
          </Pressable>
        </View> : null}
        <RoundAction icon="layers-outline" label="لایه نقشه" active={layerMenu} onPress={() => setLayerMenu(v => !v)} />
        <RoundAction icon="locate" label="مکان من" onPress={() => { void locate().then(f => { if (f) setRecenter({ latitude: f.latitude, longitude: f.longitude }); }); }} disabled={busy} />
        <RoundAction icon="add-circle-outline" label="ثبت GPS" onPress={() => { void recordGps(); }} disabled={!ready || busy} />
        <RoundAction icon="hand-left-outline" label="نقطه دستی" active={mode === "point"} onPress={() => begin(mode === "point" ? "idle" : "point")} />
        <RoundAction icon="shapes-outline" label="پلیگون" active={mode === "polygon"} onPress={() => begin(mode === "polygon" ? "idle" : "polygon")} />
        <RoundAction icon={watching ? "pause-outline" : "pulse-outline"} label={watching ? "توقف زنده" : "GPS زنده"} active={watching} onPress={() => { void toggleWatch(); }} disabled={busy} />
        <RoundAction icon="list-outline" label="نقاط" onPress={() => router.push("/(tabs)/map")} />
      </View>
    </View>
    <View pointerEvents="box-none" style={{ position: "absolute", left: 9, right: 76, bottom: Math.max(insets.bottom, 7) + 7, transform: cardDrag.transform }} onLayout={cardDrag.onLayout}>
      <View style={{ backgroundColor: "rgba(255,255,255,.98)", borderRadius: 19, padding: 12, gap: 9, borderWidth: 1, borderColor: "#dce6e6", elevation: 7 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><Grip handlers={cardDrag.gripProps} /><Text style={{ fontSize: 10, color: "#647773" }}>{points.length} نقطه · {shapes.length} هندسه</Text><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: watching ? "#1b9a75" : "#a8b6b1" }} /></View>
          <Text style={{ fontSize: 12, fontWeight: "900", color: "#123c43" }}>{mode === "polygon" ? "ترسیم پلیگون" : mode === "point" ? "ثبت نقطه دستی" : "وضعیت برداشت"}</Text>
        </View>
        {mode === "polygon" ? <View style={{ backgroundColor: "#fff7e9", borderRadius: 12, padding: 10, gap: 5 }}>
          <Text style={{ fontSize: 12, fontWeight: "900", color: "#9a641b", textAlign: "right" }}>{"مرحله " + (draftIds.length + 1) + " · افزودن رأس پلیگون"}</Text>
          <Text style={{ fontSize: 10, color: "#896d48", textAlign: "right" }}>روی نقشه محل رأس بعدی را لمس کنید. طول اضلاع و مساحت در لحظه نمایش داده می‌شود.</Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <MetricBox label="تعداد رأس" value={String(draftIds.length)} />
            <MetricBox label="مساحت فعلی" value={draftArea ? draftArea.toFixed(2) : "—"} unit="m²" />
            <MetricBox label="طول کل / محیط" value={draftPerimeter ? draftPerimeter.toFixed(2) : "—"} unit="m" />
          </View>
          <View style={{ flexDirection: "row", gap: 6 }}>
            <MetricBox label="طول آخرین ضلع" value={lastEdge == null ? "—" : lastEdge.toFixed(2)} unit="m" />
            <MetricBox label="طول اضلاع (زنده)" value={draftEdges.length ? draftEdges.map(e => e.toFixed(1)).join(" · ") : "—"} unit="m" />
          </View>
          <View style={{ flexDirection: "row", gap: 7 }}>
            <Pressable onPress={undoVertex} disabled={!draftIds.length} style={{ flex: 1, backgroundColor: "#fff", borderWidth: 1, borderColor: "#ead9b9", borderRadius: 10, padding: 9, alignItems: "center", opacity: draftIds.length ? 1 : 0.4 }}><Text style={{ fontSize: 11, fontWeight: "800", color: "#8c5c1c" }}>بازگشت یک رأس</Text></Pressable>
            <Pressable onPress={cancelDraft} style={{ flex: 1, backgroundColor: "#fff", borderWidth: 1, borderColor: "#ead9b9", borderRadius: 10, padding: 9, alignItems: "center" }}><Text style={{ fontSize: 11, fontWeight: "800", color: "#8c5c1c" }}>لغو ترسیم</Text></Pressable>
            <Pressable onPress={finishPolygon} disabled={draftIds.length < 3} style={{ flex: 1, backgroundColor: "#147d78", borderRadius: 10, padding: 9, alignItems: "center", opacity: draftIds.length >= 3 ? 1 : 0.4 }}><Text style={{ fontSize: 11, fontWeight: "900", color: "#fff" }}>تکمیل پلیگون</Text></Pressable>
          </View>
        </View> : mode === "point" ? <View style={{ backgroundColor: "#eaf4f2", borderRadius: 11, padding: 9 }}><Text style={{ fontSize: 11, color: "#126c66", fontWeight: "800", textAlign: "right" }}>حالت ثبت دستی فعال است؛ محل نقطه را روی نقشه لمس کنید.</Text><Pressable onPress={() => setMode("idle")} style={{ marginTop: 6, alignSelf: "flex-end" }}><Text style={{ fontSize: 11, color: "#123c43", fontWeight: "900" }}>خروج از ثبت دستی</Text></Pressable></View> : null}
        <View style={{ flexDirection: "row", gap: 7 }}><MetricBox label="X · Easting" value={utm ? utm.easting.toFixed(3) : "—"} unit="m" /><MetricBox label="Y · Northing" value={utm ? utm.northing.toFixed(3) : "—"} unit="m" /><MetricBox label="Z · ارتفاع GNSS" value={currentFix?.altitude == null ? "—" : currentFix.altitude.toFixed(2)} unit="m" /></View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}><Text style={{ fontSize: 9, color: "#647773" }}>{utm ? "UTM " + utm.zone + utm.band + " · زنده · دقت " + (currentFix?.accuracy == null ? "—" : currentFix.accuracy.toFixed(1) + " m") : "در انتظار GPS..."}</Text>{busy ? <ActivityIndicator color="#147d78" /> : <Pressable onPress={undoLastSaved} disabled={!points.length} style={{ paddingHorizontal: 9, paddingVertical: 6, borderRadius: 9, backgroundColor: "#fbeaec", opacity: points.length ? 1 : 0.4 }}><Text style={{ fontSize: 10, color: "#b84c53", fontWeight: "800" }}>حذف آخرین نقطه</Text></Pressable>}</View>
        {message || storageError ? <Text style={{ fontSize: 10, color: storageError ? "#b84c53" : "#147d78", textAlign: "right" }}>{message || storageError}</Text> : null}
      </View>
    </View>
  </View>;
}
function DraggableHeader({ drag, insets, router, activeProject, ntripStatus }: { drag: ReturnType<typeof useDraggable>; insets: { top: number }; router: ReturnType<typeof useRouter>; activeProject: string; ntripStatus: string }) {
  return <SafeAreaView pointerEvents="box-none" edges={["top"]} style={{ position: "absolute", top: 0, left: 0, right: 0, transform: drag.transform }} onLayout={drag.onLayout as ViewProps["onLayout"]}>
    <View style={{ marginHorizontal: 10, marginTop: 4, backgroundColor: "rgba(255,255,255,.97)", borderRadius: 17, padding: 11, borderWidth: 1, borderColor: "#dce6e6", flexDirection: "row", alignItems: "center", gap: 8, elevation: 4 }}>
      <Grip handlers={drag.gripProps} />
      <Pressable onPress={() => router.push("/(tabs)/receiver")} style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: "#e4f3f1", alignItems: "center", justifyContent: "center" }}><Ionicons name="radio-outline" size={21} color="#123c43" /></Pressable>
      <View style={{ flex: 1, alignItems: "flex-end", gap: 2 }}><Text style={{ fontSize: 10, color: "#147d78", fontWeight: "900" }}>رَه‌یاب · برداشت میدانی</Text><Text numberOfLines={1} style={{ fontSize: 15, color: "#123c43", fontWeight: "900" }}>{activeProject}</Text></View>
      <View style={{ backgroundColor: ntripStatus === "receiving" ? "#e4f3f1" : "#f2f4f2", paddingHorizontal: 9, paddingVertical: 7, borderRadius: 10 }}><Text style={{ fontSize: 9, fontWeight: "800", color: ntripStatus === "receiving" ? "#147d78" : "#647773" }}>{ntripStatus === "receiving" ? "NTRIP دریافت" : "GPS گوشی"}</Text></View>
    </View>
  </SafeAreaView>;
}
