import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Metric, Page, S, SectionTitle, StorageNotice } from "@/components/survey-ui";
import { useSurvey, type CurrentFix } from "@/components/survey-provider";
import { isUTMDomainValid, qualityNotices, toUTM } from "@/lib/surveying";

function fixFromLocation(position: Location.LocationObject): CurrentFix {
  return {
    latitude: position.coords.latitude,
    longitude: position.coords.longitude,
    altitude: position.coords.altitude,
    accuracy: position.coords.accuracy,
    capturedAt: new Date(position.timestamp).toISOString(),
  };
}

export default function CaptureScreen() {
  const { points, shapes, currentFix, setCurrentFix, addPoint, ready, storageError } = useSurvey();
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(false);
  const [message, setMessage] = useState("");
  const subscription = useRef<Location.LocationSubscription | null>(null);

  useEffect(() => () => subscription.current?.remove(), []);

  const captureOnce = useCallback(async () => {
    setBusy(true);
    setMessage("");
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== "granted") {
        setMessage("برای دریافت موقعیت، مجوز مکان‌یابی هنگام استفاده از اپ را از تنظیمات Android بدهید.");
        return null;
      }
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

  return <Page eyebrow="میز کار میدانی" title="برداشت" subtitle="مختصات روشن، وضعیت واقعی؛ بدون حدس‌زدن RTK.">
    <StorageNotice message={storageError} />
    <View style={S.cardDark}>
      <View style={S.sectionRow}>
        <Badge label="RTK وصل نیست" tone="warning" icon="radio-outline" />
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Text style={{ color: "#C9D9D0", fontSize: 11, fontWeight: "700", writingDirection: "rtl" }}>وضعیت موقعیت دستگاه</Text>
          <Text style={{ color: "#FFFFFF", fontSize: 19, fontWeight: "800", writingDirection: "rtl" }}>{currentFix ? "موقعیت دریافت شد" : "منتظر دریافت موقعیت"}</Text>
        </View>
      </View>
      <View style={{ borderRadius: 15, backgroundColor: "rgba(255,255,255,0.07)", padding: 13, gap: 10 }}>
        {utm ? <>
          <Text style={{ color: "#C9D9D0", fontSize: 11, textAlign: "right", writingDirection: "rtl" }}>UTM · زون {utm.zone}{utm.band} · متر</Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 10 }}>
            <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 10, textAlign: "right" }}>Easting</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: 18, fontWeight: "800", textAlign: "left", writingDirection: "ltr", fontVariant: ["tabular-nums"] }}>{utm.easting.toFixed(3)}</Text></View>
            <View style={{ flex: 1 }}><Text style={{ color: "#B9C9C0", fontSize: 10, textAlign: "right" }}>Northing</Text><Text numberOfLines={1} adjustsFontSizeToFit style={{ color: C.lime, fontSize: 18, fontWeight: "800", textAlign: "left", writingDirection: "ltr", fontVariant: ["tabular-nums"] }}>{utm.northing.toFixed(3)}</Text></View>
          </View>
        </> : <>
          <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700", textAlign: "right", writingDirection: "rtl" }}>مختصات پس از دریافت نمایش داده می‌شود</Text>
          <Text style={{ color: "#C9D9D0", fontSize: 12, lineHeight: 19, textAlign: "right", writingDirection: "rtl" }}>از مجوز موقعیت foreground استفاده می‌شود. این داده به‌تنهایی تصحیح RTK یا شمیم نیست.</Text>
        </>}
      </View>
      {currentFix ? <View style={{ flexDirection: "row", gap: 9 }}>
        <Metric label="دقت افقی گزارش‌شده" value={currentFix.accuracy == null ? "—" : currentFix.accuracy.toFixed(1)} unit="متر" style={{ backgroundColor: "rgba(255,255,255,0.09)" }} />
        <Metric label="ارتفاع بیضوی دستگاه" value={currentFix.altitude == null ? "—" : currentFix.altitude.toFixed(1)} unit="متر" style={{ backgroundColor: "rgba(255,255,255,0.09)" }} />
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

    {message ? <View style={{ borderRadius: 13, padding: 12, backgroundColor: C.greenPale }}><Text style={S.body}>{message}</Text></View> : null}

    <View style={{ flexDirection: "row", gap: 10 }}>
      <Metric label="نقاط ثبت‌شده" value={String(points.length)} />
      <Metric label="هندسه‌ها" value={String(shapes.length)} />
      <Metric label="وضعیت RTK" value="قطع" />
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
          <Text style={S.mono}>{coord.easting.toFixed(2)} E · {coord.northing.toFixed(2)} N</Text>
        </View>;
      })}</View> : <Text style={S.small}>هنوز نقطه‌ای ندارید. موقعیت بگیرید یا در «نقاط و خروجی» مختصات دستی وارد کنید.</Text>}
    </Card>

    <Card style={{ backgroundColor: "#EEF2ED" }}>
      <View style={S.row}><Ionicons name="information-circle-outline" size={20} color={C.blue} /><Text style={[S.body, { flex: 1 }]}>RTK شمیم، همهٔ باندها و تعداد ماهواره‌ها فقط با گیرنده و adapter تأییدشده قابل گزارش‌اند؛ API گوشی این مقادیر را در اختیار این نسخه نمی‌گذارد.</Text></View>
    </Card>
  </Page>;
}
