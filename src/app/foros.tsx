import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { UniLifeTheme } from "../constants/theme";
import PageFooter from "../components/PageFooter";
import { useMainColumnCardStyle } from "../components/pageCard";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View} from "react-native";

import { fetchRequestInfoBulk, RequestInfo, sendMessageRequest } from "../lib/messageRequests";
import { INTERESES } from "../lib/intereses";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

const categorias = [
  "Todos",
  "Eventos",
  "Reuniones",
  "Club",
  "Preguntas",
  "Amor",
  "Ayuda",
];

function tiempoRelativo(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60_000));
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

export default function ForosScreen() {
  const { user, loading } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const mainColumnCardStyle = useMainColumnCardStyle(palette);
  const router = useRouter();
  const [fetching, setFetching] = useState(true);
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState("Todos");
  const [interesesFiltro, setInteresesFiltro] = useState<string[]>([]);
  const [authorInterests, setAuthorInterests] = useState<Record<string, string[]>>({});
  const [requestInfoMap, setRequestInfoMap] = useState<Record<string, RequestInfo>>({});
  const [mensajeBusy, setMensajeBusy] = useState<string | null>(null);

const [foros, setForos] = useState<any[]>([]);
const [likedForumIds, setLikedForumIds] = useState<Set<string>>(new Set());
const [likingForumIds, setLikingForumIds] = useState<Set<string>>(new Set());

  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoriaNueva, setCategoriaNueva] = useState("Eventos");
  const [modalVisible, setModalVisible] = useState(false);
  const [modoEdicion, setModoEdicion] = useState(false);
  const [foroEditando, setForoEditando] = useState<any>(null);

  const [modalRespuestas, setModalRespuestas] = useState(false);
const [foroSeleccionado, setForoSeleccionado] = useState<any>(null);
const [respuestas, setRespuestas] = useState<any[]>([]);
const [nuevaRespuesta, setNuevaRespuesta] = useState("");

  const cargarForos = async () => {
  setFetching(true);

  const { data, error } = await supabase
    .from("foros")
    .select("*")
    .order("creado", { ascending: false });

  if (error) {
    console.error("[foros.select]", error.message);
    alert(error.message);
    setFetching(false);
    return;
  }

  setForos(data ?? []);
  setFetching(false);

  if (user && data?.length) {
    const { data: likes } = await supabase
      .from("likes_foros")
      .select("foro_id")
      .eq("user_id", user.id)
      .in("foro_id", data.map((foro: any) => foro.id));
    setLikedForumIds(new Set((likes ?? []).map((like: any) => String(like.foro_id))));
  } else {
    setLikedForumIds(new Set());
  }

  const authorIds = Array.from(
    new Set((data ?? []).map((f: any) => f.user_id).filter((id: any) => !!id))
  ) as string[];

  if (user && authorIds.length > 0) {
    const [{ data: perfiles }, reqMap] = await Promise.all([
      supabase.from("profiles").select("id, interests").in("id", authorIds),
      fetchRequestInfoBulk(user.id, authorIds),
    ]);

    const interestsMap: Record<string, string[]> = {};
    (perfiles ?? []).forEach((p: any) => {
      interestsMap[p.id] = p.interests ?? [];
    });
    setAuthorInterests(interestsMap);
    setRequestInfoMap(reqMap);
  } else {
    setAuthorInterests({});
    setRequestInfoMap({});
  }
};

useEffect(() => {
  if (!loading && !user) {
    setFetching(false);
    router.replace("/login");
    return;
  }

  if (user) {
    cargarForos();
  }
}, [loading, user]);

// Tiempo real: publicaciones nuevas, ediciones, borrados, likes y respuestas.
useEffect(() => {
  if (!user) return;
  const channel = supabase
    .channel("foros-realtime")
    .on("postgres_changes", { event: "*", schema: "public", table: "foros" }, () => cargarForos())
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}, [user]);

