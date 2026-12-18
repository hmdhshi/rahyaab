import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Text, View } from "react-native";
import * as SecureStore from "expo-secure-store";
import { Ionicons } from "@expo/vector-icons";
import { AppButton, Badge, C, Card, Page, S, SectionTitle, StorageNotice, TextField, ltrFieldStyle } from "@/components/survey-ui";
import { useSurvey, type NtripStatus } from "@/components/survey-provider";
import { connectNtrip, fetchNtripSourceTable, type NtripSession, type NtripSourceTableSession } from "@/lib/ntrip-client";
import { validateNtripConfig, type NtripConfig, type NtripMountpoint } from "@/lib/ntrip-protocol";
import { migrateNtripProfileStore, serializeNtripProfileStore, type NtripProfile } from "@/lib/ntrip-profiles";
import { addUsbPermissionListener, isGnssTelemetryAvailable, listUsbDevices, pairBluetooth, requestRadioPermissions, requestUsbPermission, scanBluetooth, type RadioDevice } from "@/modules/gnss-telemetry";

const NTRIP_KEY = "rahyaab.ntrip.settings.v1";
const NTRIP_PROFILES_KEY = "rahyaab.ntrip.profiles.v2";
type Config = NtripConfig;
const empty: Config = { host: "", port: 2101, mountpoint: "", username: "", password: "", sendGga: false, useTls: false, protocolVersion: "v2" };
const constellations = ["GPS", "GLONASS", "Galileo", "BeiDou", "QZSS", "NavIC"];
type ConnectionState = NtripStatus;

