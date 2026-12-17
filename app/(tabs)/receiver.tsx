import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Page, S, SectionTitle, StorageNotice, TextField, ltrFieldStyle } from "@/components/survey-ui";
import { useSurvey } from "@/components/survey-provider";

const NTRIP_KEY = "rahyaab.ntrip.settings.v1";
type Config = { host: string; port: string; mountpoint: string; username: string; password: string };
const empty: Config = { host: "", port: "2101", mountpoint: "", username: "", password: "" };
const constellations = ["GPS", "GLONASS", "Galileo", "BeiDou", "QZSS", "NavIC"];

export default function ReceiverScreen() {
  const { storageError } = useSurvey();
  const [form, setForm] = useState<Config>(empty);
  const [loaded, setLoaded] = useState(Platform.OS === "web");
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const update = (key: keyof Config, value: string) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    let active = true;
    if (Platform.OS === "web") return () => { active = false; };
    SecureStore.getItemAsync(NTRIP_KEY).then((raw) => {
      if (!active || !raw) return;
      try { setForm({ ...empty, ...(JSON.parse(raw) as Partial<Config>) }); setSaved(true); } catch { setMessage("تنظیم ذخیره‌شده قابل خواندن نیست؛ دوباره آن را وارد کنید."); }
    }).catch(() => { if (active) setMessage("خواندن تنظیم امن ممکن نشد؛ پس از بررسی Android دوباره تلاش کنید."); }).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);

  const save = async () => {
    setMessage("");
    const port = Number(form.port);
    if (!form.host.trim() || !form.mountpoint.trim() || !Number.isInteger(port) || port < 1 || port > 65535) {
      setMessage("نشانی caster، mountpoint و درگاه معتبر را وارد کنید.");
      return;
    }
    setBusy(true);
    try {
      if (Platform.OS === "web") {
        setSaved(true);
        setMessage("تنظیمات فقط در همین پیش‌نمایش موقت است؛ برای ذخیرهٔ رمز به Android و SecureStore نیاز است.");
      } else {
        if (!(await SecureStore.isAvailableAsync())) throw new Error("SecureStore روی این دستگاه در دسترس نیست.");
        await SecureStore.setItemAsync(NTRIP_KEY, JSON.stringify(form));
        setSaved(true);
        setMessage("تنظیمات در مخزن امن Android ذخیره شد. اتصال RTCM هنوز فعال نشده است.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ذخیرهٔ تنظیمات ناموفق بود.");
    } finally { setBusy(false); }
  };

  return <Page eyebrow="GNSS و تصحیحات" title="گیرنده و NTRIP" subtitle="مشخصات واقعی فقط از گیرندهٔ سازگار خوانده می‌شوند؛ وضعیت ساختگی نشان داده نمی‌شود.">
    <StorageNotice message={storageError} />
    <Card style={{ backgroundColor: C.greenDeep, borderColor: C.greenDeep }}>
      <View style={S.sectionRow}><Badge label="اتصال برقرار نیست" tone="warning" icon="radio-outline" /><Ionicons name="hardware-chip-outline" size={23} color={C.lime} /></View>
      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 17, textAlign: "right", writingDirection: "rtl" }}>گیرندهٔ خارجی هنوز متصل نشده</Text>
      <Text style={{ color: "#C9D9D0", fontSize: 12, lineHeight: 19, textAlign: "right", writingDirection: "rtl" }}>موقعیت گوشی را می‌توان جداگانه برداشت کرد؛ این به معنی GNSS دوفرکانسه، RTK Float/Fixed یا تصحیح SHAMIM نیست.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="radio-outline" size={19} color={C.green} />}>تنظیم NTRIP / شمیم</SectionTitle>
      <Text style={S.small}>آدرس caster، درگاه، mountpoint و اعتبارنامه را از اپراتور/حساب مجاز سرویس بگیرید. اطلاعات سرویس حدس زده نمی‌شود.</Text>
      <TextField label="نشانی caster (بدون http://)" value={form.host} onChangeText={(value) => update("host", value)} placeholder="caster.example.ir" autoCapitalize="none" style={ltrFieldStyle} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><TextField label="درگاه" value={form.port} onChangeText={(value) => update("port", value)} placeholder="2101" keyboardType="numeric" style={ltrFieldStyle} /></View>
        <View style={{ flex: 2 }}><TextField label="Mountpoint" value={form.mountpoint} onChangeText={(value) => update("mountpoint", value)} placeholder="MOUNT" autoCapitalize="characters" style={ltrFieldStyle} /></View>
      </View>
      <TextField label="نام کاربری" value={form.username} onChangeText={(value) => update("username", value)} placeholder="شناسهٔ سرویس" autoCapitalize="none" style={ltrFieldStyle} />
      <TextField label="گذرواژه" value={form.password} onChangeText={(value) => update("password", value)} placeholder="••••••••" secureTextEntry style={ltrFieldStyle} />
      <AppButton label={busy ? "در حال ذخیره…" : "ذخیرهٔ تنظیمات"} icon={busy ? undefined : "lock-closed-outline"} onPress={() => { void save(); }} disabled={busy || !loaded} />
      {busy ? <ActivityIndicator color={C.green} /> : null}
      {saved ? <Badge label="پیکربندی ذخیره‌شده · اتصال خاموش" tone="good" /> : null}
      {message ? <Text style={S.small}>{message}</Text> : null}
      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}>
        <Text style={S.small}>در این build انتقال NTRIP/RTCM، ارسال GGA، اتصال Bluetooth/USB و تست caster پیاده نشده است. برای RTK باید مدل گیرنده و SDK/پروتکل آن مشخص و روی همان سخت‌افزار آزمون شود.</Text>
      </View>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="pulse-outline" size={18} color={C.green} />}>صورت‌های فلکی و سیگنال‌ها</SectionTitle>
      <Text style={S.small}>فهرست زیر نام منظومه‌های متداول است، نه گزارش سیگنال دریافتی این دستگاه:</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 7 }}>{constellations.map((item) => <Badge key={item} label={item} tone="neutral" />)}</View>
      <View style={{ backgroundColor: "#F5F6F1", borderRadius: 14, padding: 12, gap: 8 }}>
        <View style={S.sectionRow}><Text style={[S.mono, { color: C.amber }]}>—</Text><Text style={S.small}>تعداد ماهواره / C/N₀ / باند</Text></View>
        <View style={S.sectionRow}><Text style={[S.mono, { color: C.amber }]}>—</Text><Text style={S.small}>حالت RTK Fix / Float</Text></View>
        <Text style={[S.small, { color: C.ink }]}>برای نمایش این مقادیر باید adapter گیرنده دادهٔ واقعی و زمان‌دار ارائه کند؛ API عمومی موقعیت آن‌ها را تضمین نمی‌کند.</Text>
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
