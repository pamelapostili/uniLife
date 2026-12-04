import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Image, Modal, Platform, Pressable, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { UniLifeTheme } from "../constants/theme";
import { useUser } from "../lib/user-context";

type Route = Href;
type MenuName = "empleo" | "comunidad" | "cuenta" | null;
type Props = { notificationCount?: number; chatCount?: number; back?: boolean };

const mobileTabs: { label: string; route: Route; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: "Inicio", route: "/", icon: "home-outline" },
  { label: "Empleo", route: "/empleo", icon: "briefcase-outline" },
  { label: "Horario", route: "/horario", icon: "calendar-outline" },
  { label: "Chats", route: "/chats", icon: "chatbubble-ellipses-outline" },
  { label: "Foros", route: "/foros", icon: "people-outline" },
  { label: "Perfil", route: "/perfil", icon: "person-outline" },
];

const employmentLinks: { label: string; route: Route; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: "Ofertas", route: "/empleo", icon: "briefcase-outline" },
  { label: "Mapa de empresas", route: "/empleo-mapa", icon: "map-outline" },
  { label: "Mi CV", route: "/cv-empleo", icon: "document-text-outline" },
  { label: "Alertas", route: "/empleo-alertas", icon: "notifications-outline" },
  { label: "Simulador de entrevista", route: "/empleo-entrevista", icon: "chatbubbles-outline" },
];

const communityLinks: { label: string; route: Route; icon: keyof typeof Ionicons.glyphMap }[] = [
  { label: "Foros", route: "/foros", icon: "people-outline" },
  { label: "Grupos", route: { pathname: "/grupo/[categoria]", params: { categoria: "Citas" } }, icon: "albums-outline" },
  { label: "Cercanos", route: "/cercanos", icon: "location-outline" },
];

function activeSection(path: string) {
  if (path.startsWith("/empleo") || path === "/cv-empleo") return "empleo";
  if (path.startsWith("/grupo") || path.startsWith("/foros")) return "comunidad";
  if (path.startsWith("/chat") || path === "/chats" || path === "/nuevo-chat") return "chats";
  if (path === "/horario" || path === "/cercanos" || path === "/notificaciones" || path === "/perfil" || path.startsWith("/usuario")) return path;
  return "/";
}

