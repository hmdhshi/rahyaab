import type { ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

export const C = {
  bg: "#F4F5EF", paper: "#FFFFFF", ink: "#18332D", muted: "#77857E", line: "#DDE6DF",
  green: "#26735C", greenDeep: "#15382F", greenPale: "#E6F1EA", lime: "#D9EF83",
  amber: "#B47A17", amberPale: "#FBF2DA", red: "#B94E46", redPale: "#FBE9E7", blue: "#417A87",
};

export const S = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 16 },
  top: { marginBottom: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  brandMark: { width: 42, height: 42, borderRadius: 14, backgroundColor: C.greenDeep, alignItems: "center", justifyContent: "center" },
  eyebrow: { color: C.green, fontSize: 11, fontWeight: "800", letterSpacing: 1, textAlign: "right", writingDirection: "rtl" },
  title: { color: C.ink, fontSize: 25, lineHeight: 33, fontWeight: "800", textAlign: "right", writingDirection: "rtl" },
  subtitle: { color: C.muted, fontSize: 13, lineHeight: 20, textAlign: "right", writingDirection: "rtl" },
  card: { backgroundColor: C.paper, borderColor: C.line, borderWidth: 1, borderRadius: 22, padding: 17, gap: 12 },
  cardDark: { backgroundColor: C.greenDeep, borderColor: C.greenDeep, borderWidth: 1, borderRadius: 22, padding: 18, gap: 13 },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10 },
  sectionTitle: { color: C.ink, fontSize: 16, fontWeight: "800", textAlign: "right", writingDirection: "rtl" },
  body: { color: C.ink, fontSize: 14, lineHeight: 21, textAlign: "right", writingDirection: "rtl" },
  small: { color: C.muted, fontSize: 12, lineHeight: 18, textAlign: "right", writingDirection: "rtl" },
  mono: { color: C.ink, fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"], textAlign: "left", writingDirection: "ltr" },
  button: { minHeight: 48, borderRadius: 15, paddingHorizontal: 16, backgroundColor: C.green, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 8 },
  buttonText: { color: "#FFFFFF", fontWeight: "800", fontSize: 14, textAlign: "center", writingDirection: "rtl" },
  buttonSecondary: { minHeight: 45, borderRadius: 14, borderWidth: 1, borderColor: C.line, paddingHorizontal: 14, backgroundColor: C.paper, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  buttonSecondaryText: { color: C.ink, fontWeight: "700", fontSize: 13, textAlign: "center", writingDirection: "rtl" },
  pill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 100, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5 },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 13, paddingHorizontal: 13, paddingVertical: 10, color: C.ink, fontSize: 15, backgroundColor: C.paper },
  divider: { height: 1, backgroundColor: C.line, width: "100%" },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
});

export function Page({ title, eyebrow, subtitle, children }: { title: string; eyebrow: string; subtitle?: string; children: ReactNode }) {
  return (
    <SafeAreaView style={S.page} edges={["top", "left", "right"]}>
      <ScrollView contentContainerStyle={S.scroll} keyboardShouldPersistTaps="handled">
        <View style={S.top}>
          <View style={S.brandMark}><Ionicons name="navigate" size={22} color={C.lime} /></View>
          <View style={{ flex: 1, alignItems: "flex-end", gap: 2 }}>
            <Text style={S.eyebrow}>{eyebrow}</Text>
            <Text style={S.title}>{title}</Text>
          </View>
        </View>
        {subtitle ? <Text style={S.subtitle}>{subtitle}</Text> : null}
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[S.card, style]}>{children}</View>;
}
export function StorageNotice({ message }: { message: string | null }) {
  if (!message) return null;
  return <View style={{ borderRadius: 14, padding: 12, backgroundColor: C.redPale, flexDirection: "row", alignItems: "flex-start", gap: 8 }}><Ionicons name="warning-outline" size={18} color={C.red} /><Text style={[S.small, { color: C.red, flex: 1 }]}>{message}</Text></View>;
}
export function SectionTitle({ children, trailing }: { children: ReactNode; trailing?: ReactNode }) {
  return <View style={S.sectionRow}><Text style={S.sectionTitle}>{children}</Text>{trailing}</View>;
}
export function Badge({ label, tone = "neutral", icon }: { label: string; tone?: "good" | "warning" | "bad" | "neutral"; icon?: keyof typeof Ionicons.glyphMap }) {
  const palette = tone === "good" ? [C.greenPale, C.green] : tone === "warning" ? [C.amberPale, C.amber] : tone === "bad" ? [C.redPale, C.red] : ["#EDF0EB", C.muted];
  return <View style={[S.pill, { backgroundColor: palette[0] }]}>{icon ? <Ionicons name={icon} size={13} color={palette[1]} /> : null}<Text style={{ color: palette[1], fontSize: 11, fontWeight: "800", writingDirection: "rtl" }}>{label}</Text></View>;
}
export function AppButton({ label, onPress, icon, variant = "primary", disabled, style }: { label: string; onPress: () => void; icon?: keyof typeof Ionicons.glyphMap; variant?: "primary" | "secondary"; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  const primary = variant === "primary";
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={({ pressed }) => [primary ? S.button : S.buttonSecondary, style, disabled && { opacity: 0.45 }, pressed && !disabled && { opacity: 0.82, transform: [{ scale: 0.99 }] }]}>
    {icon ? <Ionicons name={icon} size={18} color={primary ? "#FFFFFF" : C.green} /> : null}
    <Text style={primary ? S.buttonText : S.buttonSecondaryText}>{label}</Text>
  </Pressable>;
}
export function Metric({ label, value, unit, style }: { label: string; value: string; unit?: string; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ flex: 1, borderRadius: 15, backgroundColor: "#F4F6F1", padding: 13, gap: 4 }, style]}>
    <Text style={S.small}>{label}</Text>
    <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "flex-end", gap: 4 }}>
      {unit ? <Text style={{ color: C.muted, fontSize: 11 }}>{unit}</Text> : null}
      <Text style={[S.mono, { fontSize: 18 }]}>{value}</Text>
    </View>
  </View>;
}
export function TextField({ label, value, onChangeText, placeholder, keyboardType, secureTextEntry, autoCapitalize = "none", style, maxLength, editable = true }: { label: string; value: string; onChangeText: (value: string) => void; placeholder?: string; keyboardType?: "default" | "numeric" | "decimal-pad" | "url"; secureTextEntry?: boolean; autoCapitalize?: "none" | "sentences" | "words" | "characters"; style?: StyleProp<TextStyle>; maxLength?: number; editable?: boolean }) {
  return <View style={{ gap: 7 }}><Text style={[S.small, { color: C.ink, fontWeight: "700" }]}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#9AA69F" keyboardType={keyboardType} secureTextEntry={secureTextEntry} autoCapitalize={autoCapitalize} maxLength={maxLength} editable={editable} style={[S.input, style, !editable && { opacity: 0.6 }]} /></View>;
}
export const ltrFieldStyle: TextStyle = { textAlign: "left", writingDirection: "ltr" };
