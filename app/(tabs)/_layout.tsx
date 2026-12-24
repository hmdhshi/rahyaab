import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { HapticTab } from "@/components/haptic-tab";

const screens = [
  { name: "index", title: "برداشت", icon: "scan-outline" as const },
  { name: "map", title: "نقاط", icon: "git-branch-outline" as const },
  { name: "projects", title: "پروژه", icon: "folder-outline" as const },
  { name: "tools", title: "GNSS", icon: "pulse-outline" as const },
  { name: "receiver", title: "گیرنده", icon: "radio-outline" as const },
];

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const bottom = Platform.OS === "web" ? 9 : Math.max(insets.bottom, 8);
  return <Tabs screenOptions={{
    headerShown: false,
    tabBarButton: HapticTab,
    tabBarActiveTintColor: "#E08A45",
    tabBarInactiveTintColor: "#8C9B95",
    tabBarLabelStyle: { fontSize: 10, fontWeight: "800", marginTop: 1 },
    tabBarStyle: { height: 58 + bottom, paddingTop: 5, paddingBottom: bottom, backgroundColor: "#0E1410", borderTopColor: "#2C3534", borderTopWidth: 1, elevation: 12, shadowColor: "#000000", shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: -3 } },
  }}>
    {screens.map((screen) => <Tabs.Screen key={screen.name} name={screen.name} options={{ title: screen.title, tabBarLabel: screen.title, tabBarIcon: ({ focused, size }) => <Ionicons name={screen.icon} color={focused ? "#E08A45" : "#8C9B95"} size={size} /> }} />)}
  </Tabs>;
}
