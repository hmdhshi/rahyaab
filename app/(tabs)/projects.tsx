import { useState } from "react";
import * as DocumentPicker from "expo-document-picker";
import { Alert, Modal, Platform, Pressable, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as FileSystem from "expo-file-system/legacy";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { AppButton, Badge, C, Card, Page, S, SectionTitle, StorageNotice, TextField, ltrFieldStyle } from "@/components/survey-ui";
import { useSurvey } from "@/components/survey-provider";
import { buildDxf, buildReportHtml, buildTextExport, isUTMDomainValid, toUTM } from "@/lib/surveying";

const digitsToLatin = (value: string) => value.replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit))).replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).replace(/٫/g, ".");

async function saveAndShare(filename: string, content: string, mimeType: string) {
  if (Platform.OS === "web") {
    const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    return;
  }
  if (!FileSystem.documentDirectory) throw new Error("فضای ذخیرهٔ موقت در دسترس نیست.");
  const uri = `${FileSystem.documentDirectory}${filename}`;
  await FileSystem.writeAsStringAsync(uri, content, { encoding: FileSystem.EncodingType.UTF8 });
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType, dialogTitle: "اشتراک خروجی برداشت" });
}

export default function ProjectsScreen() {
  const { points, shapes, removePoint, addPoint, ready, storageError, projects, activeProject, createProject, renameProject, selectProject, deleteProject, exportProjectBackup, importProjectBackup } = useSurvey();
  const [showManual, setShowManual] = useState(false);
  const [name, setName] = useState("");
  const [latitude, setLatitude] = useState("");
  const [longitude, setLongitude] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [projectName, setProjectName] = useState("");

  const saveBackup = async () => { try { await saveAndShare(`${activeProject.name.replace(/[^\p{L}\p{N}-]/gu, "-")}.rahyaab.json`, exportProjectBackup(), "application/json"); setNotice("پشتیبان پروژه آمادهٔ ذخیره یا ارسال است."); } catch { setNotice("ساخت پشتیبان پروژه ناموفق بود."); } };

  const importBackup = async () => { try { const result = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain"], copyToCacheDirectory: true }); if (result.canceled || !result.assets[0]) return; const text = await FileSystem.readAsStringAsync(result.assets[0].uri, { encoding: FileSystem.EncodingType.UTF8 }); const name = importProjectBackup(text); setNotice(`پروژهٔ «${name}» وارد و فعال شد.`); } catch (error) { setNotice(error instanceof Error ? error.message : "واردکردن پشتیبان ناموفق بود."); } };

  const runExport = async (kind: "txt" | "dxf") => {
    setBusy(true);
    setNotice("");
    try {
      const text = kind === "txt" ? buildTextExport(points, shapes) : buildDxf(points, shapes);
      await saveAndShare(`rahyaab-survey.${kind}`, text, kind === "txt" ? "text/plain" : "application/dxf");
      setNotice(`فایل ${kind.toUpperCase()} آمادهٔ اشتراک است.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ساخت خروجی ناموفق بود.");
    } finally { setBusy(false); }
  };

  const runPdf = async () => {
    setBusy(true);
    setNotice("");
    try {
      if (Platform.OS === "web") {
        setNotice("ساخت PDF مستقیم در نسخهٔ وب فعال نیست؛ روی Android از دکمهٔ PDF استفاده کنید.");
        return;
      }
      const result = await Print.printToFileAsync({ html: buildReportHtml("رَه‌یاب — گزارش برداشت", points, shapes) });
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { mimeType: "application/pdf", dialogTitle: "اشتراک گزارش PDF" });
      setNotice("گزارش PDF آمادهٔ اشتراک است.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ساخت PDF ناموفق بود.");
    } finally { setBusy(false); }
  };

  const confirmDelete = (id: string, pointName: string) => {
    const remove = () => { removePoint(id); setNotice(`${pointName} و هندسه‌های وابسته حذف شدند.`); };
    if (Platform.OS === "web") {
      if (window.confirm(`نقطهٔ ${pointName} حذف شود؟ هندسه‌های وابسته هم حذف می‌شوند.`)) remove();
      return;
    }
    Alert.alert("حذف نقطه", `نقطهٔ ${pointName} و هندسه‌های وابسته حذف شوند؟`, [{ text: "انصراف", style: "cancel" }, { text: "حذف", style: "destructive", onPress: remove }]);
  };

  const saveManual = () => {
    const lat = Number(digitsToLatin(latitude).trim());
    const lon = Number(digitsToLatin(longitude).trim());
    if (!latitude.trim() || !longitude.trim() || !isUTMDomainValid(lat, lon)) {
      setNotice("برای تبدیل UTM، عرض باید بین ۸۰− و ۸۴+ و طول بین ۱۸۰− و ۱۸۰+ درجه باشد.");
      return;
    }
    try {
      const pointName = name.trim() || `M-${String(points.length + 1).padStart(3, "0")}`;
      addPoint({ latitude: lat, longitude: lon, altitude: null, accuracy: null, capturedAt: new Date().toISOString() }, pointName, "manual");
      setShowManual(false);
      setName(""); setLatitude(""); setLongitude("");
      setNotice(`${pointName} به‌صورت دستی اضافه شد؛ دقت/ارتفاع دستگاه برای آن وجود ندارد.`);
    } catch { setNotice("مختصات قابل تبدیل به UTM نیست؛ بازهٔ عرض جغرافیایی را بررسی کنید."); }
  };

  return <Page eyebrow="پروژهٔ محلی" title="نقاط و خروجی" subtitle="پروژه‌ها جداگانه نگهداری می‌شوند؛ نسخهٔ پشتیبان را خودتان ذخیره یا ارسال کنید.">
    <StorageNotice message={storageError} />
    <Card style={{ backgroundColor: C.greenDeep, borderColor: C.greenDeep }}>
      <SectionTitle trailing={<Ionicons name="folder-open-outline" size={19} color={C.lime} />}>پروژهٔ فعال: {activeProject.name}</SectionTitle>
      <View style={S.sectionRow}><Text style={[S.mono, { color: C.lime }]}>{shapes.length} هندسه</Text><Text style={{ color: "#FFFFFF", fontSize: 20, fontWeight: "900", writingDirection: "rtl" }}>{points.length} نقطه</Text></View>
      <Text style={{ color: "#C6D6CE", fontSize: 12, lineHeight: 18, textAlign: "right", writingDirection: "rtl" }}>TXT برای فهرست مختصات · DXF برای واردکردن به CAD · PDF برای گزارش قابل چاپ</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}><AppButton label="پروژهٔ جدید" icon="add-outline" onPress={() => { setProjectName(""); setShowProjectModal(true); }} style={{ flexGrow: 1, flexBasis: "46%" }} /><AppButton label="تغییر نام" icon="create-outline" variant="secondary" onPress={() => { setProjectName(activeProject.name); setShowProjectModal(true); }} style={{ flexGrow: 1, flexBasis: "46%" }} /><AppButton label="پشتیبان / اشتراک" icon="cloud-upload-outline" variant="secondary" onPress={() => { void saveBackup(); }} style={{ flexGrow: 1, flexBasis: "46%" }} /><AppButton label="واردکردن پروژه" icon="cloud-download-outline" variant="secondary" onPress={() => { void importBackup(); }} style={{ flexGrow: 1, flexBasis: "46%" }} /></View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{projects.map((project) => <AppButton key={project.id} label={`${project.id === activeProject.id ? "✓ " : ""}${project.name}`} variant={project.id === activeProject.id ? "primary" : "secondary"} onPress={() => selectProject(project.id)} />)}</View>
    </Card>

    <Card>
      <SectionTitle>ساخت خروجی</SectionTitle>
      <View style={{ flexDirection: "row", gap: 7 }}>
        <View style={{ flex: 1 }}><AppButton label="TXT" icon="document-text-outline" variant="secondary" disabled={busy || !ready} onPress={() => { void runExport("txt"); }} /></View>
        <View style={{ flex: 1 }}><AppButton label="DXF" icon="shapes-outline" variant="secondary" disabled={busy || !ready} onPress={() => { void runExport("dxf"); }} /></View>
        <View style={{ flex: 1 }}><AppButton label="PDF" icon="print-outline" variant="primary" disabled={busy || !ready} onPress={() => { void runPdf(); }} /></View>
      </View>
      <Text style={S.small}>DXF با مختصات UTM برحسب متر ساخته می‌شود. PDF مقیاس نقشه را تضمین نمی‌کند و دقت گزارش‌شدهٔ گیرنده را هم‌ارز RTK نمی‌داند.</Text>
      {notice ? <Text style={[S.small, { color: C.green, fontWeight: "700" }]}>{notice}</Text> : null}
    </Card>

    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <AppButton label="افزودن مختصات دستی" icon="add-circle-outline" variant="secondary" onPress={() => setShowManual(true)} />
      <Text style={S.sectionTitle}>نقاط برداشت</Text>
    </View>
    <Card>
      {points.length ? <View style={{ gap: 10 }}>{[...points].reverse().map((point) => {
        const utm = isUTMDomainValid(point.latitude, point.longitude) ? toUTM(point.latitude, point.longitude) : null;
        return <View key={point.id} style={{ paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: C.line, gap: 8 }}>
          <View style={S.sectionRow}>
            <Pressable onPress={() => confirmDelete(point.id, point.name)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`حذف ${point.name}`}><Ionicons name="trash-outline" size={18} color={C.red} /></Pressable>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}><Badge label={point.source === "phone" ? "گوشی" : "دستی"} tone={point.source === "phone" ? "good" : "neutral"} /><Text style={[S.body, { fontWeight: "900" }]}>{point.name}</Text></View>
          </View>
          <Text style={utm ? S.mono : S.small}>{utm ? `${utm.easting.toFixed(4)} E · ${utm.northing.toFixed(4)} N` : "مختصات در بازهٔ UTM نیست"}</Text>
          <View style={S.sectionRow}><Text style={S.small}>{point.accuracy == null ? "دقت/ارتفاع ثبت نشده" : `دقت ${point.accuracy.toFixed(1)} m`}</Text><Text style={[S.small, { writingDirection: "ltr" }]}>{utm ? `${utm.zone}${utm.band} · ` : ""}{point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}</Text></View>
        </View>;
      })}</View> : <View style={{ alignItems: "center", gap: 7, paddingVertical: 12 }}><Ionicons name="location-outline" size={30} color={C.green} /><Text style={S.body}>فهرست هنوز خالی است</Text><Text style={S.small}>از صفحهٔ برداشت موقعیت بگیرید یا یک مختصات WGS84 وارد کنید.</Text></View>}
    </Card>

    <Modal visible={showProjectModal} animationType="slide" transparent onRequestClose={() => setShowProjectModal(false)}><View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(14,34,28,0.35)" }}><View style={{ backgroundColor: C.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, paddingBottom: 34, gap: 14 }}><Text style={S.sectionTitle}>مدیریت پروژه</Text><TextField label="نام پروژه" value={projectName} onChangeText={setProjectName} placeholder="نام برداشت" /><AppButton label="ایجاد پروژهٔ جداگانه" onPress={() => { createProject(projectName); setShowProjectModal(false); setNotice("پروژهٔ جدید ایجاد و فعال شد."); }} /><AppButton label="ذخیرهٔ نام برای پروژهٔ فعال" variant="secondary" onPress={() => { renameProject(activeProject.id, projectName); setShowProjectModal(false); setNotice("نام پروژه ویرایش شد."); }} /><AppButton label="حذف پروژهٔ فعال" variant="secondary" onPress={() => { if (deleteProject(activeProject.id)) setNotice("پروژه حذف شد."); else setNotice("آخرین پروژه را نمی‌توان حذف کرد."); setShowProjectModal(false); }} /></View></View></Modal>
    <Modal visible={showManual} animationType="slide" transparent onRequestClose={() => setShowManual(false)}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(14,34,28,0.35)" }}>
        <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 22, paddingBottom: 34, gap: 14 }}>
          <View style={S.sectionRow}><Pressable onPress={() => setShowManual(false)}><Ionicons name="close" size={23} color={C.ink} /></Pressable><Text style={S.sectionTitle}>ثبت مختصات WGS84</Text></View>
          <Text style={S.small}>مقدارها برحسب درجهٔ ده‌دهی هستند؛ پس از ذخیره، UTM محاسبه می‌شود.</Text>
          <TextField label="نام نقطه (اختیاری)" value={name} onChangeText={setName} placeholder="مثلاً P-014" style={ltrFieldStyle} />
          <TextField label="عرض جغرافیایی (Latitude)" value={latitude} onChangeText={setLatitude} placeholder="35.6892" keyboardType="decimal-pad" style={ltrFieldStyle} />
          <TextField label="طول جغرافیایی (Longitude)" value={longitude} onChangeText={setLongitude} placeholder="51.3890" keyboardType="decimal-pad" style={ltrFieldStyle} />
          <AppButton label="ذخیرهٔ نقطه" icon="save-outline" onPress={saveManual} />
        </View>
      </View>
    </Modal>
  </Page>;
}