export default function ResponsiveNavigation({ notificationCount = 0, chatCount = 0, back = false }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, profile, signOut } = useUser();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const desktop = Platform.OS === "web" && width >= UniLifeTheme.layout.tabletBreakpoint;
  const iconsOnly = desktop && width < UniLifeTheme.layout.tabletNavTextBreakpoint;
  const signedIn = !!user;
  // En celulares angostos no caben "Iniciar sesión" y "Crear cuenta" juntos.
  const narrow = width < 430;
  const [menu, setMenu] = useState<MenuName>(null);
  const current = useMemo(() => activeSection(pathname), [pathname]);
  const name = profile?.full_name?.trim() || user?.email?.split("@")[0] || "Estudiante";
  const avatar = profile?.avatar_url || `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(name)}`;

  useEffect(() => {
    if (!menu || Platform.OS !== "web") return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menu]);

  const go = (route: Route) => {
    setMenu(null);
    router.push(route);
  };

  function renderNavLink(label: string, route: Route, icon: keyof typeof Ionicons.glyphMap, active: boolean, compact = false) {
    return (
      <TouchableOpacity
        key={`${label}-${route}`}
        style={[styles.navLink, active && { backgroundColor: palette.primarySoft }, compact && styles.compactLink]}
        onPress={() => go(route)}
        accessibilityRole="link"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
      >
        <Ionicons name={icon} size={20} color={active ? palette.primary : palette.textMuted} />
        {!compact && <Text style={[styles.navLabel, { color: active ? palette.primary : palette.text }]} numberOfLines={1}>{label}</Text>}
      </TouchableOpacity>
    );
  }

  function renderDropdown(name: Exclude<MenuName, null>, label: string, icon: keyof typeof Ionicons.glyphMap, active: boolean) {
    const open = menu === name;
    return (
      <TouchableOpacity
        key={name}
        style={[styles.navLink, active && { backgroundColor: palette.primarySoft }]}
        onPress={() => setMenu(open ? null : name)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, menú`}
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name={icon} size={20} color={active ? palette.primary : palette.textMuted} />
        {!iconsOnly && <Text style={[styles.navLabel, { color: active ? palette.primary : palette.text }]}>{label}</Text>}
        {!iconsOnly && <Ionicons name="chevron-down" size={14} color={palette.textMuted} />}
      </TouchableOpacity>
    );
  }

  const accountItems: { label: string; route?: Route; icon: keyof typeof Ionicons.glyphMap; action?: () => void }[] = [
    { label: "Mi perfil", route: "/perfil", icon: "person-outline" },
    { label: "Notificaciones", route: "/notificaciones", icon: "notifications-outline" },
    { label: "Cercanos", route: "/cercanos", icon: "location-outline" },
    { label: "Horario", route: "/horario", icon: "calendar-outline" },
    { label: "Ajustes", route: "/perfil", icon: "settings-outline" },
    { label: "Cerrar sesión", icon: "log-out-outline", action: () => { setMenu(null); void signOut(); } },
  ];
  const menuItems: { label: string; route?: Route; icon: keyof typeof Ionicons.glyphMap; action?: () => void }[] = menu === "empleo" ? employmentLinks : menu === "comunidad" ? communityLinks : accountItems;
  function volver() {
    if (pathname === "/profesores-admin") {
      router.replace("/perfil");
      return;
    }
    router.back();
  }
  const breadcrumb = (() => {
    if (pathname === "/") return [{ label: "Inicio" }];
    if (pathname.startsWith("/empleo") || pathname === "/cv-empleo") return [{ label: "Empleo", route: "/empleo" as Route }, { label: pathname === "/empleo" ? "Ofertas" : pathname === "/empleo-mapa" ? "Mapa de empresas" : pathname === "/empleo-alertas" ? "Alertas" : pathname === "/empleo-entrevista" ? "Simulador de entrevista" : "Mi CV" }];
    if (pathname.startsWith("/grupo")) return [{ label: "Comunidad", route: "/foros" as Route }, { label: "Grupos" }];
    if (pathname.startsWith("/foros")) return [{ label: "Comunidad", route: "/foros" as Route }, { label: "Foros" }];
    if (pathname.startsWith("/chat") || pathname === "/chats" || pathname === "/nuevo-chat") return [{ label: "Chats", route: "/chats" as Route }, { label: pathname === "/chats" ? "Conversaciones" : "Chat" }];
    if (pathname === "/usuario/[id]") return [{ label: "Comunidad", route: "/cercanos" as Route }, { label: "Perfil de estudiante" }];
    const titles: Record<string, string> = { "/perfil": "Perfil", "/cercanos": "Cercanos", "/horario": "Horario", "/notificaciones": "Notificaciones" };
    return [{ label: "Inicio", route: "/" as Route }, { label: titles[pathname] || "UniLife" }];
  })();

  if (pathname === "/landing" || pathname === "/login" || pathname === "/auth/callback") return null;

  return (
    <>
      <View style={[styles.topBar, desktop && styles.topBarDesktop, { backgroundColor: palette.surface, borderBottomColor: palette.border }]}>
        <View style={[styles.topContent, desktop && styles.topContentDesktop]}>
          <View style={styles.brand}>
            {back && <TouchableOpacity onPress={volver} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Regresar"><Ionicons name="arrow-back" size={21} color={palette.text} /></TouchableOpacity>}
            <View style={[styles.logo, { backgroundColor: dark ? UniLifeTheme.swatches.hex_2d4634 : UniLifeTheme.swatches.hex_e4eee5 }]}><Ionicons name="school" size={20} color={palette.primary} /></View>
            <Text style={[styles.brandName, { color: palette.text }]}>UniLife</Text>
          </View>

          {desktop && signedIn && (
            <View style={styles.desktopMenu}>
              {renderNavLink("Inicio", "/", "home-outline", current === "/", iconsOnly)}
              {renderDropdown("empleo", "Empleo", "briefcase-outline", current === "empleo")}
              {renderDropdown("comunidad", "Comunidad", "people-outline", current === "comunidad")}
              {renderNavLink("Chats", "/chats", "chatbubble-ellipses-outline", current === "chats", iconsOnly)}
              {renderNavLink("Horario", "/horario", "calendar-outline", current === "/horario", iconsOnly)}
            </View>
          )}

          <View style={styles.actions}>
            {signedIn ? (
              <>
                {!desktop && <TouchableOpacity onPress={() => go("/notificaciones")} style={styles.actionButton} accessibilityRole="button" accessibilityLabel={notificationCount ? `Notificaciones, ${notificationCount} pendientes` : "Notificaciones"}>
                  <Ionicons name="notifications-outline" size={22} color={palette.text} />
                  {notificationCount > 0 && <View style={[styles.badge, { borderColor: palette.surface }]}><Text style={styles.badgeText}>{notificationCount > 9 ? "9+" : notificationCount}</Text></View>}
                </TouchableOpacity>}
                {desktop && <TouchableOpacity onPress={() => go("/notificaciones")} style={styles.actionButton} accessibilityRole="button" accessibilityLabel={notificationCount ? `Notificaciones, ${notificationCount} pendientes` : "Notificaciones"}>
                  <Ionicons name="notifications-outline" size={22} color={palette.text} />
                  {notificationCount > 0 && <View style={[styles.badge, { borderColor: palette.surface }]}><Text style={styles.badgeText}>{notificationCount > 9 ? "9+" : notificationCount}</Text></View>}
                </TouchableOpacity>}
                <TouchableOpacity onPress={() => setMenu(menu === "cuenta" ? null : "cuenta")} style={styles.avatarButton} accessibilityRole="button" accessibilityLabel="Abrir menú de cuenta" accessibilityState={{ expanded: menu === "cuenta" }}>
                  <Image source={{ uri: avatar }} style={styles.avatar} />
                </TouchableOpacity>
              </>
            ) : (
              <>
                {narrow ? (
                  <TouchableOpacity style={[styles.signupButton, { backgroundColor: palette.primary }]} onPress={() => go("/login")} accessibilityRole="link" accessibilityLabel="Iniciar sesión o crear cuenta"><Text style={[styles.signupText, { color: palette.onPrimary }]}>Entrar</Text></TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity style={styles.loginButton} onPress={() => go("/login")} accessibilityRole="link"><Text style={[styles.loginText, { color: palette.primary }]}>Iniciar sesión</Text></TouchableOpacity>
                    <TouchableOpacity style={[styles.signupButton, { backgroundColor: palette.primary }]} onPress={() => router.push("/login?mode=signup")} accessibilityRole="link"><Text style={[styles.signupText, { color: palette.onPrimary }]}>Crear cuenta</Text></TouchableOpacity>
                  </>
                )}
              </>
            )}
          </View>
        </View>
        {desktop && breadcrumb.length > 0 && (
          <View style={[styles.breadcrumb, { borderTopColor: palette.border }]} accessibilityRole="list" accessibilityLabel="Ruta actual">
            {breadcrumb.map((part, index) => (
              <View key={`${part.label}-${index}`} style={styles.breadcrumbPart}>
                {index > 0 && <Ionicons name="chevron-forward" size={14} color={palette.textMuted} />}
                {part.route ? (
                  <TouchableOpacity onPress={() => go(part.route!)} accessibilityRole="link"><Text style={[styles.breadcrumbLink, { color: palette.primary }]}>{part.label}</Text></TouchableOpacity>
                ) : <Text style={[styles.breadcrumbCurrent, { color: palette.primary }]}>{part.label}</Text>}
              </View>
            ))}
          </View>
        )}
      </View>

      {desktop && menu !== null && (
        <Modal transparent visible onRequestClose={() => setMenu(null)} animationType="fade">
          <Pressable style={styles.modalBackdrop} onPress={() => setMenu(null)}>
            <Pressable style={[styles.dropdown, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={(event) => event.stopPropagation()}>
              {menuItems.map((item) => (
                <TouchableOpacity
                  key={item.label}
                  style={styles.dropdownItem}
                  onPress={() => item.action ? item.action() : item.route && go(item.route)}
                  accessibilityRole="button"
                >
                  <Ionicons name={item.icon} size={19} color={palette.primary} />
                  <Text style={[styles.dropdownLabel, { color: palette.text }]}>{item.label}</Text>
                </TouchableOpacity>
              ))}
            </Pressable>
          </Pressable>
        </Modal>
      )}

      {!desktop && signedIn && (
        <>
          <View style={[styles.mobileBar, { paddingBottom: Math.max(insets.bottom, 0), height: 64 + insets.bottom, backgroundColor: palette.surface, borderTopColor: palette.border }]}>
            {mobileTabs.map((item) => {
              const active = item.route === "/" ? current === "/" : current === item.route || (item.route === "/empleo" && current === "empleo") || (item.route === "/foros" && current === "comunidad") || (item.route === "/chats" && current === "chats");
              const badge = item.route === "/chats" ? chatCount : 0;
              return (
                <TouchableOpacity key={item.label} style={styles.mobileTab} onPress={() => go(item.route)} accessibilityRole="tab" accessibilityLabel={item.label} accessibilityState={{ selected: active }}>
                  <View style={[styles.mobileIconWrap, active && { backgroundColor: palette.primarySoft }]}>
                    <Ionicons name={active ? item.icon.replace("-outline", "") as keyof typeof Ionicons.glyphMap : item.icon} size={24} color={active ? palette.primary : palette.textMuted} />
                    {badge > 0 && <View style={[styles.badge, styles.chatBadge, { borderColor: palette.surface }]}><Text style={styles.badgeText}>{badge > 9 ? "9+" : badge}</Text></View>}
                  </View>
                  <Text style={[styles.mobileLabel, { color: active ? palette.primary : palette.textMuted }]} numberOfLines={1}>{item.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {menu === "cuenta" && (
            <Modal transparent visible onRequestClose={() => setMenu(null)} animationType="fade">
              <Pressable style={styles.modalBackdrop} onPress={() => setMenu(null)}>
                <Pressable style={[styles.mobileAccountMenu, { top: insets.top + 62, backgroundColor: palette.surface, borderColor: palette.border }]} onPress={(event) => event.stopPropagation()}>
                  {accountItems.map((item) => (
                    <TouchableOpacity key={item.label} style={styles.dropdownItem} onPress={() => item.action ? item.action() : item.route && go(item.route)} accessibilityRole="button">
                      <Ionicons name={item.icon} size={19} color={palette.primary} /><Text style={[styles.dropdownLabel, { color: palette.text }]}>{item.label}</Text>
                    </TouchableOpacity>
                  ))}
                </Pressable>
              </Pressable>
            </Modal>
          )}
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  topBar: { width: "100%", minHeight: 56, borderBottomWidth: 1, zIndex: 20, ...Platform.select({ web: { position: "sticky" as any, top: 0 } }) },
  topBarDesktop: { minHeight: 64 },
  topContent: { width: "100%", maxWidth: UniLifeTheme.layout.navigationMax, height: 56, paddingHorizontal: 16, alignSelf: "center", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  topContentDesktop: { height: 64, paddingHorizontal: 16 },
  brand: { flexDirection: "row", alignItems: "center", flexShrink: 1, minWidth: 0 },
  logo: { width: 36, height: 36, borderRadius: UniLifeTheme.radius.small, alignItems: "center", justifyContent: "center", marginRight: 8 },
  brandName: { fontSize: 18, fontWeight: "800" },
  backButton: { width: 40, height: 44, alignItems: "center", justifyContent: "center", marginRight: 4 },
  desktopMenu: { flex: 1, flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 4, minWidth: 0 },
  navLink: { minHeight: 44, paddingHorizontal: 10, borderRadius: UniLifeTheme.radius.medium, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  compactLink: { width: 44, paddingHorizontal: 0 },
  navLabel: { fontSize: 13, fontWeight: "600" },
  actions: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, flexShrink: 0 },
  actionButton: { position: "relative", width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  avatarButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", borderRadius: 22 },
  avatar: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, borderColor: UniLifeTheme.brand.accent },
  badge: { position: "absolute", right: 2, top: 1, minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 3, backgroundColor: UniLifeTheme.brand.pink, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  badgeText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 9, lineHeight: 12, fontWeight: "800" },
  loginButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  loginText: { fontWeight: "700", fontSize: 13 },
  signupButton: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12, borderRadius: UniLifeTheme.radius.medium },
  signupText: { fontWeight: "700", fontSize: 13 },
  breadcrumb: { width: "100%", maxWidth: UniLifeTheme.layout.navigationMax, minHeight: 34, paddingHorizontal: 16, alignSelf: "center", borderTopWidth: 1, flexDirection: "row", alignItems: "center", gap: 8 },
  breadcrumbPart: { flexDirection: "row", alignItems: "center", gap: 8 },
  breadcrumbLink: { fontSize: 13, fontWeight: "600" },
  breadcrumbCurrent: { fontSize: 13, fontWeight: "700" },
  // En web va fija al fondo de la ventana (con "absolute" quedaba pegada al encabezado, arriba).
  mobileBar: { position: "absolute", left: 0, right: 0, bottom: 0, paddingTop: 0, paddingHorizontal: 5, borderTopWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-around", zIndex: 30, ...Platform.select({ web: { position: "fixed" as any } }) },
  mobileTab: { flex: 1, minWidth: 0, minHeight: 64, alignItems: "center", justifyContent: "center", gap: 1 },
  mobileIconWrap: { width: 58, height: 34, borderRadius: UniLifeTheme.radius.pill, alignItems: "center", justifyContent: "center", position: "relative" },
  chatBadge: { top: -2, right: 6 },
  mobileLabel: { fontSize: 11, lineHeight: 14, fontWeight: "600" },
  modalBackdrop: { flex: 1 },
  dropdown: { position: "absolute", top: 68, left: "50%", minWidth: 230, maxWidth: 300, transform: [{ translateX: -10 }], padding: 8, borderWidth: 1, borderRadius: 14, ...UniLifeTheme.shadow.card },
  mobileAccountMenu: { position: "absolute", right: 12, width: 228, padding: 8, borderWidth: 1, borderRadius: 14, ...UniLifeTheme.shadow.card },
  dropdownItem: { minHeight: 44, paddingHorizontal: 10, borderRadius: 10, flexDirection: "row", alignItems: "center", gap: 10 },
  dropdownLabel: { fontSize: 14, fontWeight: "600" },
});