// Mientras el modal de respuestas está abierto, las respuestas nuevas de
// otros usuarios aparecen solas (sin tener que cerrar y volver a abrir).
useEffect(() => {
  if (!modalRespuestas || !foroSeleccionado) return;

  const channel = supabase
    .channel(`respuestas-${foroSeleccionado.id}`)
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "respuestas", filter: `foro_id=eq.${foroSeleccionado.id}` },
      (payload) => {
        setRespuestas((prev) => [payload.new, ...prev]);
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}, [modalRespuestas, foroSeleccionado]);

function toggleInteresFiltro(interes: string) {
  setInteresesFiltro((prev) =>
    prev.includes(interes) ? prev.filter((i) => i !== interes) : [...prev, interes]
  );
}

async function handleMensajeAutor(authorId: string) {
  if (!user) return;
  const info = requestInfoMap[authorId] ?? {};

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

  setMensajeBusy(authorId);
  const { error } = await sendMessageRequest(user.id, authorId);
  if (!error) {
    setRequestInfoMap((prev) => ({
      ...prev,
      [authorId]: { ...prev[authorId], mine: { status: "pending", chat_id: null } },
    }));
  }
  setMensajeBusy(null);
}

function mensajeAutorLabel(authorId: string) {
  const info = requestInfoMap[authorId] ?? {};
  if (info.mine?.status === "accepted" || info.theirs?.status === "accepted") return "Chatear";
  if (info.theirs?.status === "pending") return "Responder";
  if (info.mine?.status === "pending") return "Enviado";
  return "Mensaje";
}

const editarForo = (foro: any) => {
  setModoEdicion(true);
  setForoEditando(foro);

  setTitulo(foro.titulo);
  setDescripcion(foro.descripcion);
  setCategoriaNueva(foro.categoria);

  setModalVisible(true);
};

const eliminarForo = async (id: number) => {
  const { error } = await supabase
    .from("foros")
    .delete()
    .eq("id", id);

  if (error) {
    alert(error.message);
    return;
  }

  alert("Foro eliminado");
  cargarForos();
};

const verRespuestas = async (foro:any)=>{

  setForoSeleccionado(foro);

  const {data,error}=await supabase
    .from("respuestas")
    .select("*")
    .eq("foro_id",foro.id)
    .order("creado",{ascending:false});


  if(error){
    alert(error.message);
    return;
  }


  setRespuestas(data ?? []);
  setModalRespuestas(true);
};

const agregarRespuesta = async () => {

  if (!nuevaRespuesta.trim()) {
    return;
  }

  if (!user) {
    alert("Inicia sesión");
    return;
  }


  // guardar respuesta
  const { error } = await supabase
    .from("respuestas")
    .insert({
      foro_id: foroSeleccionado.id,
      user_id: user.id,
      autor: user.email,
      mensaje: nuevaRespuesta.trim()
    });


  if(error){
    alert(error.message);
    return;
  }


  // aumentar contador del foro
  await supabase
    .from("foros")
    .update({
      respuestas: (foroSeleccionado.respuestas ?? 0) + 1
    })
    .eq("id", foroSeleccionado.id);


  setNuevaRespuesta("");

  verRespuestas(foroSeleccionado);

};

const darLike = async (foro: any) => {

  if (!user) return;
  const foroId = String(foro.id);
  if (likedForumIds.has(foroId) || likingForumIds.has(foroId)) return;

  setLikingForumIds((prev) => new Set(prev).add(foroId));

  const { error } = await supabase
    .from("likes_foros")
    .insert({
      foro_id: foro.id,
      user_id: user.id,
    });

  if (error) {

    if (error.code === "23505") {
      setLikedForumIds((prev) => new Set(prev).add(foroId));
      setLikingForumIds((prev) => {
        const next = new Set(prev);
        next.delete(foroId);
        return next;
      });
      return;
    }

    alert(error.message);
    setLikingForumIds((prev) => {
      const next = new Set(prev);
      next.delete(foroId);
      return next;
    });
    return;
  }

  setLikedForumIds((prev) => new Set(prev).add(foroId));

  await supabase
    .from("foros")
    .update({
      likes: (foro.likes ?? 0) + 1
    })
    .eq("id", foro.id);

  cargarForos();
  setLikingForumIds((prev) => {
    const next = new Set(prev);
    next.delete(foroId);
    return next;
  });
};


