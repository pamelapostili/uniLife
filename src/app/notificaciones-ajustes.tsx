import { UniLifeTheme } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import demoOffers from "../lib/empleo-demo.json";
import {
  activarPush, cargarPreferencias, desactivarPush, estadoPush, guardarPreferencias, PREFERENCIAS_POR_DEFECTO,
  type CategoriaNotificacion, type EstadoPush, type Preferencias,
} from "../lib/push";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type Notificacion = { id: string; tipo: string; titulo: string; cuerpo: string | null; url: string | null; leida: boolean; creado: string };
type TipoAviso = "noticia" | "novedad" | "evento";

const CATEGORIAS: { key: CategoriaNotificacion; icon: keyof typeof Ionicons.glyphMap; titulo: string; detalle: string }[] = [
  { key: "mensajes", icon: "chatbubble-ellipses", titulo: "Mensajes", detalle: "Cuando alguien te escribe en un chat" },
  { key: "solicitudes", icon: "person-add", titulo: "Solicitudes", detalle: "Nuevas solicitudes y cuando aceptan la tuya" },
  { key: "foros", icon: "chatbubbles", titulo: "Foros", detalle: "Respuestas y reacciones a tus publicaciones" },
  { key: "seguidores", icon: "people", titulo: "Seguidores", detalle: "Cuando alguien empieza a seguirte" },
  { key: "empleo", icon: "briefcase", titulo: "Empleo", detalle: "Nuevos convenios para tu carrera" },
  { key: "noticias", icon: "megaphone", titulo: "Noticias y novedades", detalle: "Avisos, eventos y novedades de UniLife" },
];
const ICONO_TIPO: Record<string, keyof typeof Ionicons.glyphMap> = Object.fromEntries(CATEGORIAS.map((c) => [c.key, c.icon]));
const CARRERAS = Array.from(new Set((demoOffers as { carrera: string }[]).map((item) => item.carrera))).sort((a, b) => a.localeCompare(b, "es"));

