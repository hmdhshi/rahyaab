import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Page, S, SectionTitle, StorageNotice, TextField, ltrFieldStyle } from "@/components/survey-ui";
import { useSurvey, type NtripStatus } from "@/components/survey-provider";
import { connectNtrip, fetchNtripSourceTable, type NtripSession, type NtripSourceTableSession } from "@/lib/ntrip-client";
import { validateNtripConfig, type NtripConfig, type NtripMountpoint } from "@/lib/ntrip-protocol";

const NTRIP_KEY = "rahyaab.ntrip.settings.v1";
type Config = { host: string; port: string; mountpoint: string; username: string; password: string; sendGga: boolean; useTls: boolean; protocolVersion: "v1" | "v2" };
const empty: Config = { host: "", port: "2101", mountpoint: "", username: "", password: "", sendGga: false, useTls: false, protocolVersion: "v2" };
const constellations = ["GPS", "GLONASS", "Galileo", "BeiDou", "QZSS", "NavIC"];
type ConnectionState = NtripStatus;

export default function ReceiverScreen() {
  const { storageError, currentFix, setNtripStatus } = useSurvey();
  const [form, setForm] = useState<Config>(empty);
  const [loaded, setLoaded] = useState(Platform.OS === "web");
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [connectionMessage, setConnectionMessage] = useState("هنوز به caster وصل نشده‌اید.");
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [mountpoints, setMountpoints] = useState<NtripMountpoint[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const session = useRef<NtripSession | null>(null);
  const tableSession = useRef<NtripSourceTableSession | null>(null);
  const update = (key: keyof Config, value: string | boolean) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    let active = true;
    if (Platform.OS === "web") return () => { active = false; };
    SecureStore.getItemAsync(NTRIP_KEY).then((raw) => {
      if (!active || !raw) return;
      try { setForm({ ...empty, ...(JSON.parse(raw) as Partial<Config>) }); setSaved(true); } catch { setMessage("تنظیم ذخیره‌شده قابل خواندن نیست؛ دوباره آن را وارد کنید."); }
    }).catch(() => { if (active) setMessage("خواندن تنظیم امن ممکن نشد؛ پس از بررسی Android دوباره تلاش کنید."); }).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; session.current?.disconnect(); tableSession.current?.cancel(); setNtripStatus("closed"); };
  }, [setNtripStatus]);

  useEffect(() => {
    session.current?.updateFix(currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude, altitude: currentFix.altitude } : null);
  }, [currentFix]);

  const asConfig = (): NtripConfig => ({ host: form.host.trim(), port: Number(form.port), mountpoint: form.mountpoint.trim(), username: form.username.trim(), password: form.password, sendGga: form.sendGga, useTls: form.useTls, protocolVersion: form.protocolVersion ?? "v2" });

  const save = async () => {
    setMessage("");
    const config = asConfig();
    const problem = validateNtripConfig(config);
    if (problem) { setMessage(problem); return; }
    setBusy(true);
    try {
      if (Platform.OS === "web") {
        setSaved(true);
        setMessage("پیکربندی فقط در همین پیش‌نمایش موقت است؛ رمز را در وب ذخیره نکنید.");
      } else {
        if (!(await SecureStore.isAvailableAsync())) throw new Error("SecureStore روی این دستگاه در دسترس نیست.");
        await SecureStore.setItemAsync(NTRIP_KEY, JSON.stringify(form));
        setSaved(true);
        setMessage("تنظیمات caster با موفقیت در مخزن امن Android ذخیره شد.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ذخیرهٔ تنظیمات ناموفق بود.");
    } finally { setBusy(false); }
  };

  const startConnection = () => {
    const config = asConfig();
    const problem = validateNtripConfig(config);
    if (problem) { setMessage(problem); return; }
    if (config.sendGga && !currentFix) { setMessage("برای mountpointهای VRS که به GGA نیاز دارند، ابتدا از صفحهٔ برداشت موقعیت بگیرید."); return; }
    setMessage("");
    setReceivedBytes(0);
    setConnection("connecting");
    setNtripStatus("connecting");
    setConnectionMessage("در حال اتصال TCP و مذاکره با mountpoint…");
    session.current = connectNtrip(config, {
      onState: (state, detail) => { setConnection(state); setNtripStatus(state); setConnectionMessage(detail); },
      onBytes: setReceivedBytes,
    });
    session.current.updateFix(currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude, altitude: currentFix.altitude } : null);
  };

  const browseMountpoints = () => {
    const config = asConfig();
    const problem = validateNtripConfig(config, true);
    if (problem) { setMessage(problem); return; }
    setMessage("");
    setMountpoints([]);
    setTableLoading(true);
    tableSession.current = fetchNtripSourceTable(config, {
      onResult: (rows) => { setMountpoints(rows); setTableLoading(false); setMessage(`${rows.length} mountpoint از Sourcetable دریافت شد.`); },
      onError: (error) => { setTableLoading(false); setMessage(error); },
    });
  };

  const disconnect = () => {
    session.current?.disconnect();
    session.current = null;
    setConnection("closed");
    setNtripStatus("closed");
    setConnectionMessage("اتصال به درخواست شما بسته شد.");
  };
  const active = connection === "connecting" || connection === "receiving";
  const statusLabel = connection === "receiving" ? "جریان دریافت می‌شود" : connection === "connecting" ? "در حال اتصال" : connection === "error" ? "خطای اتصال" : connection === "closed" ? "اتصال بسته است" : "اتصال برقرار نیست";
  const statusTone = connection === "receiving" ? "good" : connection === "error" ? "warning" : "neutral";

  return <Page eyebrow="GNSS و تصحیحات" title="گیرنده و NTRIP" subtitle="اتصال به caster و دریافت جریان؛ تزریق RTCM به گیرنده نیازمند adapter جداگانه است.">
    <StorageNotice message={storageError} />
    <Card style={{ backgroundColor: C.greenDeep, borderColor: C.greenDeep }}>
      <View style={S.sectionRow}><Badge label={statusLabel} tone={statusTone} icon="radio-outline" /><Ionicons name="hardware-chip-outline" size={23} color={C.lime} /></View>
      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 15, lineHeight: 22, textAlign: "right", writingDirection: "rtl" }}>{connectionMessage}</Text>
      <View style={S.sectionRow}><Text style={{ color: C.lime, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{(receivedBytes / 1024).toFixed(1)} KB</Text><Text style={{ color: "#C9D9D0", fontSize: 12, writingDirection: "rtl" }}>دادهٔ دریافتی از caster</Text></View>
      <Text style={{ color: "#C9D9D0", fontSize: 12, lineHeight: 19, textAlign: "right", writingDirection: "rtl" }}>دریافت بایت به‌تنهایی تأیید نمی‌کند که پیام‌ها RTCM معتبرند یا گیرندهٔ شما RTK Fix گرفته است.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label="گیرندهٔ بیرونی هنوز متصل نیست" tone="warning" />}>منبع GNSS و اتصال جانبی</SectionTitle>
      <View style={{ borderRadius: 13, backgroundColor: C.greenDeep, padding: 12, gap: 5 }}>
        <View style={S.sectionRow}><Badge label="منبع فعلی: GPS گوشی" tone="good" icon="phone-portrait-outline" /><Ionicons name="navigate-circle-outline" size={21} color={C.lime} /></View>
        <Text style={{ color: "#FFFFFF", textAlign: "right", writingDirection: "rtl", fontWeight: "800" }}>مختصات داشبورد از GNSS داخلی Android می‌آید.</Text>
        <Text style={{ color: "#C9D9D0", textAlign: "right", writingDirection: "rtl", fontSize: 12, lineHeight: 18 }}>برای گیرندهٔ چندفرکانسهٔ بیرونی هنوز پروتکل/درایور و تزریق RTCM در این نسخه پیاده نشده؛ اتصال یا RTK Fix را جعل نمی‌کنیم.</Text>
      </View>
      <View style={{ gap: 8 }}>
        <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 10, gap: 6 }}>
          <View style={S.sectionRow}><Badge label="آماده نیست" tone="warning" /><Text style={[S.body, { fontWeight: "800" }]}>Bluetooth Classic / BLE</Text></View>
          <Text style={S.small}>اسکن، جفت‌سازی و خواندن پروتکل گیرنده در این build فعال نیست. برای فعال‌سازی، مدل دقیق گیرنده و نوع اتصال (Classic یا BLE) لازم است.</Text>
        </View>
        <View style={{ borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 10, gap: 6 }}>
          <View style={S.sectionRow}><Badge label="آماده نیست" tone="warning" /><Text style={[S.body, { fontWeight: "800" }]}>USB / Serial</Text></View>
          <Text style={S.small}>USB Host، مجوز دستگاه و درایور serial هنوز پیاده نشده‌اند. کابل OTG به‌تنهایی به معنی اتصال داده یا پشتیبانی از گیرنده نیست.</Text>
        </View>
      </View>
      <Text style={S.small}>وقتی گیرندهٔ جانبی پیاده‌سازی شود، همین‌جا انتخاب/اتصال و وضعیت واقعی منبع مختصات نمایش داده می‌شود؛ در حال حاضر NTRIP فقط stream را می‌گیرد و به گیرنده نمی‌فرستد.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="radio-outline" size={19} color={C.green} />}>پارامترهای NTRIP / شمیم</SectionTitle>
      <Text style={S.small}>IP یا نام میزبان، درگاه، mountpoint و اعتبارنامه را از اپراتور حساب مجاز بگیرید. پورت رایج 2101 است، اما تنظیم سرویس شما ملاک است.</Text>
      <View style={S.sectionRow}>
        <AppButton label={`NTRIP ${form.protocolVersion === "v1" ? "1.0" : "2.0"}`} variant="secondary" disabled={active} onPress={() => update("protocolVersion", form.protocolVersion === "v1" ? "v2" : "v1")} />
        <Text style={[S.small, { flex: 1 }]}>نسخهٔ پروتکل caster؛ پیش‌فرض 2.0، برای caster قدیمی 1.0 را امتحان کنید.</Text>
      </View>
      <TextField label="IP یا نام میزبان کستر" value={form.host} onChangeText={(value) => update("host", value)} placeholder="192.0.2.10 یا caster.example.ir" autoCapitalize="none" style={ltrFieldStyle} editable={!active} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><TextField label="درگاه TCP" value={form.port} onChangeText={(value) => update("port", value)} placeholder="2101" keyboardType="numeric" style={ltrFieldStyle} editable={!active} /></View>
        <View style={{ flex: 2 }}><TextField label="Mountpoint" value={form.mountpoint} onChangeText={(value) => update("mountpoint", value)} placeholder="MOUNT" autoCapitalize="characters" style={ltrFieldStyle} editable={!active} /></View>
      </View>
      <AppButton label={tableLoading ? "در حال دریافت Sourcetable…" : "دریافت فهرست Mountpointها"} icon="list-outline" variant="secondary" disabled={active || tableLoading} onPress={browseMountpoints} />
      {tableLoading ? <ActivityIndicator color={C.green} /> : null}
      {mountpoints.map((item) => <View key={item.mountpoint} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 13, padding: 10, gap: 7 }}>
        <View style={S.sectionRow}><Badge label={item.format} tone="neutral" /><Text style={[S.mono, { flex: 1 }]}>{item.mountpoint}</Text></View>
        <Text style={S.small}>{[item.network, item.country, item.latitude !== null && item.longitude !== null ? `${item.latitude.toFixed(3)}, ${item.longitude.toFixed(3)}` : "", item.requiresGga ? "نیازمند GGA" : "GGA اختیاری"].filter(Boolean).join(" · ")}</Text>
        <AppButton label={form.mountpoint === item.mountpoint ? "انتخاب شده" : "انتخاب این Mountpoint"} variant={form.mountpoint === item.mountpoint ? "primary" : "secondary"} disabled={active} onPress={() => update("mountpoint", item.mountpoint)} />
      </View>)}
      <TextField label="نام کاربری" value={form.username} onChangeText={(value) => update("username", value)} placeholder="شناسهٔ سرویس" autoCapitalize="none" style={ltrFieldStyle} editable={!active} />
      <TextField label="گذرواژه" value={form.password} onChangeText={(value) => update("password", value)} placeholder="••••••••" secureTextEntry autoCapitalize="none" style={ltrFieldStyle} editable={!active} />
      <View style={[S.sectionRow, { backgroundColor: "#1B241F", borderRadius: 13, padding: 11 }]}>
        <AppButton label={form.useTls ? "TLS امن روشن" : "TCP بدون TLS"} icon={form.useTls ? "lock-closed-outline" : "lock-open-outline"} variant={form.useTls ? "primary" : "secondary"} disabled={active} onPress={() => update("useTls", !form.useTls)} />
        <View style={{ flex: 1 }}><Text style={[S.body, { fontWeight: "800" }]}>رمزنگاری مسیر شبکه</Text><Text style={S.small}>طبق پشتیبانی caster انتخاب کنید؛ معمولاً TLS روی پورت ۴۴۳</Text></View>
      </View>
      <View style={[S.sectionRow, { backgroundColor: "#1B241F", borderRadius: 13, padding: 11 }]}>
        <AppButton label={form.sendGga ? "ارسال GGA روشن" : "ارسال GGA خاموش"} icon={form.sendGga ? "navigate" : "navigate-outline"} variant={form.sendGga ? "primary" : "secondary"} disabled={active} onPress={() => update("sendGga", !form.sendGga)} />
        <View style={{ flex: 1 }}><Text style={[S.body, { fontWeight: "800" }]}>ارسال موقعیت GGA</Text><Text style={S.small}>برای VRS/شبکه‌هایی که نیاز دارند؛ هر ۱۰ ثانیه</Text></View>
      </View>
      {form.sendGga && currentFix ? <Text style={S.small}>موقعیت فعلی برای GGA: {currentFix.latitude.toFixed(5)}, {currentFix.longitude.toFixed(5)}</Text> : null}
      <View style={{ flexDirection: "row", gap: 9 }}>
        <View style={{ flex: 1 }}><AppButton label="ذخیرهٔ امن" icon="lock-closed-outline" variant="secondary" onPress={() => { void save(); }} disabled={busy || !loaded || active} /></View>
        <View style={{ flex: 1 }}><AppButton label={active ? "قطع اتصال" : "اتصال به NTRIP"} icon={active ? "close-circle-outline" : "radio-outline"} onPress={active ? disconnect : startConnection} disabled={busy || (!loaded && Platform.OS !== "web")} /></View>
      </View>
      {busy ? <ActivityIndicator color={C.green} /> : null}
      {saved ? <Badge label="پیکربندی ذخیره‌شده در این دستگاه" tone="good" /> : null}
      {message ? <Text style={S.small}>{message}</Text> : null}
      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 6 }}>
        <Text style={S.small}>اتصال مستقیم TCP به caster و احراز هویت Basic پیاده شده است. این build در حال حاضر stream را فقط دریافت و حجمش را نشان می‌دهد؛ بایت‌های RTCM هنوز به گیرندهٔ Bluetooth/USB ارسال نمی‌شوند.</Text>
        {!form.useTls ? <Text style={[S.small, { color: C.red, fontWeight: "800" }]}>هشدار امنیتی: در حالت TCP معمولی، نام کاربری/گذرواژه با رمزنگاری TLS منتقل نمی‌شوند. اگر caster TLS را پشتیبانی می‌کند، TLS را روشن و درگاه امن آن را وارد کنید.</Text> : null}
        <Text style={S.small}>از Android با APK native استفاده کنید؛ ماژول TCP در Expo Go و پیش‌نمایش وب در دسترس نیست. برای RTK واقعی، مدل/SDK و روش اتصال گیرنده را مشخص کنید تا مسیر تزریق RTCM و وضعیت Fix پیاده شود.</Text>
      </View>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="pulse-outline" size={18} color={C.green} />}>صورت‌های فلکی و سیگنال‌ها</SectionTitle>
      <Text style={S.small}>فهرست زیر نام منظومه‌های متداول است، نه گزارش سیگنال دریافتی این دستگاه:</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 7 }}>{constellations.map((item) => <Badge key={item} label={item} tone="neutral" />)}</View>
      <View style={{ backgroundColor: "#1B241F", borderRadius: 14, padding: 12, gap: 8 }}>
        <View style={S.sectionRow}><Text style={[S.mono, { color: C.amber }]}>—</Text><Text style={S.small}>تعداد ماهواره / C/N₀ / باند</Text></View>
        <View style={S.sectionRow}><Text style={[S.mono, { color: C.amber }]}>—</Text><Text style={S.small}>حالت RTK Fix / Float</Text></View>
        <Text style={[S.small, { color: C.ink }]}>این مقادیر باید از API یا پروتکل گیرندهٔ GNSS خوانده شوند؛ دریافت stream به‌تنهایی آن‌ها را نشان نمی‌دهد.</Text>
      </View>
    </Card>

    <Card>
      <SectionTitle>کنترل کیفیت داده</SectionTitle>
      <View style={{ gap: 9 }}>
        {["بررسی مقدار دقت افقی و هشدار در صورت ضعیف‌بودن", "هشدار برای مختصات خارج از بازه یا نزدیک به نقطهٔ قبلی", "ثبت نکردن وضعیت RTK یا تعداد ماهوارهٔ حدسی", "عدم تغییر خودکار مختصات ثبت‌شده"].map((item) => <View key={item} style={S.row}><Ionicons name="checkmark-circle-outline" size={17} color={C.green} /><Text style={[S.small, { flex: 1 }]}>{item}</Text></View>)}
      </View>
      <Text style={[S.small, { borderTopWidth: 1, borderTopColor: C.line, paddingTop: 9 }]}>این قواعد قابل توضیح‌اند؛ مدل AI مستقل برای اصلاح دقت در اپ تعبیه نشده است.</Text>
    </Card>
  </Page>;
}