const actualizarForo = async () => {
  if (!foroEditando) return;

  const { error } = await supabase
    .from("foros")
    .update({
      titulo: titulo.trim(),
      descripcion: descripcion.trim(),
      categoria: categoriaNueva,
    })
    .eq("id", foroEditando.id);

  if (error) {
    console.error("[foros.update]", error.message);
    alert(error.message);
    return;
  }

  alert("Actualizado");
  cerrarModal();
  cargarForos();
};

const cerrarModal = () => {
  setModalVisible(false);

  setModoEdicion(false);
  setForoEditando(null);

  setTitulo("");
  setDescripcion("");
  setCategoriaNueva("Eventos");
};

const crearForo = async () => {

  if (!titulo.trim() || !descripcion.trim()) {
    alert("Completa todos los campos");
    return;
  }

  if (!user) {
    alert("Debes iniciar sesión");
    return;
  }

  const nuevoForo = {
    autor: user.email,
    user_id: user.id,
    titulo: titulo.trim(),
    descripcion: descripcion.trim(),
    categoria: categoriaNueva,
    likes: 0,
    respuestas: 0,
  };


  const { error } = await supabase
    .from("foros")
    .insert(nuevoForo);


  if (error) {
    console.error("[foros.insert]", error.message);
    alert(error.message);
    return;
  }

  alert("Foro creado correctamente");

  cerrarModal();


  cargarForos();
};

  const filtrados = foros.filter((foro) => {
    const coincideTexto =
      foro.titulo.toLowerCase().includes(busqueda.toLowerCase()) ||
      foro.descripcion.toLowerCase().includes(busqueda.toLowerCase());

    const coincideCategoria =
      categoria === "Todos" || foro.categoria === categoria;

    const interesesAutor = foro.user_id ? authorInterests[foro.user_id] ?? [] : [];
    const coincideIntereses =
      interesesFiltro.length === 0 || interesesAutor.some((i) => interesesFiltro.includes(i));

    return coincideTexto && coincideCategoria && coincideIntereses;
  });

  const renderPost = ({ item }: any) => (
    <View style={[styles.postCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.headerPost}>
        <TouchableOpacity
          style={styles.userInfo}
          disabled={!item.user_id}
          onPress={() => item.user_id && router.push(`/usuario/${item.user_id}`)}
        >
<Image
  source={{
    uri: item.avatar ?? `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(item.autor || "Estudiante")}`,
  }}
  style={styles.avatar}
/>
          <View>
            <Text style={[styles.tituloPost, { color: palette.text }]}>
              {item.titulo}
            </Text>

            <View style={styles.metaRow}>
              <Text style={[styles.autor, { color: palette.textMuted }]}>
                {item.autor}
              </Text>

              <Text style={[styles.dot, { color: palette.textMuted }]}>•</Text>

              <View style={[styles.badge, { backgroundColor: palette.surfaceMuted }]}>
                <Text style={[styles.badgeText, { color: palette.primary }]}>
                  {item.categoria}
                </Text>
              </View>

              <Text style={[styles.dot, { color: palette.textMuted }]}>•</Text>

              <Text style={[styles.tiempo, { color: palette.textMuted }]}>
              {tiempoRelativo(item.creado)}
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {item.user_id && item.user_id === user?.id && (
          <View style={styles.actions}>
            <TouchableOpacity onPress={() => editarForo(item)}>
                <Ionicons
                name="create-outline"
                size={20}
                color={palette.textMuted}
              />
            </TouchableOpacity>

            <TouchableOpacity onPress={() => eliminarForo(item.id)}>
              <Ionicons
                name="trash-outline"
                size={20}
                color={palette.danger}
              />
            </TouchableOpacity>
          </View>
        )}
      </View>

      <Text style={[styles.descripcion, { color: palette.text }]}>
        {item.descripcion}
      </Text>

      <View style={styles.footer}>
<TouchableOpacity
  style={styles.footerItem}
  onPress={() => verRespuestas(item)}
>

  <Ionicons
    name="chatbubble-outline"
    size={22}
    color={palette.textMuted}
  />

  <Text style={[styles.footerText, { color: palette.textMuted }]}>
    {item.respuestas} respuestas
  </Text>

</TouchableOpacity>

        <TouchableOpacity
          style={styles.footerItem}
          onPress={() => darLike(item)}
          disabled={likedForumIds.has(String(item.id)) || likingForumIds.has(String(item.id))}
        >
          <Ionicons
            name={likedForumIds.has(String(item.id)) ? "thumbs-up" : "thumbs-up-outline"}
            size={22}
            color={palette.textMuted}
          />
          <Text style={[styles.footerText, { color: palette.textMuted }]}>
            {item.likes}
          </Text>
        </TouchableOpacity>

        {item.user_id && item.user_id !== user?.id && (
          <TouchableOpacity
            style={styles.footerItem}
            onPress={() => handleMensajeAutor(item.user_id)}
            disabled={mensajeBusy === item.user_id}
          >
            {mensajeBusy === item.user_id ? (
              <ActivityIndicator size="small" color={palette.textMuted} />
            ) : (
              <>
                <Ionicons name="paper-plane-outline" size={22} color={palette.textMuted} />
                <Text style={[styles.footerText, { color: palette.textMuted }]}>{mensajeAutorLabel(item.user_id)}</Text>
              </>
            )}
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  return (
      <View style={[styles.container, mainColumnCardStyle]}>
      <View style={styles.topBar}>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: palette.text }]}>Foros</Text>
          <Text style={[styles.pageSubtitle, { color: palette.textMuted }]}>Ideas, preguntas y conversaciones del campus.</Text>
        </View>

        <TouchableOpacity style={styles.botonCrear} onPress={() => setModalVisible(true)} accessibilityRole="button" accessibilityLabel="Crear foro">
          <Ionicons
            name="add"
            size={20}
            color={UniLifeTheme.brand.onPrimary}
          />
          <Text style={styles.textoCrear}>
            Crear Foro
          </Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.searchContainer, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Ionicons
          name="search-outline"
          size={20}
          color={UniLifeTheme.swatches.hex_94a3b8}
        />

        <TextInput
          placeholder="Buscar en Foros..."
          placeholderTextColor={palette.textMuted}
          value={busqueda}
          onChangeText={setBusqueda}
          style={[styles.input, { color: palette.text }]}
        />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categorias} contentContainerStyle={styles.categoryContent}>
        {categorias.map((cat) => {
          const active = categoria === cat;
          return (
          <TouchableOpacity
            key={cat}
            onPress={() => setCategoria(cat)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={[styles.categoriaBtn, { backgroundColor: active ? palette.primary : palette.chip, borderColor: active ? palette.primary : palette.chipBorder }]}
          >
            <Text
              style={[styles.categoriaTexto, { color: active ? palette.onPrimary : palette.text }]}
            >
              {cat}
            </Text>
          </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={[styles.filtroInteresesLabel, { color: palette.textMuted }]}>Filtrar por intereses del autor</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.interesesFiltroRow} contentContainerStyle={styles.categoryContent}>
        {INTERESES.map((interes) => {
          const activo = interesesFiltro.includes(interes);
          return (
            <TouchableOpacity
              key={interes}
              onPress={() => toggleInteresFiltro(interes)}
              accessibilityRole="button"
              accessibilityState={{ selected: activo }}
              style={[styles.categoriaBtn, { backgroundColor: activo ? palette.primary : palette.chip, borderColor: activo ? palette.primary : palette.chipBorder }]}
            >
              <Text style={[styles.categoriaTexto, { color: activo ? palette.onPrimary : palette.text }]}>
                {interes}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

{fetching ? (
  <View style={styles.loadingContainer}>
    <ActivityIndicator size="large" color={UniLifeTheme.swatches.hex_324f40} />
  </View>
) : (
  <>
    <FlatList
      data={filtrados}
      keyExtractor={(item) => item.id}
      renderItem={renderPost}
        contentContainerStyle={styles.postsContent}
      showsVerticalScrollIndicator={false}
      ListFooterComponent={<PageFooter />}
        ListEmptyComponent={<View style={[styles.noPosts, { backgroundColor: palette.surface, borderColor: palette.border }]}><Ionicons name="chatbubbles-outline" size={42} color={UniLifeTheme.brand.secondary} /><Text style={[styles.noPostsTitle, { color: palette.text }]}>Aún no hay conversaciones</Text><Text style={[styles.noPostsText, { color: palette.textMuted }]}>Prueba otro filtro o crea el primer foro de esta categoría.</Text></View>}
    />

   <Modal
      visible={modalVisible}
      animationType="fade"
      transparent
      onRequestClose={() => setModalVisible(false)}
    >
  <Pressable
    style={styles.modalOverlay}
    onPress={() => setModalVisible(false)}
  >
    <Pressable
      style={styles.modalContainer}
      onPress={(e) => e.stopPropagation()}
    >
      <Text style={styles.modalTitle}>
        {modoEdicion ? "Editar Foro" : "Crear Foro"}
      </Text>

      <TextInput
        placeholder="Título"
        value={titulo}
        onChangeText={setTitulo}
        style={styles.modalInput}
      />

      <TextInput
        placeholder="Descripción"
        value={descripcion}
        onChangeText={setDescripcion}
        multiline
        style={styles.modalDescription}
      />

      <Text style={styles.categoriaTitulo}>
        Categoría
      </Text>

      <View style={styles.categoriaSelector}>
        {categorias
          .filter((cat) => cat !== "Todos")
          .map((cat) => (
            <TouchableOpacity
              key={cat}
              onPress={() => setCategoriaNueva(cat)}
              style={[
                styles.categoriaModal,
                categoriaNueva === cat &&
                  styles.categoriaModalActiva,
              ]}
            >
              <Text
                style={[
                  styles.categoriaModalTexto,
                  categoriaNueva === cat &&
                    styles.categoriaModalTextoActivo,
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          ))}
      </View>

      <View style={styles.modalButtons}>
        <TouchableOpacity
          style={styles.cancelarBtn}
          onPress={() => setModalVisible(false)}
        >
          <Text style={styles.cancelarTexto}>
            Cancelar
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.guardarBtn}
          onPress={modoEdicion ? actualizarForo : crearForo}        
          >
          <Ionicons
            name="checkmark"
            size={18}
            color={UniLifeTheme.brand.onPrimary}
          />
<Text style={styles.guardarTexto}>
  {modoEdicion ? "Actualizar" : "Guardar"}
</Text>
        </TouchableOpacity>
      </View>
    </Pressable>
  </Pressable>
</Modal>

<Modal
  visible={modalRespuestas}
  animationType="slide"
  transparent
  onRequestClose={() => setModalRespuestas(false)}
>
  <View style={styles.modalOverlay}>

    <View style={styles.modalContainer}>

      <Text style={styles.modalTitle}>
        Respuestas
      </Text>


      <FlatList
        data={respuestas}
        keyExtractor={(item)=>item.id.toString()}
        style={{maxHeight:250}}
        renderItem={({item})=>(
          <View
            style={{
              backgroundColor:UniLifeTheme.swatches.hex_f1f5f9,
              padding:10,
              borderRadius:10,
              marginBottom:10
            }}
          >

            <Text
              style={{
                fontWeight:"700",
                color:UniLifeTheme.swatches.hex_334155
              }}
            >
              {item.autor}
            </Text>


            <Text>
              {item.mensaje}
            </Text>


            <Text
              style={{
                fontSize:12,
                color:UniLifeTheme.swatches.hex_64748b
              }}
            >
              {new Date(item.creado)
              .toLocaleDateString()}
            </Text>


          </View>
        )}
      />


      <TextInput
        placeholder="Escribe una respuesta..."
        value={nuevaRespuesta}
        onChangeText={setNuevaRespuesta}
        multiline
        style={styles.modalDescription}
      />


      <View style={styles.modalButtons}>


        <TouchableOpacity
          style={styles.cancelarBtn}
          onPress={()=>setModalRespuestas(false)}
        >

          <Text style={styles.cancelarTexto}>
            Cerrar
          </Text>

        </TouchableOpacity>



        <TouchableOpacity
          style={styles.guardarBtn}
          onPress={agregarRespuesta}
        >

          <Ionicons
            name="send"
            size={18}
            color={UniLifeTheme.brand.onPrimary}
          />

          <Text style={styles.guardarTexto}>
            Responder
          </Text>

        </TouchableOpacity>


      </View>


    </View>

  </View>

</Modal>
  </>
)}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
    paddingHorizontal: UniLifeTheme.space.x4,
    paddingTop: 16,
    width: "100%",
    maxWidth: UniLifeTheme.layout.desktopContentWidth,
    alignSelf: "center",
  },

  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: UniLifeTheme.space.x4,
    gap: 12,
  },
  titleBlock: { flex: 1, minWidth: 0 },
  pageSubtitle: { color: UniLifeTheme.light.textMuted, fontSize: 13, lineHeight: 19, marginTop: 5 },

  title: {
    fontSize: UniLifeTheme.type.title,
    lineHeight: 36,
    fontWeight: "700",
    color: UniLifeTheme.light.text,
  },

  botonCrear: {
    backgroundColor: UniLifeTheme.brand.primary,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: UniLifeTheme.radius.pill,
  },

  textoCrear: {
    color: UniLifeTheme.brand.onPrimary,
    fontWeight: "600",
    marginLeft: 5,
  },

  searchContainer: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.pill,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
  },

  input: {
    flex: 1,
    height: 48,
    marginLeft: 10,
  },

  categorias: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 16,
  },
  categoryContent: { flexDirection: "row", gap: 8, paddingRight: 16 },

  categoriaBtn: {
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    borderRadius: UniLifeTheme.radius.pill,
    paddingHorizontal: 15,
    minHeight: 44,
    paddingVertical: 9,
    backgroundColor: UniLifeTheme.light.surface,
  },

  filtroInteresesLabel: {
    color: UniLifeTheme.swatches.hex_64748b,
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
    marginBottom: 9,
  },

  interesesFiltroRow: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 18,
  },

  modalOverlay: {
  flex: 1,
  backgroundColor: UniLifeTheme.swatches.rgba_rgba_0_0_0_0_45,
  justifyContent: "center",
  alignItems: "center",
},

modalContainer: {
  width: "82%",
  backgroundColor: UniLifeTheme.swatches.hex_fff,
  borderRadius: 18,
  padding: 20,
},

modalTitle: {
  fontSize: 22,
  fontWeight: "700",
  textAlign: "center",
  marginBottom: 20,
  color: UniLifeTheme.swatches.hex_334155,
},

modalInput: {
  borderWidth: 1,
  borderColor: UniLifeTheme.swatches.hex_e2e8f0,
  borderRadius: 10,
  padding: 12,
  marginBottom: 12,
},

modalDescription: {
  borderWidth: 1,
  borderColor: UniLifeTheme.swatches.hex_e2e8f0,
  borderRadius: 10,
  padding: 12,
  height: 90,
  textAlignVertical: "top",
},

categoriaTitulo: {
  marginTop: 15,
  marginBottom: 10,
  fontWeight: "600",
  color: UniLifeTheme.swatches.hex_475569,
},

categoriaSelector: {
  flexDirection: "row",
  flexWrap: "wrap",
  marginBottom: 20,
},

categoriaModal: {
  borderWidth: 1,
  borderColor: UniLifeTheme.swatches.hex_d1d5db,
  borderRadius: 20,
  paddingHorizontal: 14,
  paddingVertical: 8,
  marginRight: 8,
  marginBottom: 8,
  backgroundColor: UniLifeTheme.swatches.hex_f8fafc,
},

categoriaModalActiva: {
  backgroundColor: UniLifeTheme.brand.primary,
  borderColor: UniLifeTheme.brand.primary,
},

categoriaModalTexto: {
  color: UniLifeTheme.swatches.hex_64748b,
  fontWeight: "600",
},

categoriaModalTextoActivo: {
  color: UniLifeTheme.swatches.hex_fff,
},

modalButtons: {
  flexDirection: "row",
  justifyContent: "space-between",
  marginTop: 5,
},

cancelarBtn: {
  flex: 1,
  marginRight: 8,
  borderWidth: 1,
  borderColor: UniLifeTheme.swatches.hex_cbd5e1,
  borderRadius: 10,
  paddingVertical: 12,
  alignItems: "center",
},

cancelarTexto: {
  fontWeight: "600",
  color: UniLifeTheme.swatches.hex_475569,
},

guardarBtn: {
  flex: 1,
  marginLeft: 8,
  backgroundColor: UniLifeTheme.brand.primary,
  borderRadius: UniLifeTheme.radius.pill,
  minHeight: 44,
  paddingVertical: 12,
  justifyContent: "center",
  alignItems: "center",
  flexDirection: "row",
},

guardarTexto: {
  color: UniLifeTheme.brand.onPrimary,
  fontWeight: "700",
  marginLeft: 5,
},

  categoriaActiva: {
    backgroundColor: UniLifeTheme.brand.primary,
    borderColor: UniLifeTheme.brand.primary,
  },

  categoriaTexto: {
    fontWeight: "600",
  },

  categoriaTextoActiva: {
    color: UniLifeTheme.brand.onPrimary,
  },

  postsContent: { paddingBottom: 32, gap: 16 },
  postCard: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: 18,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    ...UniLifeTheme.shadow.card,
  },
  noPosts: { minHeight: 220, alignItems: "center", justifyContent: "center", backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, borderWidth: 1, padding: 28, gap: 10 },
  noPostsTitle: { textAlign: "center", fontSize: 17, lineHeight: 24, fontWeight: "600" },
  noPostsText: { textAlign: "center", fontSize: 14, lineHeight: 21, maxWidth: 300 },

  headerPost: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },

  userInfo: {
    flexDirection: "row",
    flex: 1,
    alignItems: "center",
    minWidth: 0,
  },

  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: UniLifeTheme.brand.secondary,
    marginRight: 11,
  },

  tituloPost: {
    fontWeight: "600",
    fontSize: 17,
    lineHeight: 23,
    color: UniLifeTheme.light.text,
    flexWrap: "wrap",
    flexShrink: 1,
  },

  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 5,
    flexWrap: "wrap",
  },

  autor: {
    color: UniLifeTheme.swatches.hex_64748b,
  },

  tiempo: {
    color: UniLifeTheme.swatches.hex_64748b,
  },

  dot: {
    marginHorizontal: 5,
    color: UniLifeTheme.swatches.hex_64748b,
  },

  badge: {
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },

  badgeText: {
    color: UniLifeTheme.brand.primaryDark,
    fontSize: 12,
    fontWeight: "600",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },

  actions: {
    flexDirection: "row",
    gap: 10,
  },

  descripcion: {
    marginTop: 16,
    fontSize: 15,
    color: UniLifeTheme.light.text,
    lineHeight: 22,
  },

  footer: {
    flexDirection: "row",
    marginTop: 12,
    gap: 12,
    flexWrap: "wrap",
  },

  footerItem: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 44,
    gap: 6,
  },

  footerText: {
    marginLeft: 5,
    color: UniLifeTheme.swatches.hex_64748b,
  },
});
