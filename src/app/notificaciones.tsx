import { UniLifeTheme } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    FlatList,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    useWindowDimensions} from "react-native";
import { supabase } from "../lib/supabase";
import PageFooter from "../components/PageFooter";
import { pageCardStyle } from "../components/pageCard";
import { useUser } from "../lib/user-context";

function generarUUID(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

type RequestItem = {
  id: string;
  sender_id: string;
  sender_name: string;
};

export default function NotificacionesScreen() {
  const { user, loading } = useUser();
  const router = useRouter();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const wide = useWindowDimensions().width >= 640;
  const [items, setItems] = useState<RequestItem[]>([]);
  const [fetching, setFetching] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user, router]);

  async function loadRequests() {
    if (!user) return;

    const { data, error } = await supabase
      .from("message_requests")
      .select("id, sender_id")
      .eq("receiver_id", user.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) {
      console.warn("[message_requests.select] ", error.message);
      setFetching(false);
      return;
    }

    const senderIds = (data ?? []).map((r: any) => r.sender_id);
    let names: Record<string, string> = {};

    if (senderIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name")
        .in("id", senderIds);

      names = Object.fromEntries((profiles ?? []).map((p: any) => [p.id, p.full_name ?? "Usuario"]));
    }

    setItems(
      (data ?? []).map((r: any) => ({
        id: r.id,
        sender_id: r.sender_id,
        sender_name: names[r.sender_id] ?? "Usuario",
      }))
    );
    setFetching(false);
  }

  useEffect(() => {
    if (!user) return;

    loadRequests();

    const channel = supabase
      .channel(`message_requests:${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "message_requests",
          filter: `receiver_id=eq.${user.id}`,
        },
        () => loadRequests()
      )
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, [user]);

  function showErrorMsg(msg: string) {
    if (Platform.OS === "web" && typeof window !== "undefined") {
      window.alert(msg);
    } else {
      Alert.alert("Error", msg);
    }
  }

  async function acceptRequest(item: RequestItem) {
    if (!user) return;
    setBusyId(item.id);

    // El id se genera aquí mismo (en vez de pedirle a Supabase que lo devuelva) porque
    // la política de SELECT de "chats" exige ya ser participante: leer el id de vuelta
    // justo después de crearlo fallaría por RLS al no existir todavía esa membresía.
    const chatId = generarUUID();

    // "user_id" y "other_user" son columnas heredadas del modelo viejo (chat por-usuario)
    // que en esta base real son NOT NULL; se rellenan solo para cumplir la restricción,
    // aunque ya no se usen para la lógica (la membresía real vive en chat_participants).
    const { error: chatError } = await supabase
      .from("chats")
      .insert({
        id: chatId,
        user_id: user.id,
        other_user: item.sender_name,
        updated_at: new Date().toISOString(),
      });

    if (chatError) {
      showErrorMsg(`No se pudo crear el chat: ${chatError.message}`);
      setBusyId(null);
      return;
    }

    // Se insertan por separado (mi fila primero) porque la política de chat_participants
    // que valida al otro usuario depende de que MI fila ya exista; insertarlas juntas en
    // una sola llamada hace que esa comprobación falle para la segunda fila.
    const { error: myParticipantError } = await supabase
      .from("chat_participants")
      .insert({ chat_id: chatId, user_id: user.id });

    if (myParticipantError) {
      showErrorMsg(`No se pudo unir al chat: ${myParticipantError.message}`);
      setBusyId(null);
      return;
    }

    const { error: otherParticipantError } = await supabase
      .from("chat_participants")
      .insert({ chat_id: chatId, user_id: item.sender_id });

    if (otherParticipantError) {
      showErrorMsg(`No se pudo agregar al otro usuario: ${otherParticipantError.message}`);
      setBusyId(null);
      return;
    }

    const { error: updateError } = await supabase
      .from("message_requests")
      .update({ status: "accepted", chat_id: chatId, updated_at: new Date().toISOString() })
      .eq("id", item.id);

    if (updateError) {
      showErrorMsg(`No se pudo actualizar la solicitud: ${updateError.message}`);
      setBusyId(null);
      return;
    }

    setItems((prev) => prev.filter((r) => r.id !== item.id));
    setBusyId(null);
    router.push(`/chat/${chatId}`);
  }

  async function rejectRequest(item: RequestItem) {
    setBusyId(item.id);

    const { error } = await supabase
      .from("message_requests")
      .update({ status: "rejected", updated_at: new Date().toISOString() })
      .eq("id", item.id);

    if (error) {
      console.warn("[message_requests.reject] ", error.message);
    }

    setItems((prev) => prev.filter((r) => r.id !== item.id));
    setBusyId(null);
  }

  if (loading || fetching) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
      </View>
    );
  }

  return (
    <View style={[styles.container, pageCardStyle(palette)]}>
      <View style={styles.heading}>
        <View style={styles.titleIcon}><Ionicons name="notifications-outline" size={21} color={UniLifeTheme.brand.primary} /></View>
        <View style={styles.headingCopy}>
          <Text style={[styles.title, { color: palette.text }]}>Notificaciones</Text>
          <Text style={[styles.headingSubtitle, { color: palette.textMuted }]}>Solicitudes para conversar contigo</Text>
        </View>
        {!!items.length && <View style={styles.countBadge}><Text style={styles.countText}>{items.length}</Text></View>}
        <TouchableOpacity
          onPress={() => router.push("/notificaciones-ajustes")}
          style={{ marginLeft: 8, width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: palette.surfaceMuted }}
          accessibilityRole="button"
          accessibilityLabel="Ajustes y actividad de notificaciones"
        >
          <Ionicons name="settings-outline" size={19} color={palette.text} />
        </TouchableOpacity>
      </View>

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={items.length === 0 ? styles.emptyList : undefined}
        ListFooterComponent={<PageFooter />}
        ListEmptyComponent={
          <View style={[styles.emptyState, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={styles.emptyIcon}><Ionicons name="checkmark-done-outline" size={27} color={UniLifeTheme.brand.primary} /></View>
            <Text style={[styles.emptyTitle, { color: palette.text }]}>Todo al día</Text>
            <Text style={[styles.emptyText, { color: palette.textMuted }]}>Cuando alguien te envíe una solicitud para conversar, aparecerá aquí.</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.card, wide && styles.cardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={styles.personRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{item.sender_name.substring(0, 1).toUpperCase()}</Text>
              </View>

              <View style={styles.info}>
                <Text style={[styles.name, { color: palette.text }]}>{item.sender_name}</Text>
                <Text style={[styles.subtitle, { color: palette.textMuted }]}>Quiere iniciar un chat contigo</Text>
              </View>
            </View>

            <View style={[styles.actions, wide && styles.actionsWide]}>
              <TouchableOpacity
                style={[styles.actionButton, styles.rejectButton, { borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}
                onPress={() => rejectRequest(item)}
                disabled={busyId === item.id}
              >
                <Text style={[styles.rejectText, { color: palette.textMuted }]}>Rechazar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionButton, styles.acceptButton, { backgroundColor: palette.primary }]}
                onPress={() => acceptRequest(item)}
                disabled={busyId === item.id}
              >
                {busyId === item.id ? (
                  <ActivityIndicator size="small" color={UniLifeTheme.swatches.hex_fff} />
                ) : (
                  <Text style={styles.acceptText}>Aceptar</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
    paddingHorizontal: UniLifeTheme.space.x4,
    paddingTop: UniLifeTheme.space.x4,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  heading: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: UniLifeTheme.space.x4 },
  titleIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UniLifeTheme.swatches.hex_e8f0e9, alignItems: "center", justifyContent: "center" },
  headingCopy: { flex: 1 },
  title: { fontSize: 25, fontWeight: "800" },
  headingSubtitle: { fontSize: 13, marginTop: 3 },
  countBadge: { minWidth: 30, height: 30, paddingHorizontal: 8, borderRadius: 15, backgroundColor: UniLifeTheme.brand.primary, alignItems: "center", justifyContent: "center" },
  countText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 13, fontWeight: "800" },
  emptyList: { flexGrow: 1, justifyContent: "center", paddingBottom: 48 },
  emptyState: { alignItems: "center", padding: 25, borderRadius: UniLifeTheme.radius.large, borderWidth: 1, gap: 8 },
  emptyIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: UniLifeTheme.swatches.hex_e8f0e9, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: 17, fontWeight: "800", marginTop: 5 },
  emptyText: {
    textAlign: "center",
    fontSize: 13,
    lineHeight: 19,
    maxWidth: 360,
  },
  card: {
    flexDirection: "column",
    alignItems: "stretch",
    borderRadius: UniLifeTheme.radius.large,
    padding: UniLifeTheme.space.x4,
    marginBottom: UniLifeTheme.space.x3,
    borderWidth: 1,
    shadowColor: UniLifeTheme.swatches.hex_000,
    shadowOpacity: 0.05,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  cardWide: { flexDirection: "row", alignItems: "center", gap: 12 },
  personRow: { flexDirection: "row", alignItems: "center", flex: 1 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: {
    color: UniLifeTheme.brand.primaryDark,
    fontSize: 18,
    fontWeight: "bold",
  },
  info: {
    flex: 1,
    marginLeft: 12,
    minWidth: 0,
  },
  name: {
    fontSize: 15,
    fontWeight: "700",
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  actions: {
    flexDirection: "row",
    gap: 9,
    marginTop: 13,
  },
  actionsWide: { marginTop: 0 },
  actionButton: {
    minHeight: 42,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
    borderRadius: UniLifeTheme.radius.pill,
  },
  acceptButton: {},
  rejectButton: { borderWidth: 1 },
  acceptText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontSize: 12,
    fontWeight: "700",
  },
  rejectText: {
    fontSize: 12,
    fontWeight: "700",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