function hace(fecha: string) {
  const min = Math.max(0, Math.floor((Date.now() - new Date(fecha).getTime()) / 60_000));
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

export default function NotificacionesAjustesScreen() {
  const router = useRouter();
  const { user } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;

  const [estado, setEstado] = useState<EstadoPush | "cargando">("cargando");
  const [busy, setBusy] = useState(false);
  const [prefs, setPrefs] = useState<Preferencias>(PREFERENCIAS_POR_DEFECTO);
  const [historial, setHistorial] = useState<Notificacion[]>([]);
  const [servidorListo, setServidorListo] = useState(true);
  const [mensaje, setMensaje] = useState("");
  const [carreraAbierta, setCarreraAbierta] = useState(false);
  const [esAdmin, setEsAdmin] = useState(false);
  const [aviso, setAviso] = useState<{ tipo: TipoAviso; titulo: string; cuerpo: string; url: string }>({ tipo: "noticia", titulo: "", cuerpo: "", url: "" });
  const [publicando, setPublicando] = useState(false);

  const cargarHistorial = useCallback(async () => {
    if (!user) return;
    const { data, error } = await supabase.from("notificaciones")
      .select("id, tipo, titulo, cuerpo, url, leida, creado")
      .eq("user_id", user.id).order("creado", { ascending: false }).limit(40);
    if (error) { setServidorListo(false); return; }
    setHistorial(data as Notificacion[]);
  }, [user]);

  useEffect(() => {
    void estadoPush().then(setEstado).catch(() => setEstado("no-soportado"));
    if (!user) return;
    void cargarPreferencias(user.id).then(setPrefs).catch(() => setServidorListo(false));
    void cargarHistorial();
    void supabase.rpc("es_admin_avisos").then(({ data }) => setEsAdmin(data === true));

    const channel = supabase
      .channel(`notificaciones-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notificaciones", filter: `user_id=eq.${user.id}` },
        (payload) => setHistorial((actual) => [payload.new as Notificacion, ...actual].slice(0, 40)))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user, cargarHistorial]);

  useEffect(() => {
    if (!mensaje) return;
    const timer = setTimeout(() => setMensaje(""), 4500);
    return () => clearTimeout(timer);
  }, [mensaje]);

  async function alternarPush() {
    if (!user) return;
    setBusy(true);
    try {
      if (estado === "activo") {
        await desactivarPush();
        setEstado("inactivo");
        setMensaje("Ya no recibirás notificaciones en este dispositivo.");
      } else {
        const nuevo = await activarPush(user.id, true);
        setEstado(nuevo);
        setMensaje(nuevo === "activo" ? "¡Listo! Te avisaremos aunque tengas la app cerrada."
          : nuevo === "bloqueado" ? "Las notificaciones están bloqueadas. Actívalas en los ajustes del navegador o del teléfono."
          : "No se activaron las notificaciones.");
      }
    } catch (error) {
      setMensaje(`No se pudo completar: ${(error as Error).message}`);
    } finally {
      setBusy(false);
    }
  }

  async function cambiarPreferencia(cambios: Partial<Preferencias>) {
    if (!user) return;
    const anteriores = prefs;
    setPrefs({ ...prefs, ...cambios });
    try {
      await guardarPreferencias(user.id, cambios);
    } catch {
      setPrefs(anteriores);
      setMensaje("No se pudo guardar. Revisa tu conexión.");
    }
  }

  async function abrir(item: Notificacion) {
    if (!item.leida) {
      setHistorial((actual) => actual.map((n) => (n.id === item.id ? { ...n, leida: true } : n)));
      await supabase.from("notificaciones").update({ leida: true }).eq("id", item.id);
    }
    if (item.url) router.push(item.url as never);
  }

  async function marcarTodo() {
    if (!user) return;
    setHistorial((actual) => actual.map((n) => ({ ...n, leida: true })));
    await supabase.from("notificaciones").update({ leida: true }).eq("user_id", user.id).eq("leida", false);
  }

  async function publicarAviso() {
    if (aviso.titulo.trim().length < 3) { setMensaje("Escribe un título de al menos 3 letras."); return; }
    setPublicando(true);
    const { error } = await supabase.from("avisos").insert({
      tipo: aviso.tipo, titulo: aviso.titulo.trim(), cuerpo: aviso.cuerpo.trim() || null, url: aviso.url.trim() || null,
    });
    setPublicando(false);
    if (error) { setMensaje(`No se pudo publicar: ${error.message}`); return; }
    setAviso({ tipo: aviso.tipo, titulo: "", cuerpo: "", url: "" });
    setMensaje("Aviso publicado. Se está enviando a toda la comunidad.");
  }

  if (!user) {
    return (
      <View style={[styles.center, { backgroundColor: palette.background }]}>
        <Text style={{ color: palette.textMuted }}>Inicia sesión para configurar tus notificaciones.</Text>
      </View>
    );
  }

  const sinLeer = historial.filter((n) => !n.leida).length;
  const estadoTexto: Record<EstadoPush | "cargando", string> = {
    cargando: "Revisando…",
    activo: "Activadas en este dispositivo",
    inactivo: "Desactivadas en este dispositivo",
    bloqueado: "Bloqueadas por el navegador o el teléfono",
    "no-soportado": Platform.OS === "web"
      ? "Este navegador no las admite. En iPhone, primero instala UniLife en tu pantalla de inicio."
      : "Necesitas la app instalada (compilación de UniLife), no Expo Go ni un simulador.",
  };

  return (
    <ScrollView style={{ backgroundColor: palette.background }} contentContainerStyle={styles.content}>
      <Text style={[styles.heading, { color: palette.text }]}>Notificaciones</Text>
      <Text style={[styles.sub, { color: palette.textMuted }]}>Elige cómo y de qué quieres enterarte, aunque tengas UniLife cerrada.</Text>

      {!servidorListo && (
        <View style={[styles.banner, { backgroundColor: `${palette.warning}22`, borderColor: palette.warning }]}>
          <Ionicons name="construct-outline" size={18} color={palette.warning} />
          <Text style={[styles.bannerText, { color: palette.text }]}>Falta activar las notificaciones en el servidor (sql/notificaciones_push.sql).</Text>
        </View>
      )}

      {/* Push en este dispositivo */}
      <View style={[styles.hero, { backgroundColor: palette.primary }]}>
        <View style={styles.heroIcon}><Ionicons name={estado === "activo" ? "notifications" : "notifications-off-outline"} size={26} color="#fff" /></View>
        <View style={{ flex: 1 }}>
          <Text style={styles.heroTitle}>Notificaciones push</Text>
          <Text style={styles.heroText}>{estadoTexto[estado]}</Text>
        </View>
        {(estado === "activo" || estado === "inactivo" || estado === "bloqueado") && (
          <TouchableOpacity onPress={() => void alternarPush()} disabled={busy} style={styles.heroButton} accessibilityRole="button">
            {busy ? <ActivityIndicator color={UniLifeTheme.brand.primary} size="small" />
              : <Text style={styles.heroButtonText}>{estado === "activo" ? "Desactivar" : "Activar"}</Text>}
          </TouchableOpacity>
        )}
      </View>

      {!!mensaje && (
        <View style={[styles.banner, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          <Ionicons name="information-circle" size={18} color={palette.primary} />
          <Text style={[styles.bannerText, { color: palette.text }]}>{mensaje}</Text>
        </View>
      )}

      {/* Tipos de aviso */}
      <Text style={[styles.section, { color: palette.text }]}>Qué quieres recibir</Text>
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        {CATEGORIAS.map((categoria, index) => (
          <View key={categoria.key}>
            <View style={styles.prefRow}>
              <View style={[styles.prefIcon, { backgroundColor: palette.surfaceMuted }]}><Ionicons name={categoria.icon} size={17} color={palette.primary} /></View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.prefTitle, { color: palette.text }]}>{categoria.titulo}</Text>
                <Text style={[styles.prefDetail, { color: palette.textMuted }]}>{categoria.detalle}</Text>
              </View>
              <Switch
                value={prefs[categoria.key]}
                onValueChange={(value) => void cambiarPreferencia({ [categoria.key]: value })}
                trackColor={{ true: palette.primary, false: palette.border }}
                thumbColor="#fff"
                accessibilityLabel={`Notificaciones de ${categoria.titulo}`}
              />
            </View>
            {categoria.key === "empleo" && prefs.empleo && (
              <TouchableOpacity onPress={() => setCarreraAbierta(true)} style={[styles.careerButton, { borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}>
                <Ionicons name="school-outline" size={15} color={palette.textMuted} />
                <Text style={[styles.careerText, { color: palette.text }]} numberOfLines={1}>{prefs.carrera_empleo ?? "Elige tu carrera para recibir convenios"}</Text>
                <Ionicons name="chevron-down" size={15} color={palette.textMuted} />
              </TouchableOpacity>
            )}
            {index < CATEGORIAS.length - 1 && <View style={[styles.divider, { backgroundColor: palette.border }]} />}
          </View>
        ))}
      </View>

      {/* Publicar avisos (administradores) */}
      {esAdmin && (
        <>
          <Text style={[styles.section, { color: palette.text }]}>Publicar para toda la comunidad</Text>
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border, padding: 14, gap: 10 }]}>
            <View style={[styles.segment, { backgroundColor: palette.surfaceMuted }]}>
              {(["noticia", "novedad", "evento"] as TipoAviso[]).map((tipo) => (
                <TouchableOpacity key={tipo} onPress={() => setAviso({ ...aviso, tipo })} style={[styles.segmentItem, aviso.tipo === tipo && { backgroundColor: palette.surface }]}>
                  <Text style={[styles.segmentText, { color: aviso.tipo === tipo ? palette.text : palette.textMuted }]}>{tipo[0].toUpperCase() + tipo.slice(1)}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput value={aviso.titulo} onChangeText={(titulo) => setAviso({ ...aviso, titulo })} placeholder="Título (ej. Feria de empleo este viernes)" placeholderTextColor={palette.textMuted} maxLength={120} style={[styles.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surfaceMuted }]} />
            <TextInput value={aviso.cuerpo} onChangeText={(cuerpo) => setAviso({ ...aviso, cuerpo })} placeholder="Detalles (opcional)" placeholderTextColor={palette.textMuted} maxLength={600} multiline style={[styles.input, styles.textarea, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surfaceMuted }]} />
            <TextInput value={aviso.url} onChangeText={(url) => setAviso({ ...aviso, url })} placeholder="Abrir al tocar (opcional, ej. /empleo)" placeholderTextColor={palette.textMuted} autoCapitalize="none" style={[styles.input, { color: palette.text, borderColor: palette.border, backgroundColor: palette.surfaceMuted }]} />
            <TouchableOpacity onPress={() => void publicarAviso()} disabled={publicando} style={[styles.publish, { backgroundColor: palette.primary }]}>
              {publicando ? <ActivityIndicator color={palette.onPrimary} /> : <><Ionicons name="send" size={15} color={palette.onPrimary} /><Text style={[styles.publishText, { color: palette.onPrimary }]}>Publicar y notificar</Text></>}
            </TouchableOpacity>
          </View>
        </>
      )}

      {/* Historial */}
      <View style={styles.historyHeader}>
        <Text style={[styles.section, { color: palette.text, marginTop: 0 }]}>Actividad reciente{sinLeer ? ` · ${sinLeer} nuevas` : ""}</Text>
        {sinLeer > 0 && <TouchableOpacity onPress={() => void marcarTodo()}><Text style={[styles.link, { color: palette.primary }]}>Marcar todo como leído</Text></TouchableOpacity>}
      </View>
      {historial.length === 0 ? (
        <View style={[styles.empty, { backgroundColor: palette.surfaceMuted }]}>
          <Ionicons name="notifications-outline" size={24} color={palette.textMuted} />
          <Text style={[styles.prefDetail, { color: palette.textMuted, textAlign: "center" }]}>Aquí verás tus mensajes, solicitudes, respuestas y noticias.</Text>
        </View>
      ) : historial.map((item) => (
        <TouchableOpacity key={item.id} onPress={() => void abrir(item)} style={[styles.historyRow, { backgroundColor: item.leida ? palette.surface : palette.surfaceMuted, borderColor: palette.border }]}>
          <View style={[styles.prefIcon, { backgroundColor: item.leida ? palette.surfaceMuted : palette.primary }]}>
            <Ionicons name={ICONO_TIPO[item.tipo] ?? "notifications"} size={16} color={item.leida ? palette.primary : palette.onPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.prefTitle, { color: palette.text }]} numberOfLines={1}>{item.titulo}</Text>
            {!!item.cuerpo && <Text style={[styles.prefDetail, { color: palette.textMuted }]} numberOfLines={2}>{item.cuerpo}</Text>}
          </View>
          <Text style={[styles.time, { color: palette.textMuted }]}>{hace(item.creado)}</Text>
        </TouchableOpacity>
      ))}

      <Modal visible={carreraAbierta} transparent animationType="fade" onRequestClose={() => setCarreraAbierta(false)}>
        <Pressable onPress={() => setCarreraAbierta(false)} style={styles.backdrop}>
          <Pressable onPress={() => undefined} style={[styles.modal, { backgroundColor: palette.surface }]}>
            <Text style={[styles.section, { color: palette.text, marginTop: 0 }]}>Tu carrera</Text>
            <ScrollView style={{ maxHeight: 380 }}>
              {CARRERAS.map((carrera) => (
                <TouchableOpacity key={carrera} onPress={() => { setCarreraAbierta(false); void cambiarPreferencia({ carrera_empleo: carrera }); }} style={[styles.option, { borderBottomColor: palette.border }]}>
                  <Text style={{ color: palette.text, fontWeight: prefs.carrera_empleo === carrera ? "800" : "500" }}>{carrera}</Text>
                  {prefs.carrera_empleo === carrera && <Ionicons name="checkmark-circle" size={18} color={palette.primary} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { width: "100%", maxWidth: 720, alignSelf: "center", padding: 16, paddingBottom: 40 },
  heading: { fontSize: 26, fontWeight: "900", letterSpacing: -0.4 },
  sub: { fontSize: 13, marginTop: 4, marginBottom: 16 },
  hero: { borderRadius: 22, padding: 16, flexDirection: "row", alignItems: "center", gap: 12, ...UniLifeTheme.shadow.card },
  heroIcon: { width: 48, height: 48, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" },
  heroTitle: { color: "#fff", fontSize: 16, fontWeight: "900" },
  heroText: { color: "rgba(255,255,255,0.85)", fontSize: 12, marginTop: 3, lineHeight: 17 },
  heroButton: { backgroundColor: "#fff", borderRadius: 12, paddingHorizontal: 14, minHeight: 38, alignItems: "center", justifyContent: "center" },
  heroButtonText: { color: UniLifeTheme.brand.primary, fontWeight: "900", fontSize: 13 },
  banner: { flexDirection: "row", gap: 8, alignItems: "center", borderRadius: 14, borderWidth: 1, padding: 12, marginTop: 12 },
  bannerText: { flex: 1, fontSize: 12, lineHeight: 17 },
  section: { fontSize: 15, fontWeight: "900", marginTop: 22, marginBottom: 10 },
  card: { borderRadius: 18, borderWidth: 1, overflow: "hidden" },
  prefRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 13 },
  prefIcon: { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  prefTitle: { fontSize: 14, fontWeight: "800" },
  prefDetail: { fontSize: 12, marginTop: 2, lineHeight: 16 },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 59 },
  careerButton: { flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: 13, marginBottom: 12, marginLeft: 59, borderRadius: 11, borderWidth: 1, paddingHorizontal: 10, minHeight: 38 },
  careerText: { flex: 1, fontSize: 12, fontWeight: "700" },
  segment: { flexDirection: "row", borderRadius: 12, padding: 3 },
  segmentItem: { flex: 1, alignItems: "center", borderRadius: 9, paddingVertical: 7 },
  segmentText: { fontSize: 12, fontWeight: "800" },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  textarea: { minHeight: 80, textAlignVertical: "top" },
  publish: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 12, minHeight: 44 },
  publishText: { fontWeight: "900", fontSize: 14 },
  historyHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 22, marginBottom: 10 },
  link: { fontSize: 12, fontWeight: "800" },
  historyRow: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 1, padding: 12, marginBottom: 8 },
  time: { fontSize: 11, fontWeight: "600" },
  empty: { borderRadius: 16, padding: 22, alignItems: "center", gap: 8 },
  backdrop: { flex: 1, backgroundColor: "rgba(8,20,14,0.45)", justifyContent: "center", padding: 22 },
  modal: { borderRadius: 20, padding: 18, width: "100%", maxWidth: 440, alignSelf: "center" },
  option: { minHeight: 46, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
