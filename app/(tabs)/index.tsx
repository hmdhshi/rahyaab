import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Metric, Page, S, SectionTitle, StorageNotice } from "@/components/survey-ui";
import { useSurvey, type CurrentFix } from "@/components/survey-provider";
import GoogleSurveyMap from "@/components/GoogleSurveyMap";
import { isUTMDomainValid, qualityNotices, toUTM } from "@/lib/surveying";
import { useLiveGnss } from "@/hooks/use-live-gnss";

const EMPTY_MAP_DRAFT: { id: string; name: string; latitude: number; longitude: number }[] = [];
const ignoreMapTap = () => undefined;

function fixFromLocation(position: Location.LocationObject): CurrentFix {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    altitude: position.coords.altitude,
    accuracy: position.coords.accuracy,
    verticalAccuracy: position.coords.altitudeAccuracy,
    speed: position.coords.speed,
    course: position.coords.heading != null && position.coords.heading >= 0 ? position.coords.heading : null,
    capturedAt: new Date(position.timestamp).toISOString(),
  };
}

export default function CaptureScreen() {
  const router = useRouter();
  const { points, shapes, currentFix, setCurrentFix, addPoint, ready, storageError, ntripStatus, activeProject } = useSurvey();
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [message, setMessage] = useState("");
  const [locationPermissionReady, setLocationPermissionReady] = useState(false);
  const subscription = useRef<Location.LocationSubscription | null>(null);
  const { compass, compassError, satellites, satelliteEvent, satelliteState, dop } = useLiveGnss(locationPermissionReady, locationPermissionReady && watching);
  const latestPoint = points[points.length - 1] ?? null;
  const captureMapCenter = currentFix
    ? { latitude: currentFix.latitude, longitude: currentFix.longitude }
    : latestPoint
      ? { latitude: latestPoint.latitude, longitude: latestPoint.longitude }
      : null;
  const handleMapLoadError = useCallback((_error: string) => undefined, []);

  useEffect(() => () => subscription.current?.remove(), []);
  const startAutomaticWatch = useCallback(async () => {
    if (subscription.current) return;
    try {
      subscription.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 1, timeInterval: 1000 },
        (position) => {
          const fix = fixFromLocation(position);
          if (isUTMDomainValid(fix.latitude, fix.longitude)) setCurrentFix(fix);
        },
      );
      setWatching(true);
    } catch { /* explicit controls remain available if OS denies background sensor startup */ }
  }, [setCurrentFix]);

  useEffect(() => {
    let mounted = true;
    void Location.getForegroundPermissionsAsync()
      .then((permission) => { if (mounted && permission.status === "granted") { setLocationPermissionReady(true); void startAutomaticWatch(); } })
      .catch(() => undefined);
    return () => { mounted = false; };
  }, [startAutomaticWatch]);

  const captureOnce = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setMessage("برای دریافت موقعیت، مجوز مکان‌یابی هنگام استفاده از اپ را از تنظیمات Android بدهید.");
        return null;
      }
      setLocationPermissionReady(true);
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const fix = fixFromLocation(position);
      if (!isUTMDomainValid(fix.latitude, fix.longitude)) {
        setCurrentFix(null);
        setMessage("این موقعیت خارج از بازهٔ پوشش UTM است؛ نقطه ثبت نشد.");
        return null;
      }
      setCurrentFix(fix);
      return fix;
    } catch {
      setMessage("موقعیت دریافت نشد. GPS و مجوز مکان‌یابی دستگاه را بررسی کنید.");
      return null;
    } finally {
      setBusy(false);
    }
  }, [setCurrentFix]);

  const toggleWatch = async () => {
    if (watching) {
      subscription.current?.remove();
      subscription.current = null;
      setWatching(false);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setMessage("برای دریافت زنده، مجوز مکان‌یابی foreground لازم است.");
        return;
      }
      setLocationPermissionReady(true);
      subscription.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, distanceInterval: 1, timeInterval: 1500 },
        (position) => {
          const fix = fixFromLocation(position);
          if (!isUTMDomainValid(fix.latitude, fix.longitude)) {
            subscription.current?.remove();
            subscription.current = null;
            setWatching(false);
            setCurrentFix(null);
            setMessage("موقعیت فعلی خارج از بازهٔ UTM است؛ برداشت متوقف شد.");
            return;
          }
          setCurrentFix(fix);
        },
      );
      setWatching(true);
    } catch {
      setMessage("شروع دریافت زنده ناموفق بود؛ تنظیمات موقعیت‌یابی دستگاه را بررسی کنید.");
    } finally {
      setBusy(false);
    }
  };

  const recordPoint = async () => {
    if (!ready) return;
    const fix = currentFix ?? await captureOnce();
    if (!fix || !isUTMDomainValid(fix.latitude, fix.longitude)) return;
    const point = addPoint(fix, undefined, "phone");
    setMessage(`${point.name} ذخیره شد؛ مختصات و دقت ثبت‌شده از دستگاه هستند.`);
  };

  let utm: ReturnType<typeof toUTM> | null = null;
  if (currentFix) {
    try { utm = toUTM(currentFix.latitude, currentFix.longitude); } catch { utm = null; }
  }
  const notices = currentFix ? qualityNotices({ latitude: currentFix.latitude, longitude: currentFix.longitude, accuracy: currentFix.accuracy }, points) : [];
  const ntripLabel = ntripStatus === "receiving" ? "جریان دریافت می‌شود" : ntripStatus === "connecting" ? "در حال اتصال" : ntripStatus === "error" ? "خطای اتصال" : ntripStatus === "closed" ? "اتصال بسته است" : "اتصال برقرار نیست";
  const captureTime = currentFix && Number.isFinite(Date.parse(currentFix.capturedAt))
    ? new Date(currentFix.capturedAt).toLocaleString("fa-IR")
    : "—";

  return <Page eyebrow="میز کار میدانی" title="برداشت" subtitle="مختصات روشن، وضعیت واقعی؛ بدون حدس‌زدن RTK.">
    <StorageNotice message={storageError} />
    <View style={S.cardDark}>
      <View style={S.sectionRow}>
        <Badge label={ntripStatus === "receiving" ? "NTRIP: داده می‌رسد · RTK نامشخص" : "RTK: تأیید نشده"} tone={ntripStatus === "receiving" ? "good" : "warning"} icon="radio-outline" />
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Text style={{ color: "#C9D9D0", fontSize: 11, fontWeight: "700", writingDirection: "rtl" }}>وضعیت موقعیت دستگاه</Text>
          <Text style={{ color: "#FFFFFF", fontSize: 19, fontWeight: "800", writingDirection: "rtl" }}>{currentFix ? "موقعیت دریافت شد" : "منتظر دریافت موقعیت"}</Text>
        </View>
      </View>
      <View style={{ borderRadius: 12, backgroundColor: "rgba(255,255,255,0.07)", padding: 10, gap: 5 }}>
        <View style={S.sectionRow}>
          <Badge label={currentFix ? "نامشخص" : "بدون موقعیت"} tone={currentFix ? "warning" : "neutral"} icon="navigate-outline" />
          <Text style={{ color: "#FFFFFF", fontSize: 14, fontWeight: "800", writingDirection: "rtl" }}>نوع Fix</Text>
        </View>
        <Text style={{ color: "#C9D9D0", fontSize: 11, lineHeight: 17, textAlign: "right", writingDirection: "rtl" }}>
          {currentFix ? "موقعیت گوشی موجود است؛ Android Location نوع 2D/3D، DGPS یا RTK را گزارش نمی‌کند." : "پس از دریافت موقعیت، نوع حل فقط در صورت ارائهٔ دادهٔ معتبر گیرنده نمایش داده می‌شود."}
        </Text>
      </View>
      <AppButton label={ntripStatus === "receiving" ? "مدیریت اتصال NTRIP" : "اتصال به NTRIP"} icon="radio-outline" onPress={() => router.push("/(tabs)/receiver")} />
      <View style={{ borderRadius: 15, backgroundColor: "rgba(255,255,255,0.07)", padding: 13, gap: 10 }}>
        {utm ? <>
          <Text style={{ color: "#C9D9D0", fontSize: 11, textAlign: "right", writingDirection: "rtl" }}>UTM · زون {utm.zone}{utm.band} · متر</Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 10, textAlign: "right" }}>Easting (m)</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: 18, fontWeight: "800", textAlign: "left", writingDirection: "ltr", fontVariant: ["tabular-nums"] }}>{utm.easting.toFixed(4)}</Text></View>
            <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 10, textAlign: "right" }}>Northing (m)</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: 18, fontWeight: "800", textAlign: "left", writingDirection: "ltr", fontVariant: ["tabular-nums"] }}>{utm.northing.toFixed(4)}</Text></View>
          </View>
        </> : <>
          <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700", textAlign: "right", writingDirection: "rtl" }}>مختصات پس از دریافت نمایش داده می‌شود</Text>
          <Text style={{ color: "#C9D9D0", fontSize: 12, lineHeight: 19, textAlign: "right", writingDirection: "rtl" }}>از مجوز موقعیت foreground استفاده می‌شود. این داده به‌تنهایی تصحیح RTK یا شمیم نیست.</Text>
        </>}
      </View>
      {currentFix ? <View style={{ flexDirection: "row", gap: 8 }}>
        <Metric label="سرعت گزارش‌شده" value={currentFix.speed == null || currentFix.speed < 0 ? "—" : (currentFix.speed * 3.6).toFixed(1)} unit="km/h" style={{ backgroundColor: "rgba(255,255,255,0.09)" }} />
        <Metric label="دقت افقی" value={currentFix.accuracy == null ? "—" : currentFix.accuracy.toFixed(1)} unit="متر" style={{ backgroundColor: "rgba(255,255,255,0.09)" }} />
        <Metric label="ارتفاع بیضوی" value={currentFix.altitude == null ? "—" : currentFix.altitude.toFixed(1)} unit="متر" style={{ backgroundColor: "rgba(255,255,255,0.09)" }} />
      </View> : null}
      <View style={{ gap: 9 }}>
        <AppButton label={busy ? "در حال دریافت…" : currentFix ? "به‌روزرسانی موقعیت" : "دریافت موقعیت گوشی"} icon={busy ? undefined : "locate-outline"} disabled={busy} onPress={() => { void captureOnce(); }} />
        {busy ? <ActivityIndicator color={C.lime} /> : null}
        <View style={{ flexDirection: "row", gap: 9 }}>
          <AppButton label={watching ? "توقف دریافت زنده" : "دریافت زنده"} icon={watching ? "pause-outline" : "pulse-outline"} variant="secondary" onPress={() => { void toggleWatch(); }} style={{ flex: 1 }} />
          <Pressable onPress={() => { void recordPoint(); }} disabled={!ready || busy} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, minHeight: 45, borderRadius: 14, backgroundColor: C.lime, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6 }, pressed && { opacity: 0.8 }]}>
            <Ionicons name="add-circle-outline" size={18} color={C.greenDeep} /><Text style={{ color: C.greenDeep, fontSize: 13, fontWeight: "900", writingDirection: "rtl" }}>ثبت نقطه</Text>
          </Pressable>
        </View>
      </View>
    </View>

    <Card>
      <SectionTitle trailing={<Badge label={`${points.length} نقطهٔ پروژه`} tone={points.length ? "good" : "neutral"} icon="map-outline" />}>نقشهٔ آنلاین برداشت</SectionTitle>
      <Text style={S.small}>نقاط ذخیره‌شدهٔ همین پروژه روی Google Maps نشان داده می‌شوند؛ پس از «ثبت نقطه»، نشانگر تازه به‌روزرسانی و نقشه روی آن متمرکز می‌شود.</Text>
      <GoogleSurveyMap initialCenter={captureMapCenter} currentLocation={currentFix && isUTMDomainValid(currentFix.latitude, currentFix.longitude) ? { latitude: currentFix.latitude, longitude: currentFix.longitude } : null} focusPoint={latestPoint} points={points} shapes={shapes} draftPoints={EMPTY_MAP_DRAFT} draftIsPolygon={false} drawMode={false} onMapTap={ignoreMapTap} onLoadError={handleMapLoadError} />
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label={ntripLabel} tone={ntripStatus === "receiving" ? "good" : ntripStatus === "error" ? "warning" : "neutral"} icon="radio-outline" />}>جزئیات موقعیت و اتصال</SectionTitle>
      {[
        ["نام پروژه", activeProject.name],
        ["سیستم مختصات", "WGS84 جغرافیایی · EPSG:4326 (UTM بر اساس موقعیت)"],
        ["گیرنده GNSS", currentFix ? "موقعیت داخلی Android · NMEA خام در دسترس نیست" : "—"],
        ["زمان برداشت", captureTime],
        ["عرض جغرافیایی", currentFix ? currentFix.latitude.toFixed(8) : "—"],
        ["طول جغرافیایی", currentFix ? currentFix.longitude.toFixed(8) : "—"],
        ["Course گزارش‌شده", currentFix?.course == null ? "ناموجود" : `${currentFix.course.toFixed(1)}°`],
        ["انحراف مغناطیسی", compass?.magneticDeclinationDegrees == null ? "ناموجود · جهت حقیقی حسگر ارائه نشده" : `${compass.magneticDeclinationDegrees.toFixed(1)}° (حقیقی − مغناطیسی)`],
        ["سرعت", currentFix?.speed == null || currentFix.speed < 0 ? "ناموجود" : `${currentFix.speed.toFixed(2)} m/s`],
        ["ارتفاع بیضوی h", currentFix?.altitude == null ? "ناموجود" : `${currentFix.altitude.toFixed(3)} m`],
        ["دقت عمودی", currentFix?.verticalAccuracy == null ? "ناموجود" : `${currentFix.verticalAccuracy.toFixed(2)} m`],
        ["ارتفاع ارتومتریک H", "ناموجود · تبدیل ژئوئید انجام نشده"],
        ["تعریف ژئوئید", "گیرنده/مدل ژئوئید ارائه نمی‌شود"],
        ["ارتفاع ژئوئید N", "ناموجود · مقدار صفر فرض نمی‌شود"],
        ["سن NMEA", "از Android Location API ارائه نمی‌شود؛ زمان Fix بالا موجود است"],
        ["کیفیت / RTK", currentFix ? "موقعیت سیستم Android · راه‌حل GNSS/RTK تأییدنشده" : "Fix دریافت نشده"],
        ["دقت افقی", currentFix?.accuracy == null ? "ناموجود" : `${currentFix.accuracy.toFixed(2)} m`],
        ["وضعیت NTRIP", ntripLabel],
      ].map(([label, value]) => <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12, borderTopWidth: 1, borderTopColor: C.line, paddingVertical: 8 }}>
        <Text style={[S.mono, { flex: 1, textAlign: "left", writingDirection: "ltr", fontSize: 13 }]}>{value}</Text>
        <Text style={[S.body, { fontWeight: "700" }]}>{label}</Text>
      </View>)}
      <Text style={S.small}>زمان و مختصات از آخرین موقعیت دریافت‌شده در این نشست هستند؛ «جریان دریافت می‌شود» به معنی تزریق RTCM به گیرنده یا RTK Fix نیست.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label={compass ? (compass.calibration >= 2 ? "حسگر آماده" : "کالیبراسیون ضعیف") : "قطب‌نما"} tone={compass && compass.calibration >= 2 ? "good" : "warning"} icon="compass-outline" />}>قطب‌نمای دستگاه</SectionTitle>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <View style={{ width: 94, height: 94, borderRadius: 47, borderWidth: 1, borderColor: C.line, alignItems: "center", justifyContent: "center", backgroundColor: "#F6F8F3" }}>
          <Text style={{ position: "absolute", top: 5, color: C.red, fontSize: 11, fontWeight: "900" }}>N</Text>
          <Ionicons name="navigate" size={34} color={C.green} style={{ transform: [{ rotate: `${compass?.degrees ?? 0}deg` }] }} />
        </View>
        <View style={{ flex: 1, gap: 5, alignItems: "flex-end" }}>
          <Text style={[S.mono, { fontSize: 27 }]}>{compass ? `${compass.degrees.toFixed(0)}°` : "—"}</Text>
          <Text style={S.body}>{compass ? (compass.reference === "true_north" ? "شمال حقیقی" : "شمال مغناطیسی") : "در انتظار حسگر"}</Text>
          <Text style={S.small}>{compass ? `کالیبراسیون: ${["نامعلوم", "ضعیف", "متوسط", "خوب"][compass.calibration]}` : compassError ?? "پس از دادن مجوز مکان، جهت دستگاه نمایش داده می‌شود."}</Text>
        </View>
      </View>
      <Text style={S.small}>این جهت از heading قطب‌نماست، نه جهت حرکت GPS؛ گوشی را دور از فلز و میدان مغناطیسی نگه دارید.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label={satelliteState === "listening" ? "Android GNSS" : satelliteState === "unsupported" ? "نیازمند بیلد Android" : satelliteState === "error" ? "داده در دسترس نیست" : satelliteState === "starting" ? "در حال اتصال" : "دریافت زنده را فعال کنید"} tone={satelliteState === "listening" ? "good" : "warning"} icon="radio-outline" />}>ماهواره‌ها و DOP</SectionTitle>
      <Text style={S.small}>
        {satelliteState === "unsupported"
          ? "جزئیات ماهواره در وب یا Expo Go ارائه نمی‌شود؛ این بخش به بیلد Android دارای ماژول GNSS نیاز دارد."
          : satelliteState === "error"
            ? "خواندن وضعیت ماهواره ناموفق بود؛ مجوز دقیق مکان، فعال‌بودن GPS و بیلد Android را بررسی کنید."
            : satelliteState === "listening" && !satelliteEvent
              ? "درخواست وضعیت GNSS ثبت شد؛ برای دریافت داده، GPS روشن و دید آسمان باز باشد."
            : satelliteEvent
              ? `${satelliteEvent.visibleCount} ماهوارهٔ قابل مشاهده · ${satelliteEvent.usedInFixCount} ماهواره استفاده‌شده در fix`
              : "برای دریافت وضعیت واقعی ماهواره‌ها، مجوز مکان را بدهید و «دریافت زنده» را روشن کنید."}
      </Text>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Metric label="HDOP" value={dop ? dop.hdop.toFixed(1) : "—"} />
          <Metric label="VDOP" value={dop ? dop.vdop.toFixed(1) : "—"} />
          <Metric label="PDOP" value={dop ? dop.pdop.toFixed(1) : "—"} />
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Metric label="TDOP" value={dop ? dop.tdop.toFixed(1) : "—"} />
          <Metric label="GDOP" value={dop ? dop.gdop.toFixed(1) : "—"} />
          <Metric label="استفاده‌شده در محاسبه" value={dop ? String(dop.usedSatelliteCount) : "—"} />
        </View>
      </View>
      <Text style={S.small}>DOP از هندسهٔ ماهواره‌های استفاده‌شده در fix محاسبه می‌شود و شاخص هندسه است، نه دقت برحسب متر. در نبود حداقل چهار ماهوارهٔ مناسب، مقدار نشان داده نمی‌شود.</Text>
      {satellites.length ? <View style={{ gap: 6 }}>
        <View style={{ flexDirection: "row", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: C.line, paddingBottom: 5 }}>
          <Text style={S.small}>استفاده / C/N₀</Text><Text style={[S.small, { fontWeight: "800" }]}>ماهواره</Text>
        </View>
        {[...satellites].sort((a, b) => b.cn0DbHz - a.cn0DbHz).map((satellite) => <View key={`${satellite.constellation}-${satellite.svid}`} style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 1, borderBottomColor: C.line, paddingVertical: 5 }}>
          <Text style={[S.mono, { fontSize: 12 }]}>{satellite.usedInFix ? "Fix" : "—"} · {satellite.cn0DbHz.toFixed(1)} dB-Hz</Text>
          <Text style={[S.body, { fontSize: 12 }]}>{satellite.constellation} {satellite.svid} · ارتفاع {satellite.elevationDegrees.toFixed(0)}°</Text>
        </View>)}
      </View> : null}
    </Card>

    {message ? <View style={{ borderRadius: 13, padding: 12, backgroundColor: C.greenPale }}><Text style={S.body}>{message}</Text></View> : null}

    <View style={{ flexDirection: "row", gap: 10 }}>
      <Metric label="نقاط ثبت‌شده" value={String(points.length)} />
      <Metric label="هندسه‌ها" value={String(shapes.length)} />
      <Metric label="NTRIP" value={ntripStatus === "receiving" ? "دریافت" : "قطع"} />
    </View>

    <Card>
      <SectionTitle trailing={<Ionicons name="sparkles-outline" size={18} color={C.green} />}>بازبینی کیفیت</SectionTitle>
      {currentFix ? notices.map((notice, index) => <View key={`${notice.title}-${index}`} style={{ flexDirection: "row", gap: 9, alignItems: "flex-start" }}>
        <Ionicons name={notice.level === "good" ? "checkmark-circle-outline" : notice.level === "poor" ? "alert-circle-outline" : "warning-outline"} size={18} color={notice.level === "good" ? C.green : notice.level === "poor" ? C.red : C.amber} />
        <View style={{ flex: 1, gap: 3 }}><Text style={[S.body, { fontWeight: "800" }]}>{notice.title}</Text><Text style={S.small}>{notice.detail}</Text></View>
      </View>) : <Text style={S.small}>پس از ثبت موقعیت، کنترل محلی دقت گزارش‌شده و تکراری بودن نقطه را نشان می‌دهد. کنترل‌ها توضیح‌پذیرند و مختصات را تغییر نمی‌دهند.</Text>}
      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}><Text style={S.small}>این بررسی الگوریتمی ساده است؛ مدل هوش مصنوعی، تصحیح RTK یا تضمین دقت نقشه‌برداری نیست.</Text></View>
    </Card>

    <Card>
      <SectionTitle>آخرین برداشت</SectionTitle>
      {points.some((point) => isUTMDomainValid(point.latitude, point.longitude)) ? <View style={{ gap: 9 }}>{[...points].filter((point) => isUTMDomainValid(point.latitude, point.longitude)).slice(-3).reverse().map((point) => {
        const coord = toUTM(point.latitude, point.longitude);
        return <View key={point.id} style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 4 }}>
          <View style={S.sectionRow}><Text style={S.mono}>{coord.zone}{coord.band}</Text><Text style={[S.body, { fontWeight: "800" }]}>{point.name}</Text></View>
          <Text style={S.mono}>{coord.easting.toFixed(4)} E · {coord.northing.toFixed(4)} N</Text>
        </View>;
      })}</View> : <Text style={S.small}>هنوز نقطه‌ای ندارید. موقعیت بگیرید یا در «نقاط و خروجی» مختصات دستی وارد کنید.</Text>}
    </Card>

    <Card style={{ backgroundColor: "#EEF2ED" }}>
      <View style={S.row}><Ionicons name="information-circle-outline" size={20} color={C.blue} /><Text style={[S.body, { flex: 1 }]}>فهرست ماهواره و DOP از GNSS خود گوشی و فقط در بیلد Android پشتیبانی‌شده می‌آید؛ باندهای هر سیگنال یا RTK Fix گیرندهٔ بیرونی را ثابت نمی‌کند. DOP شاخص هندسه است، نه دقت برحسب متر.</Text></View>
    </Card>
  </Page>;
}
