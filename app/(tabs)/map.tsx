import { useMemo, useState } from "react";
import { Text, View, Pressable, useWindowDimensions } from "react-native";
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from "react-native-svg";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Page, S, SectionTitle, StorageNotice } from "@/components/survey-ui";
import { useSurvey } from "@/components/survey-provider";
import { isUTMDomainValid, polygonAreaSquareMeters, shapeLength, toUTM } from "@/lib/surveying";
import GoogleSurveyMap from "@/components/GoogleSurveyMap";

const VW = 360;
const VH = 250;

type PlotPoint = { id: string; name: string; x: number; y: number; current?: boolean };
type ProjectedPoint = { id: string; name: string; easting: number; northing: number; current?: boolean };

export default function MapScreen() {
  const { width: windowWidth } = useWindowDimensions();
  const width = Math.max(280, Math.min(windowWidth - 40, 520));
  const { points, shapes, currentFix, createShape, addPoint, storageError } = useSurvey();
  const [selected, setSelected] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [captureMode, setCaptureMode] = useState<"off" | "manual" | "polygon">("off");
  const [draftIds, setDraftIds] = useState<string[]>([]);

  const plotted = useMemo(() => {
    const validPoints = points.filter((point) => isUTMDomainValid(point.latitude, point.longitude));
    const currentValid = currentFix != null && isUTMDomainValid(currentFix.latitude, currentFix.longitude);
    if (!validPoints.length && !currentValid) return [] as PlotPoint[];
    const zone = validPoints.length
      ? toUTM(validPoints[0]!.latitude, validPoints[0]!.longitude).zone
      : toUTM(currentFix!.latitude, currentFix!.longitude).zone;
    const projectHemisphere = validPoints.length
      ? toUTM(validPoints[0]!.latitude, validPoints[0]!.longitude).hemisphere
      : toUTM(currentFix!.latitude, currentFix!.longitude).hemisphere;
    const projected: ProjectedPoint[] = validPoints.map((point) => ({ id: point.id, name: point.name, ...toUTM(point.latitude, point.longitude, zone) }));
    if (currentValid) {
      const currentUtm = toUTM(currentFix!.latitude, currentFix!.longitude);
      // Don't distort a saved project by forcing a live point from a different UTM zone into it.
      if (currentUtm.zone === zone && currentUtm.hemisphere === projectHemisphere) {
        projected.push({ id: "__current_fix__", name: "موقعیت جاری", current: true, ...currentUtm });
      }
    }
    const eastings = projected.map((item) => item.easting);
    const northings = projected.map((item) => item.northing);
    const minE = Math.min(...eastings), maxE = Math.max(...eastings), minN = Math.min(...northings), maxN = Math.max(...northings);
    const spanE = Math.max(maxE - minE, 4), spanN = Math.max(maxN - minN, 4);
    const scale = Math.min((VW - 78) / spanE, (VH - 74) / spanN);
    const centerE = (minE + maxE) / 2, centerN = (minN + maxN) / 2;
    return projected.map((item) => ({ id: item.id, name: item.name, current: item.current, x: VW / 2 + (item.easting - centerE) * scale, y: VH / 2 - (item.northing - centerN) * scale }));
  }, [points, currentFix]);
  const pointMap = new Map(plotted.map((point) => [point.id, point]));

  const doCreate = (kind: "line" | "polygon") => {
    const result = createShape(kind, selected);
    if (!result) {
      setMessage(kind === "line" ? "برای ساخت خط، دست‌کم دو نقطه انتخاب کنید." : "برای ساخت پلیگون، حداقل سه نقطه انتخاب کنید.");
      return;
    }
    setMessage(`${result.name} از ${result.pointIds.length} نقطه ساخته شد.`);
    setSelected([]);
  };

  const mapTap = (latitude: number, longitude: number) => {
    if (captureMode === "off") return;
    const point = addPoint({ latitude, longitude, altitude: null, accuracy: null, capturedAt: new Date().toISOString() }, undefined, "manual");
    if (captureMode === "polygon") setDraftIds((ids) => [...ids, point.id]);
    setMessage(`${point.name} به‌عنوان نقطهٔ دستی ثبت شد.`);
  };
  const savePolygon = () => {
    if (draftIds.length < 3) { setMessage("برای ذخیرهٔ پلیگون حداقل سه نقطهٔ دستی لازم است."); return; }
    const shape = createShape("polygon", draftIds);
    if (!shape) { setMessage("ذخیرهٔ پلیگون ناموفق بود."); return; }
    setMessage(`${shape.name} از ${shape.pointIds.length} نقطه ساخته شد.`);
    setDraftIds([]);
    setCaptureMode("off");
  };
  const mapCenter = currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude } : points[0] ? { latitude: points[0].latitude, longitude: points[0].longitude } : null;
  const draftPoints = draftIds.map((id) => points.find((point) => point.id === id)).filter((point): point is NonNullable<typeof point> => Boolean(point)).map(({ id, name, latitude, longitude }) => ({ id, name, latitude, longitude }));

  const currentUtm = currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude) ? toUTM(currentFix.latitude, currentFix.longitude) : null;
  return <Page eyebrow="نمای محلی UTM" title="نقشهٔ برداشت" subtitle="نقشهٔ تعاملی برای ثبت دستی؛ نمایش شماتیک UTM نیز برای اندازه‌گیری‌های محلی حفظ شده است.">
    <StorageNotice message={storageError} />
    <Card>
      <SectionTitle trailing={<Badge label={captureMode === "polygon" ? `${draftIds.length} رأس در پیش‌نویس` : captureMode === "manual" ? "ثبت دستی فعال" : "ثبت غیرفعال"} tone={captureMode === "off" ? "neutral" : "good"} />}>نقشهٔ تعاملی</SectionTitle>
      <GoogleSurveyMap initialCenter={mapCenter} currentLocation={currentUtm ? { latitude: currentFix!.latitude, longitude: currentFix!.longitude } : null} points={points} shapes={shapes} draftPoints={draftPoints} draftIsPolygon={captureMode === "polygon"} drawMode={captureMode !== "off"} onMapTap={mapTap} onLoadError={setMessage} />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><AppButton label={captureMode === "manual" ? "پایان ثبت دستی" : "ثبت نقطهٔ دستی"} icon="add-circle-outline" variant={captureMode === "manual" ? "primary" : "secondary"} onPress={() => setCaptureMode((mode) => mode === "manual" ? "off" : "manual")} /></View>
        <View style={{ flex: 1 }}><AppButton label={captureMode === "polygon" ? "پایان رأس‌گیری" : "حالت پلیگون"} icon="shapes-outline" variant={captureMode === "polygon" ? "primary" : "secondary"} onPress={() => { setDraftIds([]); setCaptureMode((mode) => mode === "polygon" ? "off" : "polygon"); }} /></View>
      </View>
      {captureMode === "polygon" ? <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><AppButton label={`ذخیره پلیگون (${draftIds.length})`} icon="save-outline" onPress={savePolygon} /></View>
        <View style={{ flex: 1 }}><AppButton label="پاک‌کردن پیش‌نویس" icon="trash-outline" variant="secondary" onPress={() => setDraftIds([])} /></View>
      </View> : null}
    </Card>
    <Card style={{ padding: 10, overflow: "hidden" }}>
      <View style={{ borderRadius: 17, overflow: "hidden", backgroundColor: "#EEF2EA" }}>
        <Svg width={width - 22} height={250} viewBox={`0 0 ${VW} ${VH}`}>
          <Rect x="0" y="0" width={VW} height={VH} fill="#EEF2EA" />
          {Array.from({ length: 9 }, (_, index) => <Line key={`v${index}`} x1={index * 45} y1={0} x2={index * 45} y2={VH} stroke="#DCE5DA" strokeWidth={0.7} />)}
          {Array.from({ length: 7 }, (_, index) => <Line key={`h${index}`} x1={0} y1={index * 42} x2={VW} y2={index * 42} stroke="#DCE5DA" strokeWidth={0.7} />)}
          <Polyline points="0,198 44,174 83,181 119,145 158,154 191,117 235,131 273,93 319,102 360,65" fill="none" stroke="#D3DFD0" strokeWidth={2} />
          <Polyline points="0,221 49,197 93,205 128,169 173,176 207,143 250,155 286,117 329,123 360,97" fill="none" stroke="#D3DFD0" strokeWidth={1.5} />
          <Line x1="319" y1="26" x2="319" y2="54" stroke={C.greenDeep} strokeWidth={1.5} /><Polygon points="319,16 314,27 324,27" fill={C.greenDeep} /><SvgText x="319" y="66" fill={C.greenDeep} fontSize="10" textAnchor="middle">N</SvgText>
          {shapes.map((shape) => {
            const members = shape.pointIds.map((id) => pointMap.get(id)).filter((point): point is PlotPoint => Boolean(point));
            const minimum = shape.kind === "polygon" ? 3 : 2;
            if (members.length !== shape.pointIds.length || members.length < minimum) return null;
            const coords = members.map((point) => `${point.x},${point.y}`).join(" ");
            return shape.kind === "polygon" && members.length >= 3
              ? <Polygon key={shape.id} points={coords} fill="rgba(38,115,92,0.12)" stroke={C.green} strokeWidth={2.5} />
              : <Polyline key={shape.id} points={coords} fill="none" stroke={C.green} strokeWidth={3} />;
          })}
          {plotted.length === 0 ? <>
            <Circle cx={VW / 2} cy={VH / 2} r={25} fill="none" stroke="#91AA9A" strokeDasharray="3 4" strokeWidth={1.3} />
            <Line x1={VW / 2 - 8} y1={VH / 2} x2={VW / 2 + 8} y2={VH / 2} stroke={C.green} strokeWidth={2} />
            <Line x1={VW / 2} y1={VH / 2 - 8} x2={VW / 2} y2={VH / 2 + 8} stroke={C.green} strokeWidth={2} />
          </> : null}
          {plotted.map((point, index) => point.current
            ? <CurrentPosition key={point.id} x={point.x} y={point.y} />
            : <ReactPoint key={point.id} x={point.x} y={point.y} label={String(index + 1)} selected={selected.includes(point.id)} />)}
          <SvgText x="14" y="232" fill="#607469" fontSize="9">UTM · نمایش شماتیک</SvgText>
        </Svg>
      </View>
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label={currentUtm ? "موقعیت جاری" : "بدون fix معتبر"} tone={currentUtm ? "good" : "neutral"} icon="locate-outline" />}>نقطهٔ UTM کنونی</SectionTitle>
      {currentUtm ? <Text style={[S.mono, { textAlign: "right", lineHeight: 24 }]}>{currentUtm.easting.toFixed(4)} E · {currentUtm.northing.toFixed(4)} N · زون {currentUtm.zone}{currentUtm.band}</Text> : <Text style={S.small}>موقعیت را از صفحهٔ برداشت دریافت کنید؛ fix خارج از محدودهٔ UTM نمایش داده نمی‌شود.</Text>}
      {currentUtm && plotted.every((point) => !point.current) ? <Text style={S.small}>موقعیت جاری در زون/نیم‌کره‌ای متفاوت از نقاط این پروژه است؛ برای جلوگیری از تصویرسازی نادرست، روی نمودار هم‌پوشان نشده است.</Text> : null}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.greenDeep }} /><Text style={S.small}>نقطهٔ ثبت‌شده</Text><View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: C.blue, marginLeft: 10 }} /><Text style={S.small}>موقعیت جاری</Text></View>
    </Card>

    <View style={{ flexDirection: "row", gap: 9 }}>
      <View style={{ flex: 1 }}><AppButton label={`ساخت خط (${selected.length})`} icon="git-branch-outline" onPress={() => doCreate("line")} variant="secondary" /></View>
      <View style={{ flex: 1 }}><AppButton label={`ساخت پلیگون (${selected.length})`} icon="shapes-outline" onPress={() => doCreate("polygon")} variant="secondary" /></View>
    </View>
    {message ? <Text style={[S.small, { color: C.green, fontWeight: "700" }]}>{message}</Text> : null}

    <Card>
      <SectionTitle trailing={<Badge label={`${selected.length} انتخاب`} />}>انتخاب رأس‌ها</SectionTitle>
      {points.length ? <View style={{ gap: 8 }}>{points.map((point, index) => {
        const chosen = selected.includes(point.id);
        const valid = isUTMDomainValid(point.latitude, point.longitude);
        const utm = valid ? toUTM(point.latitude, point.longitude) : null;
        return <Pressable key={point.id} onPress={() => valid ? setSelected((current) => chosen ? current.filter((id) => id !== point.id) : [...current, point.id]) : setMessage("این نقطه در بازهٔ UTM نیست و برای هندسه انتخاب نمی‌شود.")} style={({ pressed }) => [{ borderRadius: 14, borderWidth: 1, borderColor: chosen ? C.green : C.line, backgroundColor: chosen ? C.greenPale : C.paper, padding: 11, flexDirection: "row", alignItems: "center", gap: 10 }, !valid && { opacity: 0.6 }, pressed && { opacity: 0.8 }]}>
          <Ionicons name={chosen ? "checkmark-circle" : "ellipse-outline"} size={20} color={chosen ? C.green : C.muted} />
          <View style={{ flex: 1, gap: 3, alignItems: "flex-end" }}><Text style={[S.body, { fontWeight: "800" }]}>{point.name}</Text><Text style={[S.small, { writingDirection: "ltr", textAlign: "left" }]}>{utm ? `${utm.easting.toFixed(4)} E · ${utm.northing.toFixed(4)} N · ${utm.zone}${utm.band}` : "خارج از بازهٔ UTM"}</Text></View>
          <Text style={{ color: C.muted, fontSize: 11 }}>{index + 1}</Text>
        </Pressable>;
      })}</View> : <Text style={S.small}>برای نمایش نقطه، ابتدا از صفحهٔ برداشت موقعیت ثبت کنید یا مختصات دستی بسازید.</Text>}
    </Card>

    <Card>
      <SectionTitle>اندازهٔ هندسه‌ها</SectionTitle>
      {shapes.length ? shapes.map((shape) => {
        const members = shape.pointIds.map((id) => points.find((point) => point.id === id)).filter((point): point is NonNullable<typeof point> => Boolean(point));
        const minimum = shape.kind === "line" ? 2 : 3;
        const valid = members.length === shape.pointIds.length && members.length >= minimum && members.every((point) => isUTMDomainValid(point.latitude, point.longitude));
        const value = !valid ? "مختصات UTM معتبر نیست" : shape.kind === "line" ? `${shapeLength(members).toFixed(2)} m` : `${polygonAreaSquareMeters(members).toFixed(2)} m² · محیط ${shapeLength([...members, members[0]!]).toFixed(2)} m`;
        return <View key={shape.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          <Badge label={`${shape.kind === "line" ? "خط" : "پلیگون"} · ${members.length} رأس`} tone="good" />
          <View style={{ alignItems: "flex-end", gap: 2 }}><Text style={[S.body, { fontWeight: "800" }]}>{shape.name}</Text><Text style={S.mono}>{value}</Text></View>
        </View>;
      }) : <Text style={S.small}>با انتخاب نقاط و ساخت خط/پلیگون، طول یا مساحت در اینجا نمایش داده می‌شود.</Text>}
    </Card>
  </Page>;
}

function ReactPoint({ x, y, label, selected }: { x: number; y: number; label: string; selected: boolean }) {
  return <>
    {selected ? <Circle cx={x} cy={y} r={15} fill="none" stroke={C.amber} strokeWidth={2} /> : null}
    <Circle cx={x} cy={y} r={9} fill={C.greenDeep} stroke="#FFFFFF" strokeWidth={2} />
    <SvgText x={x} y={y + 3.5} fill="#FFFFFF" fontSize="9" fontWeight="700" textAnchor="middle">{label}</SvgText>
  </>;
}

function CurrentPosition({ x, y }: { x: number; y: number }) {
  return <>
    <Circle cx={x} cy={y} r={13} fill="rgba(65,122,135,0.16)" stroke={C.blue} strokeWidth={2} />
    <Circle cx={x} cy={y} r={4} fill={C.blue} />
  </>;
}