export default function ReceiverScreen() {
  const { storageError, currentFix, setNtripStatus } = useSurvey();
  const [form, setForm] = useState<Config>(empty);
  const [loaded, setLoaded] = useState(Platform.OS === "web");
  const [profiles, setProfiles] = useState<NtripProfile[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [profileName, setProfileName] = useState("");
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [connectionMessage, setConnectionMessage] = useState("هنوز به caster وصل نشده‌اید.");
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [mountpoints, setMountpoints] = useState<NtripMountpoint[]>([]);
  const [tableLoading, setTableLoading] = useState(false);
  const [radioBusy, setRadioBusy] = useState(false);
  const [radioMessage, setRadioMessage] = useState("");
  const [radioDevices, setRadioDevices] = useState<RadioDevice[]>([]);
  const [usbDevices, setUsbDevices] = useState<RadioDevice[]>([]);
  const session = useRef<NtripSession | null>(null);
  const tableSession = useRef<NtripSourceTableSession | null>(null);
  const update = (key: keyof Config, value: string | boolean | number) => setForm((current) => ({ ...current, [key]: value }));

  useEffect(() => {
    let active = true;
    if (Platform.OS === "web") return () => { active = false; };
    (async () => {
      try {
        const currentRaw = await SecureStore.getItemAsync(NTRIP_PROFILES_KEY);
        const legacyRaw = currentRaw ? null : await SecureStore.getItemAsync(NTRIP_KEY);
        const store = migrateNtripProfileStore(currentRaw ?? legacyRaw);
        if (!active) return;
        if (store) {
          setProfiles(store.profiles);
          setSelectedId(store.selectedId);
          const selected = store.profiles.find((item) => item.id === store.selectedId) ?? store.profiles[0]!;
          setForm(selected.config);
          setProfileName(selected.name);
          setSaved(true);
          if (!currentRaw && legacyRaw) {
            await SecureStore.setItemAsync(NTRIP_PROFILES_KEY, serializeNtripProfileStore(store));
            await SecureStore.deleteItemAsync(NTRIP_KEY);
          }
        } else if (legacyRaw) {
          setMessage("تنظیم ذخیره‌شده قابل خواندن نبود؛ پیکربندی را دوباره وارد و ذخیره کنید.");
        }
      } catch {
        if (active) setMessage("خواندن تنظیم امن ممکن نشد؛ پس از بررسی Android دوباره تلاش کنید.");
      } finally { if (active) setLoaded(true); }
    })();
    return () => { active = false; session.current?.disconnect(); tableSession.current?.cancel(); setNtripStatus("closed"); };
  }, [setNtripStatus]);

  useEffect(() => {
    session.current?.updateFix(currentFix ? { latitude: currentFix.latitude, longitude: currentFix.longitude, altitude: currentFix.altitude } : null);
  }, [currentFix]);

  useEffect(() => {
    const listener = addUsbPermissionListener((event) => {
      setUsbDevices((current) => current.map((device) => device.id === event.deviceId ? { ...device, hasPermission: event.granted } : device));
      setRadioMessage(event.granted ? "مجوز USB داده شد؛ هنوز پروتکل خواندن GNSS/RTCM تعریف نشده است." : "مجوز USB برای این دستگاه داده نشد.");
    });
    return () => listener?.remove();
  }, []);

  const asConfig = (): Config => ({ ...form, host: form.host.trim(), port: Number(form.port), mountpoint: form.mountpoint.trim(), username: form.username.trim() });

  const persistProfiles = async (next: NtripProfile[], nextSelectedId: string) => {
    if (Platform.OS === "web") return;
    if (!(await SecureStore.isAvailableAsync())) throw new Error("SecureStore روی این دستگاه در دسترس نیست.");
    await SecureStore.setItemAsync(NTRIP_PROFILES_KEY, serializeNtripProfileStore({ version: 2, selectedId: nextSelectedId, profiles: next }));
    await SecureStore.deleteItemAsync(NTRIP_KEY).catch(() => undefined);
  };

  const save = async () => {
    setMessage("");
    const config = asConfig();
    const problem = validateNtripConfig(config);
    if (problem) { setMessage(problem); return; }
    const name = profileName.trim();
    if (!name) { setMessage("برای این پیکربندی یک نام انتخاب کنید."); return; }
    setBusy(true);
    try {
      const id = selectedId || `ntrip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const exists = profiles.some((item) => item.id === id);
      if (!exists && profiles.length >= 20) throw new Error("حداکثر ۲۰ پروفایل NTRIP قابل نگهداری است.");
      const profile = { id, name: name.slice(0, 48), config };
      const next = exists ? profiles.map((item) => item.id === id ? profile : item) : [...profiles, profile];
      await persistProfiles(next, id);
      setProfiles(next);
      setSelectedId(id);
      setForm(config);
      setProfileName(profile.name);
      setSaved(true);
      setMessage(Platform.OS === "web" ? "پروفایل فقط در همین پیش‌نمایش موقت است؛ رمز را در وب وارد نکنید." : "پروفایل و گذرواژه با SecureStore این دستگاه ذخیره شد.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ذخیرهٔ پروفایل ناموفق بود.");
    } finally { setBusy(false); }
  };

  const selectProfile = async (profile: NtripProfile) => {
    if (active) return;
    setForm(profile.config);
    setProfileName(profile.name);
    setSelectedId(profile.id);
    setSaved(true);
    setMountpoints([]);
    if (Platform.OS !== "web") {
      try { await persistProfiles(profiles, profile.id); } catch { setMessage("انتخاب شد، اما ذخیرهٔ پروفایل فعال ناموفق بود."); }
    }
    setMessage(`پروفایل «${profile.name}» انتخاب شد.`);
  };

  const createProfile = () => {
    if (active) return;
    setForm(empty);
    setProfileName("");
    setSelectedId("");
    setSaved(false);
    setMountpoints([]);
    setMessage("پیکربندی تازه را وارد کنید و با نام دلخواه ذخیره کنید.");
  };

  const deleteProfile = (profile: NtripProfile) => {
    const remove = async () => {
      if (profiles.length <= 1) { setMessage("برای جلوگیری از حذف همهٔ تنظیمات، دست‌کم یک پروفایل باید باقی بماند."); return; }
      const next = profiles.filter((item) => item.id !== profile.id);
      const nextSelected = selectedId === profile.id ? next[0]!.id : selectedId;
      try {
        await persistProfiles(next, nextSelected);
        setProfiles(next);
        if (selectedId === profile.id) {
          const selected = next.find((item) => item.id === nextSelected)!;
          setSelectedId(selected.id); setForm(selected.config); setProfileName(selected.name); setSaved(true);
        }
        setMessage(`پروفایل «${profile.name}» حذف شد.`);
      } catch { setMessage("حذف امن پروفایل ناموفق بود."); }
    };
    if (Platform.OS === "web") {
      if (globalThis.confirm?.(`پروفایل «${profile.name}» حذف شود؟`)) void remove();
    } else Alert.alert("حذف پروفایل", `«${profile.name}» حذف شود؟`, [{ text: "انصراف", style: "cancel" }, { text: "حذف", style: "destructive", onPress: () => { void remove(); } }]);
  };

  const startConnection = () => {
    const config = asConfig();
    const problem = validateNtripConfig(config);
    if (problem) { setMessage(problem); return; }
    if (config.sendGga && !currentFix) { setMessage("برای mountpointهای VRS که به GGA نیاز دارند، ابتدا از صفحهٔ برداشت موقعیت بگیرید."); return; }
    setMessage(""); setReceivedBytes(0); setConnection("connecting"); setNtripStatus("connecting");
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
    setMessage(""); setMountpoints([]); setTableLoading(true);
    tableSession.current = fetchNtripSourceTable(config, {
      onResult: (rows) => { setMountpoints(rows); setTableLoading(false); setMessage(`${rows.length} mountpoint از Sourcetable دریافت شد.`); },
      onError: (error) => { setTableLoading(false); setMessage(error); },
    });
  };

  const disconnect = () => {
    session.current?.disconnect(); session.current = null; setConnection("closed"); setNtripStatus("closed"); setConnectionMessage("اتصال به درخواست شما بسته شد.");
  };

  const scanRadio = async () => {
    if (Platform.OS !== "android" || !isGnssTelemetryAvailable) {
      setRadioMessage("اسکن رادیویی به APK Android بومیِ دارای ماژول نیاز دارد؛ وب و Expo Go پشتیبانی نمی‌شوند.");
      return;
    }
    setRadioBusy(true); setRadioMessage("در حال درخواست مجوز و اسکن Bluetooth تا ۸ ثانیه…");
    try {
      await requestRadioPermissions();
      const devices = await scanBluetooth();
      setRadioDevices(devices);
      setRadioMessage(devices.length ? `${devices.length} دستگاه Bluetooth پیدا شد. جفت‌سازی Classic با تأیید پنجرهٔ سیستم انجام می‌شود.` : "دستگاهی پیدا نشد؛ Bluetooth را روشن و گیرنده را در حالت قابل‌کشف قرار دهید.");
    } catch (error) { setRadioMessage(error instanceof Error ? error.message : "اسکن Bluetooth ناموفق بود."); }
    finally { setRadioBusy(false); }
  };

  const loadUsb = async () => {
    if (Platform.OS !== "android" || !isGnssTelemetryAvailable) { setRadioMessage("USB Host فقط در APK Android بومی قابل بررسی است."); return; }
    setRadioBusy(true);
    try {
      const devices = await listUsbDevices(); setUsbDevices(devices);
      setRadioMessage(devices.length ? `${devices.length} دستگاه USB متصل شناسایی شد.` : "دستگاه USB پیدا نشد؛ گیرنده را با کابل داده و OTG وصل کنید.");
    } catch (error) { setRadioMessage(error instanceof Error ? error.message : "خواندن فهرست USB ناموفق بود."); }
    finally { setRadioBusy(false); }
  };

  const active = connection === "connecting" || connection === "receiving";
  const statusLabel = connection === "receiving" ? "جریان دریافت می‌شود" : connection === "connecting" ? "در حال اتصال" : connection === "error" ? "خطای اتصال" : connection === "closed" ? "اتصال بسته است" : "اتصال برقرار نیست";
  const statusTone = connection === "receiving" ? "good" : connection === "error" ? "warning" : "neutral";

  return <Page eyebrow="GNSS و تصحیحات" title="گیرنده و NTRIP" subtitle="مدیریت چند اتصال caster و شناسایی transport جانبی؛ پشتیبانی از پروتکل دادهٔ هر گیرنده نیازمند driver اختصاصی است.">
    <StorageNotice message={storageError} />
    <Card style={{ backgroundColor: C.greenDeep, borderColor: C.greenDeep }}>
      <View style={S.sectionRow}><Badge label={statusLabel} tone={statusTone} icon="radio-outline" /><Ionicons name="hardware-chip-outline" size={23} color={C.lime} /></View>
      <Text style={{ color: "#FFFFFF", fontWeight: "800", fontSize: 17, textAlign: "right", writingDirection: "rtl" }}>{connectionMessage}</Text>
      <View style={S.sectionRow}><Text style={{ color: C.lime, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{(receivedBytes / 1024).toFixed(1)} KB</Text><Text style={{ color: "#C9D9D0", fontSize: 12, writingDirection: "rtl" }}>دادهٔ دریافتی از caster</Text></View>
      <Text style={{ color: "#C9D9D0", fontSize: 12, lineHeight: 19, textAlign: "right", writingDirection: "rtl" }}>دریافت بایت به‌تنهایی تأیید نمی‌کند که پیام‌ها RTCM معتبرند یا گیرندهٔ شما RTK Fix گرفته است.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Badge label="منبع GNSS: گوشی" tone="good" icon="phone-portrait-outline" />}>منبع GNSS و اتصال جانبی</SectionTitle>
      <Text style={S.small}>Bluetooth Classic و BLE تا ۸ ثانیه اسکن می‌شوند؛ فهرست USB دستگاه‌های USB Host متصل را می‌خواند. USB جفت‌سازی ندارد و برای هر وسیله مجوز جداگانه می‌خواهد.</Text>
      <View style={{ flexDirection: "row", gap: 9 }}>
        <View style={{ flex: 1 }}><AppButton label={radioBusy ? "در حال اسکن…" : "اسکن Bluetooth"} icon="bluetooth-outline" variant="secondary" disabled={radioBusy} onPress={() => { void scanRadio(); }} /></View>
        <View style={{ flex: 1 }}><AppButton label="بررسی USB" icon="hardware-chip-outline" variant="secondary" disabled={radioBusy} onPress={() => { void loadUsb(); }} /></View>
      </View>
      {radioBusy ? <ActivityIndicator color={C.green} /> : null}
      {radioDevices.map((device) => <View key={device.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 13, padding: 10, gap: 8 }}>
        <View style={S.sectionRow}><Badge label={device.paired ? "جفت‌شده" : "پیدا شد"} tone={device.paired ? "good" : "neutral"} /><Text style={[S.body, { flex: 1, fontWeight: "800" }]}>{device.name}</Text></View>
        <Text style={[S.mono, { fontSize: 11 }]}>{device.id}</Text>
        {!device.paired && device.bluetoothMode === "classic" ? <AppButton label="درخواست جفت‌سازی سیستمی" icon="link-outline" variant="secondary" onPress={() => { void pairBluetooth(device.id).then((started) => setRadioMessage(started ? "درخواست جفت‌سازی به Android داده شد؛ تأیید را در پنجرهٔ سیستم انجام دهید." : "این دستگاه قبلاً جفت شده است.")).catch((error) => setRadioMessage(error instanceof Error ? error.message : "جفت‌سازی ناموفق بود.")); }} /> : device.bluetoothMode === "ble" ? <Text style={S.small}>BLE پیدا شد؛ اتصال GATT و handshake جفت‌سازی نیازمند driver دستگاه است.</Text> : null}
      </View>)}
      {usbDevices.map((device) => <View key={device.id} style={{ borderWidth: 1, borderColor: C.line, borderRadius: 13, padding: 10, gap: 8 }}>
        <View style={S.sectionRow}><Badge label={device.hasPermission ? "مجوز داده شده" : "مجوز لازم است"} tone={device.hasPermission ? "good" : "warning"} /><Text style={[S.body, { flex: 1, fontWeight: "800" }]}>{device.name}</Text></View>
        <Text style={S.small}>USB VID:PID {device.vendorId}:{device.productId}</Text>
        {!device.hasPermission ? <AppButton label="درخواست مجوز USB" icon="lock-open-outline" variant="secondary" onPress={() => { void requestUsbPermission(device.id).then((granted) => { if (granted) setUsbDevices((items) => items.map((item) => item.id === device.id ? { ...item, hasPermission: true } : item)); setRadioMessage(granted ? "مجوز USB از قبل فعال است." : "پنجرهٔ اجازهٔ USB را تأیید کنید؛ سپس فهرست را دوباره بررسی کنید."); }).catch((error) => setRadioMessage(error instanceof Error ? error.message : "درخواست مجوز USB ناموفق بود.")); }} /> : null}
      </View>)}
      {radioMessage ? <Text style={S.small}>{radioMessage}</Text> : null}
      <Text style={S.small}>جفت‌سازی Bluetooth Classic به صفحهٔ تأیید Android واگذار می‌شود؛ BLE scan نتیجه می‌دهد اما اتصال GATT، USB-Serial، خواندن UBX/NMEA یا تزریق RTCM هنوز driver گیرنده نیست. مختصات و RTK Fix همچنان از گیرندهٔ بیرونی ادعا نمی‌شوند.</Text>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="radio-outline" size={19} color={C.green} />}>پارامترهای NTRIP / شمیم</SectionTitle>
      <Text style={S.small}>پروفایل‌ها روی Android به‌صورت رمزگذاری‌شده در SecureStore دستگاه نگهداری می‌شوند. گذرواژه فقط در SecureStore ذخیره می‌شود؛ پیش‌نمایش وب ذخیرهٔ امن ندارد.</Text>
      <TextField label="نام پروفایل" value={profileName} onChangeText={setProfileName} placeholder="مثلاً شمیم / کستر محلی" maxLength={48} editable={!active} />
      <View style={S.sectionRow}>
        <AppButton label="پروفایل تازه" icon="add-circle-outline" variant="secondary" disabled={active} onPress={createProfile} />
        <Text style={[S.small, { flex: 1 }]}>{profiles.length} از ۲۰ پروفایل ذخیره‌شده</Text>
      </View>
      {profiles.map((profile) => <View key={profile.id} style={{ borderWidth: 1, borderColor: profile.id === selectedId ? C.green : C.line, borderRadius: 13, padding: 10, gap: 8, backgroundColor: profile.id === selectedId ? C.greenPale : C.paper }}>
        <View style={S.sectionRow}><AppButton label="حذف" icon="trash-outline" variant="secondary" disabled={active || profiles.length <= 1} onPress={() => deleteProfile(profile)} /><View style={{ flex: 1, alignItems: "flex-end" }}><Text style={[S.body, { fontWeight: "800" }]}>{profile.name}</Text><Text style={S.small}>{profile.config.host || "بدون میزبان"} · {profile.config.mountpoint || "بدون mountpoint"}</Text></View></View>
        {profile.id !== selectedId ? <AppButton label="انتخاب پروفایل" icon="checkmark-circle-outline" variant="secondary" disabled={active} onPress={() => { void selectProfile(profile); }} /> : <Badge label="پروفایل فعال" tone="good" />}
      </View>)}
      <View style={S.sectionRow}>
        <AppButton label={`NTRIP ${form.protocolVersion === "v1" ? "1.0" : "2.0"}`} variant="secondary" disabled={active} onPress={() => update("protocolVersion", form.protocolVersion === "v1" ? "v2" : "v1")} />
        <Text style={[S.small, { flex: 1 }]}>نسخهٔ پروتکل caster؛ پیش‌فرض 2.0</Text>
      </View>
      <TextField label="IP یا نام میزبان کستر" value={form.host} onChangeText={(value) => update("host", value)} placeholder="192.0.2.10 یا caster.example.ir" autoCapitalize="none" style={ltrFieldStyle} editable={!active} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><TextField label="درگاه TCP" value={String(form.port)} onChangeText={(value) => update("port", value)} placeholder="2101" keyboardType="numeric" style={ltrFieldStyle} editable={!active} /></View>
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
      <View style={[S.sectionRow, { backgroundColor: "#F5F6F1", borderRadius: 13, padding: 11 }]}>
        <AppButton label={form.useTls ? "TLS امن روشن" : "TCP بدون TLS"} icon={form.useTls ? "lock-closed-outline" : "lock-open-outline"} variant={form.useTls ? "primary" : "secondary"} disabled={active} onPress={() => update("useTls", !form.useTls)} />
        <View style={{ flex: 1 }}><Text style={[S.body, { fontWeight: "800" }]}>رمزنگاری مسیر شبکه</Text><Text style={S.small}>طبق پشتیبانی caster انتخاب کنید؛ معمولاً TLS روی پورت ۴۴۳</Text></View>
      </View>
      <View style={[S.sectionRow, { backgroundColor: "#F5F6F1", borderRadius: 13, padding: 11 }]}>
        <AppButton label={form.sendGga ? "ارسال GGA روشن" : "ارسال GGA خاموش"} icon={form.sendGga ? "navigate" : "navigate-outline"} variant={form.sendGga ? "primary" : "secondary"} disabled={active} onPress={() => update("sendGga", !form.sendGga)} />
        <View style={{ flex: 1 }}><Text style={[S.body, { fontWeight: "800" }]}>ارسال موقعیت GGA</Text><Text style={S.small}>برای VRS/شبکه‌هایی که نیاز دارند؛ هر ۱۰ ثانیه</Text></View>
      </View>
      {form.sendGga && currentFix ? <Text style={S.small}>موقعیت فعلی برای GGA: {currentFix.latitude.toFixed(5)}, {currentFix.longitude.toFixed(5)}</Text> : null}
      <View style={{ flexDirection: "row", gap: 9 }}>
        <View style={{ flex: 1 }}><AppButton label="ذخیرهٔ امن" icon="lock-closed-outline" variant="secondary" onPress={() => { void save(); }} disabled={busy || !loaded || active} /></View>
        <View style={{ flex: 1 }}><AppButton label={active ? "قطع اتصال" : "اتصال به NTRIP"} icon={active ? "close-circle-outline" : "radio-outline"} onPress={active ? disconnect : startConnection} disabled={busy || (!loaded && Platform.OS !== "web")} /></View>
      </View>
      {busy ? <ActivityIndicator color={C.green} /> : null}
      {saved ? <Badge label="پروفایل ذخیره‌شده در این دستگاه" tone="good" /> : null}
      {message ? <Text style={S.small}>{message}</Text> : null}
      <View style={{ borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10, gap: 6 }}>
        <Text style={S.small}>اتصال مستقیم TCP به caster و احراز هویت Basic پیاده شده است. جریان RTCM فقط دریافت می‌شود و به گیرندهٔ جانبی تزریق نمی‌شود.</Text>
        {!form.useTls ? <Text style={[S.small, { color: C.red, fontWeight: "800" }]}>هشدار امنیتی: در TCP معمولی، نام کاربری/گذرواژه با TLS رمزنگاری نمی‌شوند. اگر caster پشتیبانی می‌کند TLS را روشن کنید.</Text> : null}
        <Text style={S.small}>نسخهٔ تازهٔ Android باید برای اعمال مجوزها و APIهای بومی نصب شود. دریافت stream به معنی اعتبار RTCM، RTK Fix یا اتصال داده به receiver نیست.</Text>
      </View>
    </Card>

    <Card>
      <SectionTitle trailing={<Ionicons name="pulse-outline" size={18} color={C.green} />}>صورت‌های فلکی و سیگنال‌ها</SectionTitle>
      <Text style={S.small}>فهرست زیر نام منظومه‌های متداول است، نه گزارش سیگنال دریافتی این دستگاه:</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 7 }}>{constellations.map((item) => <Badge key={item} label={item} tone="neutral" />)}</View>
      <View style={{ backgroundColor: "#F5F6F1", borderRadius: 14, padding: 12, gap: 8 }}>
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
