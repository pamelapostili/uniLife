import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Image, Pressable, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View} from "react-native";
import HorarioCard from "../components/HorarioCard";
import PageFooter from "../components/PageFooter";
import { useMainColumnCardStyle } from "../components/pageCard";
import TipIACard from "../components/TipIACard";
import { UniLifeTheme } from "../constants/theme";
import { CATEGORIAS } from "../lib/categorias";
import { fetchFollowingSet, follow, unfollow } from "../lib/follows";
import { razonesDeConexion } from "../lib/ia";
import { fetchRequestInfoBulk, RequestInfo, sendMessageRequest } from "../lib/messageRequests";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type SuggestedProfile = {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  interests: string[] | null;
  sharedCount: number;
};

type FeedPost = {
  id: string | number;
  user_id: string | null;
  autor: string;
  titulo: string;
  descripcion: string;
  categoria: string;
  likes: number;
  respuestas: number;
  creado: string;
  avatar_url?: string | null;
  autorNombre?: string;
};

function tiempoRelativo(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export default function Inicio() {
  const { user, profile, loading } = useUser();
  const router = useRouter();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const mainColumnCardStyle = useMainColumnCardStyle(palette);
  const [recommended, setRecommended] = useState<SuggestedProfile[]>([]);
  const [fetching, setFetching] = useState(true);
  const [requestInfoMap, setRequestInfoMap] = useState<Record<string, RequestInfo>>({});
  const [followingSet, setFollowingSet] = useState<Set<string>>(new Set());
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [razones, setRazones] = useState<Record<string, string>>({});
  const [feedPosts, setFeedPosts] = useState<FeedPost[]>([]);
  const [feedLoading, setFeedLoading] = useState(true);
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const [likingPostIds, setLikingPostIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [loading, user]);

  useEffect(() => {
    if (!user) {
      return;
    }

    (async () => {
      // Traemos un grupo más grande y elegimos aquí quiénes comparten más
      // intereses con el usuario actual, en vez de mostrar 6 perfiles al azar.
      const { data, error } = await supabase
        .from("profiles")
        .select("id, full_name, avatar_url, bio, interests")
        .neq("id", user.id)
        .limit(40);

      if (!error && data) {
        const misIntereses = profile?.interests ?? [];
        const ranked: SuggestedProfile[] = (data as any[])
          .map((person) => {
            const suyos: string[] = person.interests ?? [];
            const sharedCount = suyos.filter((i) => misIntereses.includes(i)).length;
            return { ...person, sharedCount };
          })
          .sort((a, b) => b.sharedCount - a.sharedCount)
          .slice(0, 8);

        setRecommended(ranked);

        // La IA explica por qué conectar con cada persona. Si falla, simplemente no se muestra.
        razonesDeConexion(
          { nombre: profile?.full_name ?? "Yo", intereses: profile?.interests ?? [], bio: profile?.bio },
          ranked.map((p) => ({ id: p.id, nombre: p.full_name ?? "Usuario", intereses: p.interests ?? [], bio: p.bio }))
        )
          .then(setRazones)
          .catch(() => setRazones({}));

        const ids = ranked.map((p) => p.id);
        const [reqMap, followSet] = await Promise.all([
          fetchRequestInfoBulk(user.id, ids),
          fetchFollowingSet(user.id, ids),
        ]);
        setRequestInfoMap(reqMap);
        setFollowingSet(followSet);
      }
      setFetching(false);
    })();
  }, [user, profile?.interests]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from("foros")
        .select("id,user_id,autor,titulo,descripcion,categoria,likes,respuestas,creado")
        .order("creado", { ascending: false })
        .limit(5);
      if (!active) return;
      if (error || !data?.length) {
        setFeedPosts([]);
        setFeedLoading(false);
        return;
      }
      const authorIds = Array.from(new Set(data.map((post: any) => post.user_id).filter(Boolean)));
      const postIds = data.map((post: any) => post.id);
      const [profilesResult, likesResult] = await Promise.all([
        authorIds.length
          ? supabase.from("profiles").select("id,avatar_url,full_name").in("id", authorIds)
          : Promise.resolve({ data: [] as any[] }),
        supabase.from("likes_foros").select("foro_id").eq("user_id", user.id).in("foro_id", postIds),
      ]);
      if (!active) return;
      const profileById = Object.fromEntries((profilesResult.data ?? []).map((item: any) => [item.id, item]));
      setLikedPostIds(new Set((likesResult.data ?? []).map((like: any) => String(like.foro_id))));
      setFeedPosts(data.map((post: any) => {
        const profileName = profileById[post.user_id]?.full_name?.trim();
        const storedName = String(post.autor ?? "").trim();
        return {
          ...post,
          avatar_url: profileById[post.user_id]?.avatar_url ?? null,
          autorNombre: profileName || storedName.split("@")[0] || "Estudiante UniLife",
        };
      }));
      setFeedLoading(false);
    })();
    return () => { active = false; };
  }, [user]);

  async function darLike(post: FeedPost) {
    if (!user) return;
    const postId = String(post.id);
    if (likedPostIds.has(postId) || likingPostIds.has(postId)) return;

    setLikingPostIds((prev) => new Set(prev).add(postId));
    const { error } = await supabase.from("likes_foros").insert({ foro_id: post.id, user_id: user.id });
    if (!error) {
      setLikedPostIds((prev) => new Set(prev).add(postId));
      const nextLikes = (post.likes ?? 0) + 1;
      const { error: countError } = await supabase.from("foros").update({ likes: nextLikes }).eq("id", post.id);
      if (!countError) {
        setFeedPosts((prev) => prev.map((item) => item.id === post.id ? { ...item, likes: nextLikes } : item));
      }
    } else if (error.code === "23505") {
      // La restricción única también protege ante dos clics simultáneos.
      setLikedPostIds((prev) => new Set(prev).add(postId));
    }
    setLikingPostIds((prev) => {
      const next = new Set(prev);
      next.delete(postId);
      return next;
    });
  }

  async function compartir(post: FeedPost) {
    await Share.share({ message: `${post.titulo}\n${post.descripcion}` });
  }

  async function handleMensaje(personId: string) {
    if (!user) return;
    const info = requestInfoMap[personId] ?? {};

    const accepted = info.mine?.status === "accepted" || info.theirs?.status === "accepted";
    if (accepted) {
      const chatId = info.mine?.chat_id ?? info.theirs?.chat_id;
      if (chatId) router.push(`/chat/${chatId}`);
      return;
    }

    if (info.theirs?.status === "pending") {
      router.push("/notificaciones");
      return;
    }

    if (info.mine?.status === "pending") {
      return;
    }

    setPendingAction(`msg-${personId}`);
    const { error } = await sendMessageRequest(user.id, personId);
    if (!error) {
      setRequestInfoMap((prev) => ({
        ...prev,
        [personId]: { ...prev[personId], mine: { status: "pending", chat_id: null } },
      }));
    }
    setPendingAction(null);
  }

  async function handleSeguir(personId: string) {
    if (!user) return;
    const siguiendo = followingSet.has(personId);
    setPendingAction(`follow-${personId}`);

    if (siguiendo) {
      const { error } = await unfollow(user.id, personId);
      if (!error) {
        setFollowingSet((prev) => {
          const next = new Set(prev);
          next.delete(personId);
          return next;
        });
      }
    } else {
      const { error } = await follow(user.id, personId);
      if (!error) {
        setFollowingSet((prev) => new Set(prev).add(personId));
      }
    }
    setPendingAction(null);
  }

  function mensajeLabel(personId: string) {
    const info = requestInfoMap[personId] ?? {};
    if (info.mine?.status === "accepted" || info.theirs?.status === "accepted") return "Chatear";
    if (info.theirs?.status === "pending") return "Responder";
    if (info.mine?.status === "pending") return "Enviado";
    return "Mensaje";
  }

  const misGrupos = profile?.interests ?? [];

  if (loading || !user) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
      </View>
    );
  }

  return (
    <ScrollView style={[styles.container, mainColumnCardStyle]} contentContainerStyle={styles.centerWrap}>
      <View style={styles.welcomeRow}>
        <View style={styles.welcome}>
          <Text style={styles.eyebrow}>TU ESPACIO UNIVERSITARIO</Text>
          <Text style={[styles.title, { color: palette.text }]}>Hola, {profile?.full_name?.split(" ")[0] ?? user.email?.split("@")[0] ?? "estudiante"} 👋</Text>
          <Text style={[styles.welcomeSubtitle, { color: palette.textMuted }]}>¿Qué quieres descubrir hoy?</Text>
        </View>
        <TouchableOpacity style={styles.createPostButton} onPress={() => router.push("/foros")} accessibilityRole="button" accessibilityLabel="Ir a Foros">
          <Ionicons name="add" size={19} color={palette.onPrimary} />
          <Text style={styles.createPostText}>Ir a Foros</Text>
        </TouchableOpacity>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shortcuts}>
        {[
          { label: "Grupos", icon: "people-outline" as const, color: UniLifeTheme.brand.secondary, route: `/grupo/${encodeURIComponent(CATEGORIAS[0].titulo)}` },
          { label: "Foros", icon: "chatbubbles-outline" as const, color: UniLifeTheme.brand.pink, route: "/foros" },
          { label: "Empleo", icon: "briefcase-outline" as const, color: UniLifeTheme.brand.accent, route: "/empleo" },
          { label: "Horario", icon: "calendar-outline" as const, color: UniLifeTheme.brand.amber, route: "/horario" },
          { label: "Cercanos", icon: "location-outline" as const, color: UniLifeTheme.brand.secondary, route: "/cercanos" },
        ].map((item) => (
          <TouchableOpacity key={item.label} style={styles.shortcut} onPress={() => router.push(item.route as any)} accessibilityRole="button" accessibilityLabel={item.label}>
            <View style={[styles.shortcutRing, { borderColor: item.color, backgroundColor: palette.surface }]}><View style={[styles.shortcutIcon, { backgroundColor: item.color }]}><Ionicons name={item.icon} size={23} color={UniLifeTheme.brand.onPrimary} /></View></View>
            <Text style={[styles.shortcutLabel, { color: palette.text }]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      <HorarioCard />

      <TipIACard userId={user.id} intereses={profile?.interests ?? []} />

      <View style={styles.sectionHeading}>
        <View><Text style={styles.sectionKicker}>LO QUE PASA</Text><Text style={[styles.subtitle, { color: palette.text }]}>De la comunidad</Text></View>
        <TouchableOpacity style={styles.seeAll} onPress={() => router.push("/foros")}><Text style={styles.seeAllText}>Ver foros</Text><Ionicons name="arrow-forward" size={15} color={UniLifeTheme.brand.primary} /></TouchableOpacity>
      </View>

      {feedLoading ? (
        <View style={[styles.feedSkeleton, { backgroundColor: palette.surface, borderColor: palette.border }]}><View style={[styles.skeletonAvatar, { backgroundColor: palette.surfaceMuted }]} /><View style={styles.skeletonLines}><View style={[styles.skeletonLine, { backgroundColor: palette.surfaceMuted }]} /><View style={[styles.skeletonLine, styles.skeletonShort, { backgroundColor: palette.surfaceMuted }]} /></View></View>
      ) : feedPosts.length > 0 ? feedPosts.map((post) => (
        <View key={post.id} style={[styles.feedCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.feedHeader}>
            <Image source={{ uri: post.avatar_url || `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(post.autorNombre || "Estudiante")}` }} style={styles.feedAvatar} />
            <View style={styles.feedAuthor}><Text style={[styles.feedName, { color: palette.text }]} numberOfLines={1}>{post.autorNombre || "Estudiante UniLife"}</Text><Text style={[styles.feedMeta, { color: palette.textMuted }]}>{post.categoria} · {tiempoRelativo(post.creado)}</Text></View>
            <Ionicons name="ellipsis-horizontal" size={20} color={palette.textMuted} />
          </View>
          <Text style={[styles.feedTitle, { color: palette.text }]}>{post.titulo}</Text>
          <Text style={[styles.feedText, { color: palette.textMuted }]} numberOfLines={4}>{post.descripcion}</Text>
          <View style={[styles.feedStats, { borderBottomColor: palette.border }]}><Text style={[styles.feedStat, { color: palette.textMuted }]}>{post.likes ?? 0} Me gusta</Text><Text style={[styles.feedStat, { color: palette.textMuted }]}>{post.respuestas ?? 0} comentarios</Text></View>
          <View style={styles.feedActions}>
            <TouchableOpacity style={styles.feedAction} onPress={() => darLike(post)} disabled={likedPostIds.has(String(post.id)) || likingPostIds.has(String(post.id))} accessibilityRole="button" accessibilityLabel={`Me gusta la publicación de ${post.autorNombre || "Estudiante"}`}><Ionicons name={likedPostIds.has(String(post.id)) ? "heart" : "heart-outline"} size={22} color={UniLifeTheme.brand.secondary} /><Text style={[styles.feedActionText, { color: palette.textMuted }]}>{likedPostIds.has(String(post.id)) ? "Te gusta" : "Me gusta"}</Text></TouchableOpacity>
            <TouchableOpacity style={styles.feedAction} onPress={() => router.push("/foros")}><Ionicons name="chatbubble-outline" size={22} color={palette.textMuted} /><Text style={[styles.feedActionText, { color: palette.textMuted }]}>Comentar</Text></TouchableOpacity>
            <TouchableOpacity style={styles.feedAction} onPress={() => compartir(post)}><Ionicons name="share-social-outline" size={22} color={palette.textMuted} /><Text style={[styles.feedActionText, { color: palette.textMuted }]}>Compartir</Text></TouchableOpacity>
          </View>
        </View>
      )) : <TouchableOpacity style={[styles.feedEmpty, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={() => router.push("/foros")}><Ionicons name="chatbubbles-outline" size={23} color={UniLifeTheme.brand.primary} /><Text style={[styles.feedEmptyText, { color: palette.textMuted }]}>Aún no hay publicaciones. ¡Inicia la conversación!</Text></TouchableOpacity>}

      <View style={styles.grid}>
        {CATEGORIAS.map((item) => {
          const unido = misGrupos.includes(item.titulo);
          return (
            <TouchableOpacity
              key={item.titulo}
              style={[styles.card, unido && styles.cardActive, { backgroundColor: palette.surface, borderColor: unido ? UniLifeTheme.brand.primary : palette.border }]}
              onPress={() => router.push(`/grupo/${encodeURIComponent(item.titulo)}`)}
            >
              {unido && (
                <View style={styles.checkBadge}>
                  <Ionicons name="checkmark-circle" size={18} color={UniLifeTheme.swatches.hex_324f40} />
                </View>
              )}

              <View
                style={[
                  styles.iconCircle,
                  { backgroundColor: item.color },
                ]}
              >
                <Ionicons
                  name={item.icon as any}
                  size={24}
                  color={UniLifeTheme.swatches.hex_fff}
                />
              </View>

              <Text style={styles.cardText}>
                {item.titulo}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.subtitle}>
        Personas que podrían interesarte
      </Text>

      {fetching ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
        </View>
      ) : recommended.length === 0 ? (
        <Text style={styles.emptyText}>Aún no hay más personas para sugerirte.</Text>
      ) : (
        recommended.map((person) => {
          const siguiendo = followingSet.has(person.id);
          return (
          <View key={person.id} style={[styles.profileCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <Pressable
                onPress={() => router.push(`/usuario/${person.id}`)}
                style={({ pressed }) => [styles.imageWrap, pressed && styles.imagePressed]}
              >
                <Image
                  source={{
                    uri:
                      person.avatar_url ||
                      `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(
                        person.full_name ?? person.id
                      )}`,
                  }}
                  style={styles.profileImage}
                />

                <View style={styles.overlay}>
                  <View style={styles.overlayTop}>
                    <Text style={styles.name}>
                      {person.full_name ?? "Usuario"}
                    </Text>
                    {person.sharedCount > 0 && (
                      <View style={styles.sharedBadge}>
                        <Ionicons name="sparkles" size={12} color={UniLifeTheme.swatches.hex_324f40} />
                        <Text style={styles.sharedBadgeText}>
                          {person.sharedCount} en común
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.description}>
                    {person.bio ?? "Aún no ha completado su biografía."}
                  </Text>

                  <View style={styles.tags}>
                    {(person.interests ?? []).slice(0, 3).map((tag: string) => (
                      <Text key={tag} style={styles.tag}>
                        {tag}
                      </Text>
                    ))}
                  </View>
                </View>
              </Pressable>

              {razones[person.id] ? (
                <View style={styles.razon}>
                  <Ionicons name="sparkles" size={14} color={UniLifeTheme.swatches.hex_324f40} />
                  <Text style={styles.razonText}>{razones[person.id]}</Text>
                </View>
              ) : null}

              <View style={styles.quickActions}>
                <TouchableOpacity
                  style={styles.quickAction}
                  onPress={() => router.push(`/usuario/${person.id}`)}
                >
                  <Ionicons name="person-outline" size={18} color={UniLifeTheme.swatches.hex_334155} />
                  <Text style={styles.quickActionText}>Ver perfil</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.quickAction}
                  onPress={() => handleMensaje(person.id)}
                  disabled={pendingAction === `msg-${person.id}`}
                >
                  {pendingAction === `msg-${person.id}` ? (
                    <ActivityIndicator size="small" color={UniLifeTheme.swatches.hex_334155} />
                  ) : (
                    <>
                      <Ionicons name="chatbubble-outline" size={18} color={UniLifeTheme.swatches.hex_334155} />
                      <Text style={styles.quickActionText}>{mensajeLabel(person.id)}</Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.quickAction, siguiendo && styles.quickActionActive]}
                  onPress={() => handleSeguir(person.id)}
                  disabled={pendingAction === `follow-${person.id}`}
                >
                  {pendingAction === `follow-${person.id}` ? (
                    <ActivityIndicator size="small" color={siguiendo ? UniLifeTheme.swatches.hex_fff : UniLifeTheme.swatches.hex_334155} />
                  ) : (
                    <>
                      <Ionicons
                        name={siguiendo ? "person-remove-outline" : "person-add-outline"}
                        size={18}
                        color={siguiendo ? UniLifeTheme.swatches.hex_fff : UniLifeTheme.swatches.hex_334155}
                      />
                      <Text style={[styles.quickActionText, siguiendo && styles.quickActionTextActive]}>
                        {siguiendo ? "Siguiendo" : "Seguir"}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          );
        })
      )}
      <PageFooter />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
  },

  centerWrap: {
    width: "100%",
    maxWidth: UniLifeTheme.layout.desktopContentWidth,
    alignSelf: "center",
    paddingHorizontal: UniLifeTheme.space.x4,
    paddingTop: 24,
    paddingBottom: UniLifeTheme.space.x12,
  },

  welcomeRow: { width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: UniLifeTheme.space.x3, marginBottom: UniLifeTheme.space.x4 },
  welcome: { flex: 1, minWidth: 220 },
  createPostButton: { minHeight: UniLifeTheme.layout.touchTarget, borderRadius: UniLifeTheme.radius.medium, paddingHorizontal: UniLifeTheme.space.x4, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: UniLifeTheme.space.x2, backgroundColor: UniLifeTheme.brand.primary },
  createPostText: { color: UniLifeTheme.brand.onPrimary, fontSize: 13, fontWeight: "700" },
  eyebrow: { color: UniLifeTheme.brand.primary, fontSize: 12, letterSpacing: 1.1, fontWeight: "700", marginBottom: 8 },
  title: {
    fontSize: UniLifeTheme.type.title,
    lineHeight: 36,
    fontWeight: "700",
    color: UniLifeTheme.light.text,
    letterSpacing: -0.45,
  },
  welcomeSubtitle: { color: UniLifeTheme.light.textMuted, fontSize: 15, lineHeight: 22, marginTop: 6 },
  shortcuts: { gap: UniLifeTheme.space.x4, paddingVertical: 12, paddingHorizontal: 2, marginBottom: UniLifeTheme.space.x4 },
  shortcut: { alignItems: "center", width: 76, gap: 7 },
  shortcutRing: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, alignItems: "center", justifyContent: "center", backgroundColor: UniLifeTheme.light.surface },
  shortcutIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
  shortcutLabel: { color: UniLifeTheme.light.text, fontSize: 12, fontWeight: "600" },
  sectionHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: UniLifeTheme.space.x8, marginBottom: UniLifeTheme.space.x3 },
  sectionKicker: { color: UniLifeTheme.brand.primary, fontWeight: "700", fontSize: 12, letterSpacing: 1.1, marginBottom: 4 },
  seeAll: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 6 },
  seeAllText: { color: UniLifeTheme.brand.primary, fontSize: 13, fontWeight: "700" },
  feedSkeleton: { flexDirection: "row", alignItems: "center", backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: UniLifeTheme.light.border },
  skeletonAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: UniLifeTheme.light.surfaceMuted },
  skeletonLines: { flex: 1, gap: 9, marginLeft: 12 },
  skeletonLine: { height: 10, width: "68%", borderRadius: 8, backgroundColor: UniLifeTheme.light.surfaceMuted },
  skeletonShort: { width: "42%" },
  feedCard: { backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, padding: 18, marginBottom: UniLifeTheme.space.x4, borderWidth: 1, borderColor: UniLifeTheme.light.border, ...UniLifeTheme.shadow.card },
  feedHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  feedAvatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: UniLifeTheme.brand.secondary },
  feedAuthor: { flex: 1, minWidth: 0 },
  feedName: { fontSize: 15, lineHeight: 21, color: UniLifeTheme.light.text, fontWeight: "600" },
  feedMeta: { color: UniLifeTheme.light.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  feedTitle: { color: UniLifeTheme.light.text, fontSize: 17, lineHeight: 24, fontWeight: "600", marginTop: 16 },
  feedText: { color: UniLifeTheme.light.text, fontSize: 15, lineHeight: 22, marginTop: 8 },
  feedStats: { flexDirection: "row", justifyContent: "space-between", marginTop: 16, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: UniLifeTheme.light.border },
  feedStat: { color: UniLifeTheme.light.textMuted, fontSize: 13 },
  feedActions: { flexDirection: "row", justifyContent: "space-between", gap: 4, paddingTop: 8 },
  feedAction: { flex: 1, minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, borderRadius: UniLifeTheme.radius.pill },
  feedActionText: { color: UniLifeTheme.light.textMuted, fontSize: 13, fontWeight: "600" },
  feedEmpty: { backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.medium, borderWidth: 1, borderColor: UniLifeTheme.light.border, padding: 16, flexDirection: "row", gap: 10, alignItems: "center" },
  feedEmptyText: { flex: 1, color: UniLifeTheme.light.textMuted, fontSize: 13 },

  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },

  card: {
    width: "48%",
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 18,
    marginBottom: 15,
    alignItems: "center",
    position: "relative",
  },

  cardActive: {
    borderWidth: 2,
    borderColor: UniLifeTheme.brand.primary,
  },

  checkBadge: {
    position: "absolute",
    top: 8,
    right: 8,
  },

  iconCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 10,
  },

  cardText: {
    fontSize: 15,
    fontWeight: "500",
  },

  subtitle: {
    fontSize: 22,
    fontWeight: "600",
    marginVertical: 20,
  },

  emptyText: {
    color: UniLifeTheme.swatches.hex_94a3b8,
    marginBottom: 20,
  },

  profileCard: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    overflow: "hidden",
    marginBottom: 24,
    ...UniLifeTheme.shadow.card,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  imageWrap: {
    transform: [{ scale: 1 }],
  },

  imagePressed: {
    transform: [{ scale: 0.98 }],
    opacity: 0.95,
  },

  profileImage: {
    width: "100%",
    height: 340,
  },

  overlay: {
    position: "absolute",
    bottom: 0,
    padding: 20,
    width: "100%",
    backgroundColor: UniLifeTheme.swatches.rgba_rgba_0_0_0_0_35,
  },

  overlayTop: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
  },

  name: {
    color: UniLifeTheme.swatches.hex_fff,
    fontSize: 24,
    fontWeight: "700",
    marginRight: 10,
  },

  sharedBadge: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: UniLifeTheme.swatches.rgba_rgba_255_255_255_0_9,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },

  sharedBadgeText: {
    color: UniLifeTheme.brand.primary,
    fontWeight: "700",
    fontSize: 12,
    marginLeft: 4,
  },

  description: {
    color: UniLifeTheme.swatches.hex_fff,
    marginTop: 10,
  },

  tags: {
    flexDirection: "row",
    marginTop: 12,
    flexWrap: "wrap",
  },

  tag: {
    backgroundColor: UniLifeTheme.swatches.rgba_rgba_255_255_255_0_2,
    color: UniLifeTheme.swatches.hex_fff,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    marginRight: 8,
    marginBottom: 8,
  },

  razon: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginHorizontal: 12,
    marginTop: 12,
    padding: 10,
    borderRadius: 12,
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
  },

  razonText: {
    flex: 1,
    color: UniLifeTheme.brand.primaryDark,
    fontSize: 13,
    lineHeight: 18,
  },

  quickActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 12,
  },

  quickAction: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    marginHorizontal: 4,
    borderRadius: 12,
    backgroundColor: UniLifeTheme.light.surfaceMuted,
  },

  quickActionActive: {
    backgroundColor: UniLifeTheme.brand.primary,
  },

  quickActionText: {
    color: UniLifeTheme.swatches.hex_334155,
    fontWeight: "600",
    fontSize: 12,
    marginLeft: 6,
  },

  quickActionTextActive: {
    color: UniLifeTheme.swatches.hex_fff,
  },
});
