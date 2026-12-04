import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Modal, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { UniLifeTheme } from "../constants/theme";
import { useUser } from "../lib/user-context";

type HeaderProps = { title?: string; back?: boolean; notificationCount?: number };

/** Encabezado global que se adapta a pantallas pequeñas y grandes. */
export default function Header({ title, back, notificationCount = 0 }: HeaderProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user, profile } = useUser();
  const { width } = useWindowDimensions();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const desktop = Platform.OS === "web" && width >= UniLifeTheme.layout.desktopBreakpoint;
  const [menuVisible, setMenuVisible] = useState(false);

  return (
    <View style={[styles.container, { paddingTop: Platform.OS === "web" ? 0 : insets.top, backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
      <View style={[styles.content, desktop && styles.contentDesktop]}>
        <View style={styles.left}>
          {back ? (
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton} hitSlop={10} accessibilityRole="button" accessibilityLabel="Regresar">
              <Ionicons name="arrow-back" size={22} color={palette.text} />
            </TouchableOpacity>
          ) : (
            <View style={[styles.logoWrap, { backgroundColor: dark ? UniLifeTheme.swatches.hex_2d4634 : UniLifeTheme.swatches.hex_e4eee5 }]}><Ionicons name="school" size={20} color={dark ? UniLifeTheme.swatches.hex_c7e8cd : UniLifeTheme.brand.primary} /></View>
          )}
          <Text style={[styles.brand, { color: palette.text }]} numberOfLines={1}>{title ?? "UniLife"}</Text>
        </View>

        {user && (
          <View style={styles.actions}>
            {desktop && <View style={[styles.globalSearch, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}><Ionicons name="search-outline" size={18} color={palette.textMuted} /><Text style={[styles.globalSearchText, { color: palette.textMuted }]}>Buscar en UniLife</Text></View>}
            {desktop && <TouchableOpacity onPress={() => router.push("/chats")} style={[styles.notificationButton, { backgroundColor: palette.surfaceMuted }]} accessibilityRole="button" accessibilityLabel="Abrir mensajes"><Ionicons name="chatbubble-ellipses-outline" size={20} color={palette.text} /></TouchableOpacity>}
            <TouchableOpacity onPress={() => router.push("/notificaciones")} style={[styles.notificationButton, { backgroundColor: palette.surfaceMuted }]} accessibilityRole="button" accessibilityLabel={notificationCount ? `Notificaciones, ${notificationCount} pendientes` : "Notificaciones"}>
              <Ionicons name="notifications-outline" size={21} color={palette.text} />
              {notificationCount > 0 && <View style={[styles.badge, { borderColor: palette.surface }]}><Text style={styles.badgeText}>{notificationCount > 9 ? "9+" : notificationCount}</Text></View>}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setMenuVisible(true)} style={[styles.avatarRing, { backgroundColor: palette.surface }]} accessibilityRole="button" accessibilityLabel="Abrir menú de cuenta">
              <Image source={{ uri: profile?.avatar_url || `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(profile?.full_name ?? user.email ?? "user")}` }} style={styles.avatar} />
            </TouchableOpacity>
          </View>
        )}
      </View>
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.menuOverlay} onPress={() => setMenuVisible(false)}>
          <Pressable
            style={[styles.accountMenu, { top: insets.top + 58, backgroundColor: palette.surface, borderColor: palette.border }]}
            onPress={(event) => event.stopPropagation()}
          >
            <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuVisible(false); router.push("/cercanos"); }} accessibilityRole="button">
              <Ionicons name="location-outline" size={19} color={palette.primary} />
              <Text style={[styles.menuLabel, { color: palette.text }]}>Cercanos</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.menuItem} onPress={() => { setMenuVisible(false); router.push("/perfil"); }} accessibilityRole="button">
              <Ionicons name="person-outline" size={19} color={palette.primary} />
              <Text style={[styles.menuLabel, { color: palette.text }]}>Perfil</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: "100%", backgroundColor: UniLifeTheme.light.surface, borderBottomWidth: 1, borderBottomColor: UniLifeTheme.light.border, ...Platform.select({ web: { position: "sticky" as any, top: 0, zIndex: 10 } }) },
  content: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, height: 56, width: "100%", maxWidth: UniLifeTheme.layout.contentMax, alignSelf: "center" },
  contentDesktop: { height: 64, paddingHorizontal: 24 },
  left: { flexDirection: "row", alignItems: "center", flexShrink: 1 },
  backButton: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", marginRight: 6 },
  logoWrap: { width: 36, height: 36, borderRadius: UniLifeTheme.radius.small, backgroundColor: UniLifeTheme.swatches.hex_e4eee5, alignItems: "center", justifyContent: "center", marginRight: 10 },
  brand: { fontSize: 18, fontWeight: "800", color: UniLifeTheme.light.text, flexShrink: 1 },
  actions: { marginLeft: 12, flexDirection: "row", alignItems: "center", gap: 9 },
  globalSearch: { height: 42, width: 360, maxWidth: 420, borderWidth: 1, borderRadius: UniLifeTheme.radius.pill, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 10, marginRight: 8 },
  globalSearchText: { fontSize: 14 },
  notificationButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: UniLifeTheme.light.surfaceMuted, alignItems: "center", justifyContent: "center", position: "relative" },
  badge: { position: "absolute", right: 1, top: 1, minWidth: 17, height: 17, paddingHorizontal: 3, borderRadius: 9, alignItems: "center", justifyContent: "center", backgroundColor: UniLifeTheme.brand.pink, borderWidth: 1.5, borderColor: UniLifeTheme.light.surface },
  badgeText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 9, lineHeight: 12, fontWeight: "800" },
  avatarRing: { width: 40, height: 40, borderRadius: 20, padding: 2, borderWidth: 2, borderColor: UniLifeTheme.brand.accent, alignItems: "center", justifyContent: "center" },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  menuOverlay: { flex: 1 },
  accountMenu: { position: "absolute", right: 16, width: 190, borderWidth: 1, borderRadius: UniLifeTheme.radius.medium, padding: 6, ...UniLifeTheme.shadow.card },
  menuItem: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, borderRadius: 10 },
  menuLabel: { fontSize: 14, fontWeight: "600" },
});
