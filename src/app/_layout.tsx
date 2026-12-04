import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useFonts } from "expo-font";
import { Tabs, usePathname, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Platform, StyleSheet, View,  useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import PwaBanner from "../components/PwaBanner";
import ResponsiveNavigation from "../components/ResponsiveNavigation";
import DesktopRightRail from "../components/DesktopRightRail";
import { UniLifeTheme } from "../constants/theme";
import { notify } from "../lib/pwa";
import { supabase } from "../lib/supabase";
import { ThemePreferenceProvider } from "../lib/theme-preference";
import { usePushBootstrap } from "../lib/use-push-bootstrap";
import { UserProvider, useUser } from "../lib/user-context";

// Rutas que se navegan "hacia adentro" (no son raíz de un tab) y por lo
// tanto muestran flecha de regreso en el encabezado global en vez del logo.
const BACK_ROUTES = new Set(["usuario/[id]", "nuevo-chat", "horario", "cv-empleo", "empleo-entrevista", "empleo-mapa", "empleo-alertas", "profesores-admin", "notificaciones-ajustes"]);
// La portada pública no usa el encabezado de la aplicación. Las pantallas de
// conversación y grupo conservan su encabezado propio debajo del encabezado global.
const OWN_HEADER_ROUTES = new Set(["landing"]);

function AuthGate({ children }: { children: React.ReactNode }) {
  const { user, loading } = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const dark = useColorScheme() === "dark";
  const onLoginScreen = pathname === "/login";
  const onLanding = pathname === "/landing";
  const onAuthCallback = pathname === "/auth/callback";
  const onPublicEmploymentDemo = pathname === "/empleo" || pathname === "/cv-empleo" || pathname === "/empleo-entrevista" || pathname === "/empleo-mapa" || pathname === "/empleo-alertas";

  useEffect(() => {
    if (loading || onAuthCallback || onPublicEmploymentDemo) return;
    if (!user && pathname === "/") {
      router.replace("/landing");
    } else if (!user && !onLoginScreen && !onLanding) {
      router.replace("/landing");
    } else if (user && (onLoginScreen || onLanding)) {
      router.replace("/");
    }
  }, [user, loading, onLoginScreen, onLanding, onAuthCallback, onPublicEmploymentDemo, pathname]);

  // Mientras se resuelve la sesión, o justo antes de redirigir, no mostramos
  // contenido para evitar el parpadeo de pantallas protegidas sin sesión.
  // /auth/callback se deja pasar siempre: esa pantalla procesa el token del
  // login social y se redirige a sí misma cuando termina.
  const shouldBlock = !onAuthCallback && !onPublicEmploymentDemo && !onLanding && (loading || (!user && !onLoginScreen) || (user && onLoginScreen));

  if (shouldBlock) {
    return (
      <View style={[styles.loaderContainer, { backgroundColor: dark ? UniLifeTheme.dark.background : UniLifeTheme.light.background }]}>
        <ActivityIndicator size="large" color={UniLifeTheme.brand.primary} />
      </View>
    );
  }

  return <>{children}</>;
}

function AppTabs() {
  const { user } = useUser();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const dark = useColorScheme() === "dark";
  const [pendingCount, setPendingCount] = useState(0);
  const [chatCount, setChatCount] = useState(0);
  const shellWidth = Math.min(width, UniLifeTheme.layout.contentMax);
  const pageBackground = dark ? UniLifeTheme.dark.background : UniLifeTheme.light.background;
  usePushBootstrap(user?.id);

  useEffect(() => {
    if (!user) {
      setPendingCount(0);
      return;
    }

    let mounted = true;

    async function loadPending() {
      const { count } = await supabase
        .from("message_requests")
        .select("id", { count: "exact", head: true })
        .eq("receiver_id", user!.id)
        .eq("status", "pending");
      if (mounted) setPendingCount(count ?? 0);
    }

    loadPending();

    // Acento rojo de la paleta: el badge de notificaciones pendientes es el
    // único lugar donde el rojo tiene un rol funcional (alerta real), en vez
    // de ser puramente decorativo.
    const channel = supabase
      .channel(`pending-requests-${user.id}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "message_requests", filter: `receiver_id=eq.${user.id}` },
        (payload) => {
          loadPending();
          if (payload.eventType === "INSERT") {
            notify("Nueva solicitud de mensaje", "Alguien quiere chatear contigo.", "/notificaciones", "solicitudes");
          }
        }
      )
      .subscribe();

    // Notificación del sistema (web/PWA) cuando llega un mensaje y la app no
    // está a la vista. Las políticas RLS hacen que sólo lleguen mensajes de
    // chats donde participa el usuario.
    const messagesChannel = supabase
      .channel(`incoming-messages-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, (payload) => {
        const msg = payload.new as { chat_id: string; sender_id: string; message: string | null; attachment_type: string | null };
        if (msg.sender_id === user.id) return;
        const body = msg.message?.trim() || (msg.attachment_type?.startsWith("video") ? "📹 Video" : "📷 Foto");
        notify("Nuevo mensaje", body, `/chat/${msg.chat_id}`, `chat-${msg.chat_id}`);
      })
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
      supabase.removeChannel(messagesChannel);
    };
  }, [user]);

  useEffect(() => {
    if (!user) {
      setChatCount(0);
      return;
    }

    let mounted = true;
    const loadChatCount = async () => {
      const { count } = await supabase
        .from("chat_participants")
        .select("chat_id", { count: "exact", head: true })
        .eq("user_id", user.id);
      if (mounted) setChatCount(count ?? 0);
    };

    void loadChatCount();
    const channel = supabase
      .channel(`navigation-chat-count-${user.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "chat_participants", filter: `user_id=eq.${user.id}` }, () => {
        void loadChatCount();
      })
      .subscribe();

    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, [user]);

  return (
    <View style={[styles.appRoot, { backgroundColor: pageBackground }]}>
      <View style={[styles.shell, { backgroundColor: pageBackground }]}>
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: !OWN_HEADER_ROUTES.has(route.name),
        headerStyle: { height: Platform.OS === "web" && width >= UniLifeTheme.layout.tabletBreakpoint ? 100 : undefined },
        header: ({ route }) => <ResponsiveNavigation back={BACK_ROUTES.has(route.name)} notificationCount={pendingCount} chatCount={chatCount} />,
        sceneStyle: { flex: 1, width: shellWidth, alignSelf: "center", paddingHorizontal: width < UniLifeTheme.layout.tabletBreakpoint ? UniLifeTheme.space.x2 : UniLifeTheme.space.x6, paddingBottom: (Platform.OS === "web" && width >= UniLifeTheme.layout.tabletBreakpoint) || !user ? 0 : 64 + insets.bottom, backgroundColor: pageBackground },
        tabBar: () => null,
        tabBarActiveTintColor: UniLifeTheme.brand.primary,
        tabBarStyle: { display: "none" },
      })}
    >
      <Tabs.Screen name="landing" options={{ href: null, headerShown: false }} />
      <Tabs.Screen
        name="index"
        options={{
          title: "Inicio",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="home" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="cercanos"
        options={{
          title: "Cercanos",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="location-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="empleo"
        options={{
          title: "Empleo",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="briefcase-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen name="cv-empleo" options={{ href: null }} />
      <Tabs.Screen name="empleo-entrevista" options={{ href: null }} />
      <Tabs.Screen name="empleo-mapa" options={{ href: null }} />
      <Tabs.Screen name="empleo-alertas" options={{ href: null }} />

      <Tabs.Screen
        name="chats"
        options={{
          title: "Chats",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="chatbubble-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="foros"
        options={{
          title: "Foros",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="notificaciones"
        options={{
          title: "Notificaciones",
          href: user ? "/notificaciones" : null,
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarBadgeStyle: { backgroundColor: UniLifeTheme.swatches.hex_ef3340, color: UniLifeTheme.light.background, fontWeight: "700" },
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="notifications-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="horario"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen name="profesores-admin" options={{ href: null }} />
      <Tabs.Screen name="notificaciones-ajustes" options={{ href: null }} />

      <Tabs.Screen
        name="nuevo-chat"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="[id]"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="chat/[id]"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="grupo/[categoria]"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="usuario/[id]"
        options={{
          href: null,
        }}
      />

      <Tabs.Screen
        name="auth/callback"
        options={{
          href: null,
          headerShown: false,
        }}
      />

      <Tabs.Screen
        name="perfil"
        options={{
          title: "Perfil",
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="login"
        options={{
          title: "Iniciar sesión",
          href: user ? null : "/login",
          headerShown: false,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="log-in-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
      {Platform.OS === "web" && width >= 1200 && user && ["/", "/foros", "/chats", "/perfil"].includes(pathname) && <DesktopRightRail />}
      </View>
    <PwaBanner loggedIn={!!user} />
    </View>
  );
}

export default function TabLayout() {
  // Netlify Drop omite recursos bajo rutas con "node_modules". Empacamos
  // Ionicons como un recurso local para que la fuente sí esté disponible web.
  const [iconsLoaded, iconsError] = useFonts({
    ionicons: require("../../assets/fonts/Ionicons.ttf"),
  });

  if (!iconsLoaded && !iconsError) {
    return (
      <View style={styles.loaderContainer}>
        <ActivityIndicator size="large" color={UniLifeTheme.brand.primary} />
      </View>
    );
  }

  return (
    <ThemePreferenceProvider>
      <UserProvider>
        <AuthGate>
          <AppTabs />
        </AuthGate>
      </UserProvider>
    </ThemePreferenceProvider>
  );
}

const styles = StyleSheet.create({
  appRoot: {
    flex: 1,
    width: "100%",
    alignItems: "center",
  },
  shell: {
    flex: 1,
    width: "100%",
    maxWidth: "100%",
    alignSelf: "center",
    position: "relative",
  },
  loaderContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: UniLifeTheme.light.background,
  },
});
