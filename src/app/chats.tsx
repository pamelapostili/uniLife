import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View} from "react-native";
import AppAlert from "../components/AppAlert";
import PageFooter from "../components/PageFooter";
import { useMainColumnCardStyle } from "../components/pageCard";
import { UniLifeTheme } from "../constants/theme";
import { deleteChatFolder } from "../lib/chatMedia";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type ChatItem = {
  id: string;
  name: string;
  avatarUrl: string;
  last_message: string;
  updated_at: string;
  initials: string;
};

function formatChatTime(value: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
}

export default function ChatsScreen() {
  const { user, loading } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const mainColumnCardStyle = useMainColumnCardStyle(palette);
  const router = useRouter();
  const [chats, setChats] = useState<ChatItem[]>([]);
  const [fetching, setFetching] = useState(true);
  const [chatToDelete, setChatToDelete] = useState<ChatItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");

  async function loadChats() {
    if (!user) return;

    const { data: participantRows, error: participantsError } = await supabase
      .from("chat_participants")
      .select("chat_id")
      .eq("user_id", user.id);

    if (participantsError) {
      console.warn("[chat_participants.select] ", participantsError.message);
      setFetching(false);
      return;
    }

    const chatIds = (participantRows ?? []).map((r: any) => r.chat_id);
    if (chatIds.length === 0) {
      setChats([]);
      setFetching(false);
      return;
    }

    const [{ data: chatRows, error: chatsError }, { data: otherRows, error: otherError }] = await Promise.all([
      supabase.from("chats").select("id, last_message, updated_at").in("id", chatIds),
      supabase.from("chat_participants").select("chat_id, user_id").in("chat_id", chatIds).neq("user_id", user.id),
    ]);

    if (chatsError || otherError) {
      console.warn("[chats.select] ", chatsError?.message ?? otherError?.message);
      setFetching(false);
      return;
    }

    const otherUserByChat = Object.fromEntries((otherRows ?? []).map((r: any) => [r.chat_id, r.user_id]));
    const otherUserIds = Object.values(otherUserByChat) as string[];

    let profileById: Record<string, { full_name: string | null; avatar_url: string | null }> = {};
    if (otherUserIds.length > 0) {
      const { data: profiles } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url")
        .in("id", otherUserIds);
      profileById = Object.fromEntries((profiles ?? []).map((p: any) => [p.id, p]));
    }

    const items: ChatItem[] = (chatRows ?? [])
      .map((chat: any) => {
        const otherId = otherUserByChat[chat.id];
        const name = profileById[otherId]?.full_name ?? "Usuario";
        const avatarUrl =
          profileById[otherId]?.avatar_url ||
          `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(name)}`;
        return {
          id: chat.id,
          name,
          avatarUrl,
          last_message: chat.last_message ?? "Aún no hay mensajes",
          updated_at: chat.updated_at ?? "",
          initials: name.substring(0, 1).toUpperCase(),
        };
      })
      .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1));

    setChats(items);
    setFetching(false);
  }

  async function confirmarEliminarChat() {
    if (!chatToDelete) return;
    setDeleting(true);

    // Borrado real: archivos, mensajes, membresías y el chat en sí (no solo ocultarlo).
    await deleteChatFolder(chatToDelete.id);
    await supabase.from("messages").delete().eq("chat_id", chatToDelete.id);
    await supabase.from("chat_participants").delete().eq("chat_id", chatToDelete.id);
    const { error } = await supabase.from("chats").delete().eq("id", chatToDelete.id);

    setDeleting(false);

    if (error) {
      console.warn("[chats.delete] ", error.message);
    }

    setChats((prev) => prev.filter((c) => c.id !== chatToDelete.id));
    setChatToDelete(null);
  }

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
      return;
    }

    if (!user) {
      setFetching(false);
      return;
    }

    loadChats();

    const channel = supabase
      .channel(`chat_participants:${user.id}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "chat_participants",
          filter: `user_id=eq.${user.id}`,
        },
        () => loadChats()
      )
      // Último mensaje/orden de la lista se actualiza solo cuando alguien
      // escribe en cualquiera de mis chats, sin tener que volver a entrar.
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "chats" },
        () => loadChats()
      )
      .subscribe();

    return () => {
      channel.unsubscribe();
    };
  }, [loading, user, router]);

  if (loading || fetching) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
      </View>
    );
  }

  return (
    <>
    <ScrollView style={[styles.container, mainColumnCardStyle]} contentContainerStyle={styles.content}>
      <View style={styles.headerRow}>
        <View><Text style={[styles.title, { color: palette.text }]}>Chats</Text><Text style={[styles.subtitle, { color: palette.textMuted }]}>Tus conversaciones recientes</Text></View>
        <TouchableOpacity style={styles.newChatButton} onPress={() => router.push("/nuevo-chat")} accessibilityRole="button" accessibilityLabel="Iniciar un chat">
          <Ionicons name="add" size={20} color={UniLifeTheme.swatches.hex_fff} />
          <Text style={styles.newChatLabel}>Nuevo chat</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.searchBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Ionicons name="search-outline" size={19} color={palette.textMuted} />
        <TextInput value={search} onChangeText={setSearch} placeholder="Buscar una conversación" placeholderTextColor={palette.textMuted} style={[styles.searchInput, { color: palette.text }]} accessibilityLabel="Buscar chats" />
      </View>

      {chats.length === 0 ? (
        <View style={[styles.emptyState, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.emptyIcon}><Ionicons name="chatbubbles-outline" size={30} color={UniLifeTheme.brand.primary} /></View>
          <Text style={styles.emptyTitle}>Aún no tienes chats</Text>
          <Text style={styles.emptySubtitle}>
            Busca a alguien registrado en UniLife y envíale una solicitud para empezar a chatear.
          </Text>
          <TouchableOpacity style={styles.emptyButton} onPress={() => router.push("/nuevo-chat")}>
            <Text style={styles.emptyButtonText}>+ Nuevo chat</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View>
          {chats.filter((chat) => `${chat.name} ${chat.last_message}`.toLowerCase().includes(search.toLowerCase())).length === 0 && <Text style={[styles.noResults, { color: palette.textMuted }]}>No hay chats que coincidan con esa búsqueda.</Text>}
          {chats.filter((chat) => `${chat.name} ${chat.last_message}`.toLowerCase().includes(search.toLowerCase())).map((chat) => (
            <TouchableOpacity key={chat.id} onPress={() => router.push(`/chat/${chat.id}`)} activeOpacity={0.8}>
              <View style={[styles.chatCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                <View style={styles.avatarRing}><Image source={{ uri: chat.avatarUrl }} style={styles.avatar} /></View>

                <View style={styles.chatInfo}>
                  <View style={styles.topRow}>
                    <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>{chat.name}</Text>
                    <Text style={styles.time}>{formatChatTime(chat.updated_at)}</Text>
                  </View>

                  <Text style={styles.message} numberOfLines={1}>
                    {chat.last_message}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.deleteButton}
                  onPress={(e) => {
                    e.stopPropagation();
                    setChatToDelete(chat);
                  }}
                  hitSlop={8}
                >
                    <Ionicons name="trash-outline" size={20} color={palette.textMuted} />
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          ))}
        </View>
      )}

      <PageFooter />

    </ScrollView>

      <AppAlert
        visible={chatToDelete !== null}
        type="error"
        title="¿Eliminar esta conversación?"
        message={
          chatToDelete
            ? `Se borrará para siempre tu chat con ${chatToDelete.name}, incluyendo todos los mensajes. Esta acción no se puede deshacer.`
            : undefined
        }
        onClose={() => !deleting && setChatToDelete(null)}
        onConfirm={deleting ? undefined : confirmarEliminarChat}
        confirmText={deleting ? "Eliminando..." : "Eliminar"}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
    width: "100%",
  },
  content: {
    paddingHorizontal: UniLifeTheme.space.x4,
    paddingTop: 16,
    paddingBottom: 32,
    width: "100%",
    maxWidth: 820,
    alignSelf: "center",
    flexGrow: 1,
  },

  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: UniLifeTheme.space.x4,
    gap: 12,
  },

  title: {
    fontSize: 27,
    fontWeight: "800",
    color: UniLifeTheme.light.text,
  },
  subtitle: { fontSize: 13, marginTop: 4 },
  searchBox: { minHeight: 48, flexDirection: "row", alignItems: "center", gap: 9, paddingHorizontal: 14, borderWidth: 1, borderColor: UniLifeTheme.light.border, backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.pill, marginBottom: UniLifeTheme.space.x4 },
  searchInput: { flex: 1, height: 46, fontSize: 14, outlineStyle: "none" as any },
  noResults: { textAlign: "center", padding: 24, fontSize: 14 },

  newChatButton: {
    minHeight: UniLifeTheme.layout.touchTarget,
    borderRadius: UniLifeTheme.radius.medium,
    paddingHorizontal: UniLifeTheme.space.x4,
    backgroundColor: UniLifeTheme.brand.primary,
    flexDirection: "row",
    gap: UniLifeTheme.space.x2,
    justifyContent: "center",
    alignItems: "center",
  },
  newChatLabel: { color: UniLifeTheme.brand.onPrimary, fontSize: 13, fontWeight: "700" },

  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 26,
    paddingBottom: 48,
    paddingTop: 40,
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    marginTop: 6,
  },
  emptyIcon: { width: 62, height: 62, borderRadius: 31, backgroundColor: UniLifeTheme.swatches.hex_e8f0e9, alignItems: "center", justifyContent: "center" },

  emptyTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: UniLifeTheme.light.text,
    marginTop: 16,
  },

  emptySubtitle: {
    fontSize: 14,
    color: UniLifeTheme.swatches.hex_666,
    textAlign: "center",
    marginTop: 8,
    marginBottom: 20,
  },

  emptyButton: {
    backgroundColor: UniLifeTheme.brand.primary,
    borderRadius: UniLifeTheme.radius.pill,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },

  emptyButtonText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontWeight: "700",
  },

  chatCard: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: UniLifeTheme.space.x4,
    marginBottom: UniLifeTheme.space.x3,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    ...UniLifeTheme.shadow.card,
  },
  avatarRing: { padding: 2, borderRadius: 32, borderWidth: 2, borderColor: UniLifeTheme.brand.secondary },

  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: UniLifeTheme.light.surfaceMuted,
  },

  chatInfo: {
    flex: 1,
    marginLeft: 12,
  },

  deleteButton: {
    marginLeft: 8,
    padding: 6,
  },

  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 6,
  },

  name: {
    fontSize: 15,
    fontWeight: "700",
    color: UniLifeTheme.light.text,
  },

  time: {
    fontSize: 11,
    color: UniLifeTheme.swatches.hex_818a84,
    marginLeft: 8,
  },

  message: {
    fontSize: 14,
    color: UniLifeTheme.swatches.hex_666,
  },

  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
