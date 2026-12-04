import { UniLifeTheme } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { notify, notificationPermission, requestNotificationPermission } from "../lib/pwa";
import { activarPush, guardarPreferencias } from "../lib/push";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";
import demoOffers from "../lib/empleo-demo.json";

const CAREER_KEY = "unilife:empleo:alerta:carrera";
const ENABLED_KEY = "unilife:empleo:alerta:enabled";
const careers = Array.from(new Set((demoOffers as { carrera: string }[]).map((item) => item.carrera)))
  .sort((a, b) => a.localeCompare(b, "es"));

export default function EmpleoAlertasScreen() {
  const router = useRouter();
  const { user } = useUser();
  const [career, setCareer] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [permission, setPermission] = useState<string>("unsupported");
  const [connected, setConnected] = useState(false);
  const [latest, setLatest] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([CAREER_KEY, ENABLED_KEY]).then(([savedCareer, savedEnabled]) => {
      if (savedCareer?.[1]) setCareer(savedCareer[1]);
      setEnabled(savedEnabled?.[1] === "true");
    }).catch(() => {});
    setPermission(notificationPermission());
  }, []);

  const normalizedCareer = useMemo(() => career.trim().toLocaleLowerCase("es-MX"), [career]);

  useEffect(() => {
    if (!enabled || !normalizedCareer) {
      setConnected(false);
      return;
    }
    const channel = supabase
      .channel(`empleo-alertas-${normalizedCareer}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "convenios" }, (payload) => {
        const convenio = payload.new as { empresa?: string; carrera?: string; puesto?: string; activo?: boolean };
        if (!convenio.activo || convenio.carrera?.trim().toLocaleLowerCase("es-MX") !== normalizedCareer) return;
        const title = `Nuevo convenio para ${career}`;
        const body = `${convenio.empresa ?? "Nueva empresa"}: ${convenio.puesto ?? "nueva oportunidad"}`;
        setLatest(body);
        void notify(title, body, "/empleo", `empleo-${normalizedCareer}`);
      })
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));
    return () => { void supabase.removeChannel(channel); };
  }, [enabled, normalizedCareer, career]);

  async function saveAlert() {
    if (!career.trim()) return;
    setBusy(true);
    await AsyncStorage.multiSet([[CAREER_KEY, career.trim()], [ENABLED_KEY, "true"]]);
    setEnabled(true);
    // Con sesión iniciada, la alerta también se guarda en el servidor: el push llega con la app cerrada.
    if (user) {
      try {
        await guardarPreferencias(user.id, { empleo: true, carrera_empleo: career.trim() });
        const estado = await activarPush(user.id, true);
        setPermission(notificationPermission());
        setLatest(estado === "activo"
          ? "Listo. Te avisaremos de cada convenio nuevo para tu carrera, aunque tengas UniLife cerrada."
          : "Alerta guardada. Activa las notificaciones del navegador o del teléfono para recibir el aviso.");
        setBusy(false);
        return;
      } catch {
        // Si el servidor aún no tiene notificaciones, se usa la alerta local de abajo.
      }
    }
    const granted = await requestNotificationPermission();
    setPermission(notificationPermission());
    if (granted) setLatest("Permiso listo. Recibirás avisos cuando UniLife detecte un nuevo convenio para tu carrera.");
    else setLatest("Alerta activada dentro de UniLife. El navegador no concedió permiso para notificaciones del sistema.");
    setBusy(false);
  }

  async function turnOff() {
    setBusy(true);
    if (user) await guardarPreferencias(user.id, { carrera_empleo: null }).catch(() => undefined);
    await AsyncStorage.setItem(ENABLED_KEY, "false");
    setEnabled(false);
    setConnected(false);
    setBusy(false);
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity style={styles.back} onPress={() => router.back()}><Ionicons name="arrow-back" size={18} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.backText}>Volver a Empleo</Text></TouchableOpacity>
        <View style={styles.headingRow}><View style={styles.icon}><Ionicons name="notifications-outline" size={22} color={UniLifeTheme.swatches.hex_324f40} /></View><View><Text style={styles.title}>Alertas de empleo</Text><Text style={styles.subtitle}>Entérate si aparece una oferta para tu carrera</Text></View></View>

        <View style={styles.card}>
          <Text style={styles.label}>¿Qué carrera quieres seguir?</Text>
          <TouchableOpacity style={styles.select} onPress={() => setDialogOpen(true)}><Text style={[styles.selectText, !career && styles.placeholder]}>{career || "Selecciona una carrera"}</Text><Ionicons name="chevron-down" size={17} color={UniLifeTheme.swatches.hex_324f40} /></TouchableOpacity>
          <Text style={styles.help}>La alerta compara la carrera elegida con la carrera de cada convenio nuevo.</Text>
          {!enabled ? (
            <TouchableOpacity style={styles.primaryButton} onPress={saveAlert} disabled={busy || !career.trim()}>
              {busy ? <ActivityIndicator color={UniLifeTheme.swatches.hex_fff} /> : <><Ionicons name="notifications" size={17} color={UniLifeTheme.swatches.hex_fff} /><Text style={styles.primaryText}>Activar alerta</Text></>}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.offButton} onPress={turnOff} disabled={busy}><Ionicons name="notifications-off-outline" size={17} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.offText}>Desactivar alerta</Text></TouchableOpacity>
          )}
        </View>

        <View style={styles.statusCard}>
          <View style={styles.statusRow}><View style={[styles.dot, connected ? styles.greenDot : styles.grayDot]} /><Text style={styles.statusTitle}>{connected ? "Escuchando convenios nuevos" : enabled ? "Alerta guardada en este dispositivo" : "Alerta desactivada"}</Text></View>
          <Text style={styles.help}>{enabled ? `Carrera: ${career}. Permiso del navegador: ${permission}.` : "Activa una carrera para empezar."}</Text>
          {!!latest && <Text style={styles.latest}>{latest}</Text>}
        </View>

        <View style={styles.infoBox}><Ionicons name="information-circle-outline" size={19} color={UniLifeTheme.swatches.hex_805d20} /><Text style={styles.infoText}>Sin acceso al servidor, puedes guardar la preferencia, pero no llegan cambios en vivo. Para avisos cuando la app está cerrada se necesita configurar Web Push en el backend.</Text></View>
      </ScrollView>

      <Modal visible={dialogOpen} transparent animationType="fade" onRequestClose={() => setDialogOpen(false)}>
        <View style={styles.backdrop}><View style={styles.modal}><Text style={styles.modalTitle}>Elige tu carrera</Text><ScrollView style={{ maxHeight: 360 }}>{careers.map((item) => <TouchableOpacity key={item} style={styles.option} onPress={() => { setCareer(item); if (enabled) void AsyncStorage.setItem(CAREER_KEY, item); setDialogOpen(false); }}><Text style={styles.optionText}>{item}</Text>{career === item && <Ionicons name="checkmark" size={18} color={UniLifeTheme.swatches.hex_324f40} />}</TouchableOpacity>)}</ScrollView><TouchableOpacity style={styles.closeButton} onPress={() => setDialogOpen(false)}><Text style={styles.offText}>Cerrar</Text></TouchableOpacity></View></View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { width: "100%", maxWidth: 780, alignSelf: "center", padding: 17, paddingBottom: 34 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginBottom: 13 },
  backText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "700" },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UniLifeTheme.swatches.hex_dce7e1, alignItems: "center", justifyContent: "center", marginRight: 11 },
  title: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 22, fontWeight: "800" },
  subtitle: { color: UniLifeTheme.swatches.hex_68766d, fontSize: 12, marginTop: 3 },
  card: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 16, padding: 17, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e1e8e2 },
  label: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "800", marginBottom: 7 },
  select: { minHeight: 45, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_d8e1da, borderRadius: 11, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  selectText: { color: UniLifeTheme.swatches.hex_34483b, fontSize: 13 },
  placeholder: { color: UniLifeTheme.swatches.hex_89938c },
  help: { color: UniLifeTheme.swatches.hex_728077, fontSize: 11, lineHeight: 16, marginTop: 7 },
  primaryButton: { minHeight: 44, borderRadius: 11, backgroundColor: UniLifeTheme.swatches.hex_324f40, marginTop: 15, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  primaryText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 13, fontWeight: "800" },
  offButton: { minHeight: 42, borderRadius: 11, backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, marginTop: 14, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7 },
  offText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "700" },
  statusCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e1e8e2, marginTop: 12 },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  greenDot: { backgroundColor: UniLifeTheme.swatches.hex_3e8b57 },
  grayDot: { backgroundColor: UniLifeTheme.swatches.hex_9ba49e },
  statusTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "800" },
  latest: { color: UniLifeTheme.swatches.hex_34483b, fontSize: 12, lineHeight: 18, marginTop: 10 },
  infoBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, backgroundColor: UniLifeTheme.swatches.hex_fff3d9, borderRadius: 12, padding: 12, marginTop: 14 },
  infoText: { flex: 1, color: UniLifeTheme.swatches.hex_72551f, fontSize: 11, lineHeight: 17 },
  backdrop: { flex: 1, backgroundColor: UniLifeTheme.swatches.rgba_rgba_20_32_25_0_42, justifyContent: "center", padding: 22 },
  modal: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 17, maxWidth: 440, width: "100%", alignSelf: "center" },
  modalTitle: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 17, fontWeight: "800", marginBottom: 8 },
  option: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UniLifeTheme.swatches.hex_e8ece8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionText: { color: UniLifeTheme.swatches.hex_34483b, fontSize: 13 },
  closeButton: { minHeight: 40, alignItems: "center", justifyContent: "center", marginTop: 9, backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, borderRadius: 10 },
});
