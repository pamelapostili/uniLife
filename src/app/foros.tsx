import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import PageFooter from "../components/PageFooter";
import { useMainColumnCardStyle } from "../components/pageCard";
import { UniLifeTheme } from "../constants/theme";

import { INTERESES } from "../lib/intereses";
import {
  fetchRequestInfoBulk,
  RequestInfo,
  sendMessageRequest,
} from "../lib/messageRequests";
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

const LUGARES_CAMPUS = [
  "Sin ubicación",
  "Biblioteca Central",
  "Cafetería Principal",
  "Edificio K5 (TI)",
  "Explanada / Plaza",
  "Canchas Deportivas",
  "Auditorio",
];

const REACCIONES_UNI = [
  { id: "sirve", emoji: "💡", label: "Me sirve" },
  { id: "voy", emoji: "🙋", label: "Voy" },
  { id: "apoyo", emoji: "🫡", label: "Apoyo" },
];

interface OpcionEncuesta {
  id: string;
  texto: string;
  votos: number;
}

function tiempoRelativo(value: string) {
  const minutes = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 60_000),
  );
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} d`;
}

// Formatea el correo institucional para mostrar un nombre limpio en lugar del correo completo
function formatearAutor(autor?: string, esAnonimo?: boolean) {
  if (esAnonimo || autor === "Estudiante Anónimo") {
    return "Estudiante Anónimo • UTP";
  }
  if (!autor) return "Estudiante";
  if (autor.includes("@")) {
    const alias = autor.split("@")[0];
    return `@${alias}`;
  }
  return autor;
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
  const [soloResueltos, setSoloResueltos] = useState(false);

  const [authorInterests, setAuthorInterests] = useState<
    Record<string, string[]>
  >({});
  const [requestInfoMap, setRequestInfoMap] = useState<
    Record<string, RequestInfo>
  >({});
  const [mensajeBusy, setMensajeBusy] = useState<string | null>(null);

  const [foros, setForos] = useState<any[]>([]);
  const [likedForumIds, setLikedForumIds] = useState<Set<string>>(new Set());
  const [likingForumIds, setLikingForumIds] = useState<Set<string>>(new Set());

  // Estados locales para reacciones rápidas y votos de encuesta en sesión
  const [reaccionesUsuario, setReaccionesUsuario] = useState<
    Record<string, string>
  >({});
  const [votosEncuestaUsuario, setVotosEncuestaUsuario] = useState<
    Record<string, string>
  >({});

  // Estados del Modal Crear / Editar
  const [titulo, setTitulo] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [categoriaNueva, setCategoriaNueva] = useState("Eventos");
  const [ubicacionNueva, setUbicacionNueva] = useState("Sin ubicación");
  const [esAnonimoNuevo, setEsAnonimoNuevo] = useState(false);
  const [usarEncuesta, setUsarEncuesta] = useState(false);
  const [opcionesEncuestaInput, setOpcionesEncuestaInput] = useState<string[]>([
    "",
    "",
  ]);

  // Estados de UniBot IA
  const [resumenesIA, setResumenesIA] = useState<Record<string, string>>({});
  const [cargandoIAId, setCargandoIAId] = useState<string | null>(null);
  const [alertaIA, setAlertaIA] = useState<string | null>(null);
  const [mensajeOptimizacionIA, setMensajeOptimizacionIA] = useState<
    string | null
  >(null);

  const [modalVisible, setModalVisible] = useState(false);
  const [modoEdicion, setModoEdicion] = useState(false);
  const [foroEditando, setForoEditando] = useState<any>(null);

  // Estados del Modal de Respuestas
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
        .in(
          "foro_id",
          data.map((foro: any) => foro.id),
        );
      setLikedForumIds(
        new Set((likes ?? []).map((like: any) => String(like.foro_id))),
      );
    } else {
      setLikedForumIds(new Set());
    }

    const authorIds = Array.from(
      new Set(
        (data ?? []).map((f: any) => f.user_id).filter((id: any) => !!id),
      ),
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

  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel("foros-realtime")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "foros" },
        () => cargarForos(),
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [user]);

  useEffect(() => {
    if (!modalRespuestas || !foroSeleccionado) return;

    const channel = supabase
      .channel(`respuestas-${foroSeleccionado.id}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "respuestas",
          filter: `foro_id=eq.${foroSeleccionado.id}`,
        },
        () => {
          void verRespuestas(foroSeleccionado);
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [modalRespuestas, foroSeleccionado]);

  // Top 3 tendencias del campus (foros con más actividad)
  const tendencias = useMemo(() => {
    return [...foros]
      .sort(
        (a, b) =>
          (b.respuestas ?? 0) +
          (b.likes ?? 0) -
          ((a.respuestas ?? 0) + (a.likes ?? 0)),
      )
      .slice(0, 3);
  }, [foros]);

  // --- FUNCIONES DE UNIBOT IA ---

  // 1. Detector en tiempo real de temas repetidos y datos sensibles
  const analizarBorradorIA = (texto: string) => {
    setTitulo(texto);
    const limpio = texto.trim();
    if (limpio.length < 4) {
      setAlertaIA(null);
      return;
    }

    const similar = foros.find(
      (f) =>
        f.id !== foroEditando?.id &&
        f.titulo?.toLowerCase().includes(limpio.toLowerCase()),
    );

    if (similar) {
      setAlertaIA(
        `🤖 UniBot IA: Ya existe un foro activo parecido: "${similar.titulo}"`,
      );
    } else if (/\b\d{10}\b/.test(limpio)) {
      setAlertaIA(
        "⚠️ Guardia IA: Detectamos un número de 10 dígitos. Evita publicar teléfonos si vas en modo anónimo.",
      );
    } else {
      setAlertaIA(null);
    }
  };

  // 2. Redactor y auto-etiquetador inteligente de campus
  const optimizarTextoConIA = () => {
    const base = (descripcion || titulo).trim();
    if (!base) {
      setMensajeOptimizacionIA(
        "✍️ Escribe al menos una idea breve en título o descripción para mejorarla con IA.",
      );
      return;
    }

    const lower = base.toLowerCase();
    const cambiosDetectados: string[] = [];

    // Detectar lugar en el campus
    const mapaLugares: { palabras: string[]; destino: string }[] = [
      { palabras: ["biblioteca", "biblio"], destino: "Biblioteca Central" },
      {
        palabras: ["cafetería", "cafeteria", "cafe", "comer"],
        destino: "Cafetería Principal",
      },
      {
        palabras: ["k5", "ti", "laboratorio", "sistemas"],
        destino: "Edificio K5 (TI)",
      },
      { palabras: ["explanada", "plaza"], destino: "Explanada / Plaza" },
      {
        palabras: ["cancha", "fut", "basquet", "deporte"],
        destino: "Canchas Deportivas",
      },
      { palabras: ["auditorio", "conferencia"], destino: "Auditorio" },
    ];

    const matchLugar = mapaLugares.find((item) =>
      item.palabras.some((p) => lower.includes(p)),
    );
    if (matchLugar) {
      setUbicacionNueva(matchLugar.destino);
      cambiosDetectados.push(`📍 ${matchLugar.destino}`);
    }

    // Detectar categoría
    if (
      lower.includes("posada") ||
      lower.includes("fiesta") ||
      lower.includes("evento") ||
      lower.includes("torneo")
    ) {
      setCategoriaNueva("Eventos");
      cambiosDetectados.push("🏷️ Eventos");
    } else if (
      lower.includes("equipo") ||
      lower.includes("reunión") ||
      lower.includes("reunion") ||
      lower.includes("proyecto")
    ) {
      setCategoriaNueva("Reuniones");
      cambiosDetectados.push("🏷️ Reuniones");
    } else if (
      lower.includes("ayuda") ||
      lower.includes("preste") ||
      lower.includes("urgente") ||
      lower.includes("cargador")
    ) {
      setCategoriaNueva("Ayuda");
      cambiosDetectados.push("🏷️ Ayuda");
    } else if (lower.includes("?")) {
      setCategoriaNueva("Preguntas");
      cambiosDetectados.push("🏷️ Preguntas");
    }

    // Pulir redacción y autocompletar título si falta
    const capitalizado = base.charAt(0).toUpperCase() + base.slice(1);
    if (!titulo.trim()) {
      const tituloSugerido =
        capitalizado.length > 44
          ? `${capitalizado.slice(0, 44).trim()}...`
          : capitalizado;
      setTitulo(tituloSugerido);
    }

    const textoPulido = `${capitalizado}${capitalizado.endsWith(".") || capitalizado.endsWith("?") ? "" : "."}\n\n📌 ¿Alguien del campus disponible para apoyar o sumarse?`;
    setDescripcion(textoPulido);

    setMensajeOptimizacionIA(
      cambiosDetectados.length > 0
        ? `✨ IA aplicó: ${cambiosDetectados.join(" • ")}`
        : "✨ Redacción mejorada y estructurada por UniBot IA.",
    );
  };

  // 3. Resumidor automático del hilo de respuestas
  const generarResumenIA = (
    foroId: string,
    tituloForo: string,
    listaRespuestas: any[],
  ) => {
    const key = String(foroId);
    setCargandoIAId(key);

    setTimeout(() => {
      if (!listaRespuestas || listaRespuestas.length === 0) {
        setResumenesIA((prev) => ({
          ...prev,
          [key]:
            "🤖 UniBot IA: Este hilo aún no tiene respuestas. ¡Sé el primero en aportar!",
        }));
        setCargandoIAId(null);
        return;
      }

      const solucion = listaRespuestas.find((r) => r.es_solucion);
      const total = listaRespuestas.length;
      const todoElTexto = listaRespuestas.map((r) => r.mensaje || "").join(" ");

      const mencionaHora = todoElTexto.match(
        /\b([0-1]?[0-9]|2[0-3]):[0-5][0-9]\b|\b\d{1,2}\s?(am|pm|hrs)\b/i,
      )?.[0];
      const mencionaLugar = [
        "Biblioteca",
        "Cafetería",
        "K5",
        "Canchas",
        "Explanada",
        "Auditorio",
      ].find((l) => todoElTexto.toLowerCase().includes(l.toLowerCase()));

      const resumen = [
        `📊 Análisis IA de ${total} respuesta${total > 1 ? "s" : ""} en "${tituloForo}":`,
        solucion
          ? `✅ Solución verificada: "${solucion.mensaje.slice(0, 95)}${solucion.mensaje.length > 95 ? "..." : ""}"`
          : `💬 Aporte principal: "${listaRespuestas[0].mensaje.slice(0, 95)}${listaRespuestas[0].mensaje.length > 95 ? "..." : ""}"`,
        mencionaLugar || mencionaHora
          ? `📍 Datos clave detectados: ${[mencionaLugar, mencionaHora].filter(Boolean).join(" • ")}`
          : "💡 Tip IA: Marca la mejor respuesta como solución para destacarla arriba.",
      ].join("\n");

      setResumenesIA((prev) => ({ ...prev, [key]: resumen }));
      setCargandoIAId(null);
    }, 450);
  };

  // --- FIN FUNCIONES IA ---

  function toggleInteresFiltro(interes: string) {
    setInteresesFiltro((prev) =>
      prev.includes(interes)
        ? prev.filter((i) => i !== interes)
        : [...prev, interes],
    );
  }

  async function handleMensajeAutor(authorId: string) {
    if (!user) return;
    const info = requestInfoMap[authorId] ?? {};

    const accepted =
      info.mine?.status === "accepted" || info.theirs?.status === "accepted";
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
        [authorId]: {
          ...prev[authorId],
          mine: { status: "pending", chat_id: null },
        },
      }));
    }
    setMensajeBusy(null);
  }

  function mensajeAutorLabel(authorId: string) {
    const info = requestInfoMap[authorId] ?? {};
    if (info.mine?.status === "accepted" || info.theirs?.status === "accepted")
      return "Chatear";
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
    setUbicacionNueva(foro.ubicacion_campus || "Sin ubicación");
    setEsAnonimoNuevo(Boolean(foro.es_anonimo));
    setAlertaIA(null);
    setMensajeOptimizacionIA(null);

    if (
      Array.isArray(foro.encuesta_opciones) &&
      foro.encuesta_opciones.length > 0
    ) {
      setUsarEncuesta(true);
      setOpcionesEncuestaInput(
        foro.encuesta_opciones.map((o: OpcionEncuesta) => o.texto),
      );
    } else {
      setUsarEncuesta(false);
      setOpcionesEncuestaInput(["", ""]);
    }

    setModalVisible(true);
  };

  const eliminarForo = async (id: number) => {
    const { error } = await supabase.from("foros").delete().eq("id", id);

    if (error) {
      alert(error.message);
      return;
    }

    alert("Foro eliminado");
    cargarForos();
  };

  const verRespuestas = async (foro: any) => {
    setForoSeleccionado(foro);

    const { data, error } = await supabase
      .from("respuestas")
      .select("*")
      .eq("foro_id", foro.id)
      .order("creado", { ascending: false });

    if (error) {
      alert(error.message);
      return;
    }

    // Ordenar poniendo primero la respuesta marcada como solución verificada
    const ordenadas = (data ?? []).sort((a: any, b: any) => {
      if (a.es_solucion && !b.es_solucion) return -1;
      if (!a.es_solucion && b.es_solucion) return 1;
      return 0;
    });

    setRespuestas(ordenadas);
    setModalRespuestas(true);
  };

  const marcarSolucion = async (respuesta: any) => {
    if (!foroSeleccionado || foroSeleccionado.user_id !== user?.id) return;

    const nuevoEstado = !respuesta.es_solucion;

    setRespuestas((prev) =>
      prev.map((r) => ({
        ...r,
        es_solucion: r.id === respuesta.id ? nuevoEstado : false,
      })),
    );

    const { error } = await supabase
      .from("respuestas")
      .update({ es_solucion: nuevoEstado })
      .eq("id", respuesta.id);

    if (error) {
      console.warn("[respuestas.solucion]", error.message);
    }
  };

  const agregarRespuesta = async () => {
    if (!nuevaRespuesta.trim()) return;

    if (!user) {
      alert("Inicia sesión");
      return;
    }

    const { error } = await supabase.from("respuestas").insert({
      foro_id: foroSeleccionado.id,
      user_id: user.id,
      autor: user.email,
      mensaje: nuevaRespuesta.trim(),
    });

    if (error) {
      alert(error.message);
      return;
    }

    await supabase
      .from("foros")
      .update({
        respuestas: (foroSeleccionado.respuestas ?? 0) + 1,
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

    const { error } = await supabase.from("likes_foros").insert({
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
        likes: (foro.likes ?? 0) + 1,
      })
      .eq("id", foro.id);

    cargarForos();
    setLikingForumIds((prev) => {
      const next = new Set(prev);
      next.delete(foroId);
      return next;
    });
  };

  const votarEnEncuesta = async (foro: any, opcionId: string) => {
    const foroKey = String(foro.id);
    if (votosEncuestaUsuario[foroKey]) return;

    const opcionesActuales: OpcionEncuesta[] = Array.isArray(
      foro.encuesta_opciones,
    )
      ? foro.encuesta_opciones
      : [];

    const actualizadas = opcionesActuales.map((op) =>
      op.id === opcionId ? { ...op, votos: (op.votos ?? 0) + 1 } : op,
    );

    setVotosEncuestaUsuario((prev) => ({ ...prev, [foroKey]: opcionId }));
    setForos((prev) =>
      prev.map((item) =>
        item.id === foro.id
          ? { ...item, encuesta_opciones: actualizadas }
          : item,
      ),
    );

    await supabase
      .from("foros")
      .update({ encuesta_opciones: actualizadas })
      .eq("id", foro.id);
  };

  const construirEncuestaPayload = (): OpcionEncuesta[] => {
    if (!usarEncuesta) return [];
    return opcionesEncuestaInput
      .map((txt) => txt.trim())
      .filter((txt) => txt.length > 0)
      .map((txt, idx) => ({
        id: `opt-${idx + 1}`,
        texto: txt,
        votos: 0,
      }));
  };

  const actualizarForo = async () => {
    if (!foroEditando) return;

    const autorFinal = esAnonimoNuevo
      ? "Estudiante Anónimo"
      : user?.email || foroEditando.autor;

    const payloadActualizado: any = {
      autor: autorFinal,
      titulo: titulo.trim(),
      descripcion: descripcion.trim(),
      categoria: categoriaNueva,
      ubicacion_campus:
        ubicacionNueva === "Sin ubicación" ? null : ubicacionNueva,
      es_anonimo: esAnonimoNuevo,
      encuesta_opciones: construirEncuestaPayload(),
    };

    let { error } = await supabase
      .from("foros")
      .update(payloadActualizado)
      .eq("id", foroEditando.id);

    if (error && error.message?.includes("column")) {
      const fallback = await supabase
        .from("foros")
        .update({
          autor: autorFinal,
          titulo: titulo.trim(),
          descripcion: descripcion.trim(),
          categoria: categoriaNueva,
        })
        .eq("id", foroEditando.id);
      error = fallback.error;
    }

    if (error) {
      console.error("[foros.update]", error.message);
      alert(error.message);
      return;
    }

    alert("Foro actualizado");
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
    setUbicacionNueva("Sin ubicación");
    setEsAnonimoNuevo(false);
    setUsarEncuesta(false);
    setOpcionesEncuestaInput(["", ""]);
    setAlertaIA(null);
    setMensajeOptimizacionIA(null);
  };

  const crearForo = async () => {
    if (!titulo.trim() || !descripcion.trim()) {
      alert("Completa título y descripción");
      return;
    }

    if (!user) {
      alert("Debes iniciar sesión");
      return;
    }

    const encuestaPayload = construirEncuestaPayload();
    const autorFinal = esAnonimoNuevo ? "Estudiante Anónimo" : user.email;

    const nuevoForo: any = {
      autor: autorFinal,
      user_id: user.id,
      titulo: titulo.trim(),
      descripcion: descripcion.trim(),
      categoria: categoriaNueva,
      likes: 0,
      respuestas: 0,
      ubicacion_campus:
        ubicacionNueva === "Sin ubicación" ? null : ubicacionNueva,
      es_anonimo: esAnonimoNuevo,
      encuesta_opciones: encuestaPayload,
    };

    let { error } = await supabase.from("foros").insert(nuevoForo);

    if (error && error.message?.includes("column")) {
      const fallback = await supabase.from("foros").insert({
        autor: autorFinal,
        user_id: user.id,
        titulo: titulo.trim(),
        descripcion: descripcion.trim(),
        categoria: categoriaNueva,
        likes: 0,
        respuestas: 0,
      });
      error = fallback.error;
    }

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
      foro.descripcion.toLowerCase().includes(busqueda.toLowerCase()) ||
      (foro.ubicacion_campus ?? "")
        .toLowerCase()
        .includes(busqueda.toLowerCase());

    const coincideCategoria =
      categoria === "Todos" || foro.categoria === categoria;

    const interesesAutor = foro.user_id
      ? (authorInterests[foro.user_id] ?? [])
      : [];
    const coincideIntereses =
      interesesFiltro.length === 0 ||
      interesesAutor.some((i) => interesesFiltro.includes(i));

    const coincideUbicacion = !soloResueltos || Boolean(foro.ubicacion_campus);

    return (
      coincideTexto &&
      coincideCategoria &&
      coincideIntereses &&
      coincideUbicacion
    );
  });

  const renderPost = ({ item }: any) => {
    const esAnonimo =
      Boolean(item.es_anonimo) || item.autor === "Estudiante Anónimo";
    const opcionesEncuesta: OpcionEncuesta[] = Array.isArray(
      item.encuesta_opciones,
    )
      ? item.encuesta_opciones
      : [];
    const totalVotosEncuesta = opcionesEncuesta.reduce(
      (acc, o) => acc + (o.votos ?? 0),
      0,
    );
    const opcionVotada = votosEncuestaUsuario[String(item.id)];
    const reaccionActiva = reaccionesUsuario[String(item.id)];

    return (
      <View
        style={[
          styles.postCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <View style={styles.headerPost}>
          <TouchableOpacity
            style={styles.userInfo}
            disabled={!item.user_id || esAnonimo}
            onPress={() =>
              item.user_id &&
              !esAnonimo &&
              router.push(`/usuario/${item.user_id}`)
            }
          >
            {esAnonimo ? (
              <View
                style={[
                  styles.avatarAnonimo,
                  { backgroundColor: palette.primary },
                ]}
              >
                <Ionicons name="eye-off-outline" size={22} color="#fff" />
              </View>
            ) : (
              <Image
                source={{
                  uri:
                    item.avatar ??
                    `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(
                      item.autor || "Estudiante",
                    )}`,
                }}
                style={styles.avatar}
              />
            )}

            <View style={{ flex: 1 }}>
              <Text style={[styles.tituloPost, { color: palette.text }]}>
                {item.titulo}
              </Text>

              <View style={styles.metaRow}>
                <Text style={[styles.autor, { color: palette.textMuted }]}>
                  {formatearAutor(item.autor, esAnonimo)}
                </Text>

                <Text style={[styles.dot, { color: palette.textMuted }]}>
                  •
                </Text>

                <View
                  style={[
                    styles.badge,
                    { backgroundColor: palette.surfaceMuted },
                  ]}
                >
                  <Text style={[styles.badgeText, { color: palette.primary }]}>
                    {item.categoria}
                  </Text>
                </View>

                <Text style={[styles.dot, { color: palette.textMuted }]}>
                  •
                </Text>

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

        {/* Píldora de Ubicación en el Campus conectada al Mapa */}
        {item.ubicacion_campus && (
          <TouchableOpacity
            style={styles.ubicacionChip}
            onPress={() => router.push("/cercanos")}
          >
            <Ionicons
              name="location"
              size={15}
              color={UniLifeTheme.brand.primary}
            />
            <Text style={styles.ubicacionChipTexto}>
              {item.ubicacion_campus} • Ver en mapa
            </Text>
            <Ionicons
              name="arrow-forward"
              size={14}
              color={UniLifeTheme.brand.primary}
            />
          </TouchableOpacity>
        )}

        {/* Encuesta interactiva dentro del foro */}
        {opcionesEncuesta.length > 0 && (
          <View style={[styles.encuestaBox, { borderColor: palette.border }]}>
            <View style={styles.encuestaHeader}>
              <Ionicons name="stats-chart" size={14} color={palette.primary} />
              <Text
                style={[styles.encuestaTitulo, { color: palette.textMuted }]}
              >
                Encuesta rápida • {totalVotosEncuesta}{" "}
                {totalVotosEncuesta === 1 ? "voto" : "votos"}
              </Text>
            </View>

            {opcionesEncuesta.map((opcion) => {
              const porcentaje =
                totalVotosEncuesta > 0
                  ? Math.round(((opcion.votos ?? 0) / totalVotosEncuesta) * 100)
                  : 0;
              const seleccionada = opcionVotada === opcion.id;

              return (
                <TouchableOpacity
                  key={opcion.id}
                  style={[
                    styles.opcionEncuestaBtn,
                    {
                      borderColor: seleccionada
                        ? UniLifeTheme.brand.primary
                        : palette.border,
                    },
                  ]}
                  onPress={() => votarEnEncuesta(item, opcion.id)}
                >
                  <View
                    style={[
                      styles.barraProgresoEncuesta,
                      {
                        width: `${porcentaje}%`,
                        backgroundColor: seleccionada
                          ? "rgba(50, 79, 64, 0.22)"
                          : "rgba(50, 79, 64, 0.10)",
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.opcionEncuestaTexto,
                      { color: palette.text },
                    ]}
                  >
                    {opcion.texto} {seleccionada ? "✓" : ""}
                  </Text>
                  <Text
                    style={[
                      styles.opcionEncuestaPct,
                      { color: palette.primary },
                    ]}
                  >
                    {porcentaje}%
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        {/* Reacciones rápidas universitarias */}
        <View style={styles.reaccionesRow}>
          {REACCIONES_UNI.map((reac) => {
            const activa = reaccionActiva === reac.id;
            return (
              <TouchableOpacity
                key={reac.id}
                style={[
                  styles.reaccionChip,
                  {
                    backgroundColor: activa
                      ? UniLifeTheme.swatches.hex_e8f0e9
                      : palette.surfaceMuted,
                    borderColor: activa
                      ? UniLifeTheme.brand.primary
                      : "transparent",
                  },
                ]}
                onPress={() =>
                  setReaccionesUsuario((prev) => ({
                    ...prev,
                    [String(item.id)]: activa ? "" : reac.id,
                  }))
                }
              >
                <Text
                  style={[styles.reaccionChipText, { color: palette.text }]}
                >
                  {reac.emoji} {reac.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.footerItem}
            onPress={() => verRespuestas(item)}
          >
            <Ionicons
              name="chatbubble-outline"
              size={20}
              color={palette.textMuted}
            />
            <Text style={[styles.footerText, { color: palette.textMuted }]}>
              {item.respuestas} respuestas
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.footerItem}
            onPress={() => darLike(item)}
            disabled={
              likedForumIds.has(String(item.id)) ||
              likingForumIds.has(String(item.id))
            }
          >
            <Ionicons
              name={
                likedForumIds.has(String(item.id))
                  ? "thumbs-up"
                  : "thumbs-up-outline"
              }
              size={20}
              color={
                likedForumIds.has(String(item.id))
                  ? UniLifeTheme.brand.primary
                  : palette.textMuted
              }
            />
            <Text style={[styles.footerText, { color: palette.textMuted }]}>
              {item.likes}
            </Text>
          </TouchableOpacity>

          {item.user_id && item.user_id !== user?.id && !esAnonimo && (
            <TouchableOpacity
              style={styles.footerItem}
              onPress={() => handleMensajeAutor(item.user_id)}
              disabled={mensajeBusy === item.user_id}
            >
              {mensajeBusy === item.user_id ? (
                <ActivityIndicator size="small" color={palette.textMuted} />
              ) : (
                <>
                  <Ionicons
                    name="paper-plane-outline"
                    size={20}
                    color={palette.textMuted}
                  />
                  <Text
                    style={[styles.footerText, { color: palette.textMuted }]}
                  >
                    {mensajeAutorLabel(item.user_id)}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    );
  };

  return (
    <View style={[styles.container, mainColumnCardStyle]}>
      <View style={styles.topBar}>
        <View style={styles.titleBlock}>
          <Text style={[styles.title, { color: palette.text }]}>Foros</Text>
          <Text style={[styles.pageSubtitle, { color: palette.textMuted }]}>
            Ideas, preguntas y conversaciones del campus.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.botonCrear}
          onPress={() => setModalVisible(true)}
          accessibilityRole="button"
          accessibilityLabel="Crear foro"
        >
          <Ionicons name="add" size={20} color={UniLifeTheme.brand.onPrimary} />
          <Text style={styles.textoCrear}>Crear Foro</Text>
        </TouchableOpacity>
      </View>

      {/* Radar de Tendencias del Campus */}
      {tendencias.length > 0 && (
        <View
          style={[
            styles.tendenciasBar,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.tendenciasHeader}>
            <Ionicons name="flame" size={16} color="#ea580c" />
            <Text style={[styles.tendenciasTitle, { color: palette.text }]}>
              Tendencias hoy en el campus:
            </Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {tendencias.map((t) => (
                <TouchableOpacity
                  key={t.id}
                  style={styles.tendenciaPill}
                  onPress={() => verRespuestas(t)}
                >
                  <Text style={styles.tendenciaPillText} numberOfLines={1}>
                    #{t.categoria} • {t.titulo}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        </View>
      )}

      <View
        style={[
          styles.searchContainer,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Ionicons
          name="search-outline"
          size={20}
          color={UniLifeTheme.swatches.hex_94a3b8}
        />

        <TextInput
          placeholder="Buscar por tema, palabra o edificio..."
          placeholderTextColor={palette.textMuted}
          value={busqueda}
          onChangeText={setBusqueda}
          style={[styles.input, { color: palette.text }]}
        />

        <TouchableOpacity
          style={[
            styles.filtroMapaBtn,
            soloResueltos && { backgroundColor: UniLifeTheme.brand.primary },
          ]}
          onPress={() => setSoloResueltos(!soloResueltos)}
        >
          <Ionicons
            name="location-outline"
            size={16}
            color={soloResueltos ? "#fff" : palette.textMuted}
          />
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: soloResueltos ? "#fff" : palette.textMuted,
            }}
          >
            En campus
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.categorias}
        contentContainerStyle={styles.categoryContent}
      >
        {categorias.map((cat) => {
          const active = categoria === cat;
          return (
            <TouchableOpacity
              key={cat}
              onPress={() => setCategoria(cat)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.categoriaBtn,
                {
                  backgroundColor: active ? palette.primary : palette.chip,
                  borderColor: active ? palette.primary : palette.chipBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.categoriaTexto,
                  { color: active ? palette.onPrimary : palette.text },
                ]}
              >
                {cat}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      <Text style={[styles.filtroInteresesLabel, { color: palette.textMuted }]}>
        Filtrar por intereses del autor
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.interesesFiltroRow}
        contentContainerStyle={styles.categoryContent}
      >
        {INTERESES.map((interes) => {
          const activo = interesesFiltro.includes(interes);
          return (
            <TouchableOpacity
              key={interes}
              onPress={() => toggleInteresFiltro(interes)}
              accessibilityRole="button"
              accessibilityState={{ selected: activo }}
              style={[
                styles.categoriaBtn,
                {
                  backgroundColor: activo ? palette.primary : palette.chip,
                  borderColor: activo ? palette.primary : palette.chipBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.categoriaTexto,
                  { color: activo ? palette.onPrimary : palette.text },
                ]}
              >
                {interes}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {fetching ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator
            size="large"
            color={UniLifeTheme.swatches.hex_324f40}
          />
        </View>
      ) : (
        <>
          <FlatList
            data={filtrados}
            keyExtractor={(item) => String(item.id)}
            renderItem={renderPost}
            contentContainerStyle={styles.postsContent}
            showsVerticalScrollIndicator={false}
            ListFooterComponent={<PageFooter />}
            ListEmptyComponent={
              <View
                style={[
                  styles.noPosts,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Ionicons
                  name="chatbubbles-outline"
                  size={42}
                  color={UniLifeTheme.brand.secondary}
                />
                <Text style={[styles.noPostsTitle, { color: palette.text }]}>
                  Aún no hay conversaciones
                </Text>
                <Text
                  style={[styles.noPostsText, { color: palette.textMuted }]}
                >
                  Prueba otro filtro o crea el primer foro de esta categoría.
                </Text>
              </View>
            }
          />

          {/* MODAL CREAR / EDITAR FORO CON UNIBOT IA */}
          <Modal
            visible={modalVisible}
            animationType="fade"
            transparent
            onRequestClose={cerrarModal}
          >
            <Pressable style={styles.modalOverlay} onPress={cerrarModal}>
              <Pressable
                style={styles.modalContainer}
                onPress={(e) => e.stopPropagation()}
              >
                <ScrollView showsVerticalScrollIndicator={false}>
                  <Text style={styles.modalTitle}>
                    {modoEdicion ? "Editar Foro" : "Crear Foro"}
                  </Text>

                  <TextInput
                    placeholder="Título del tema o pregunta"
                    value={titulo}
                    onChangeText={analizarBorradorIA}
                    style={styles.modalInput}
                  />

                  {alertaIA && (
                    <View style={styles.alertaIABox}>
                      <Text style={styles.alertaIAText}>{alertaIA}</Text>
                    </View>
                  )}

                  <TextInput
                    placeholder="Comparte detalles, dudas o punto de encuentro..."
                    value={descripcion}
                    onChangeText={setDescripcion}
                    multiline
                    style={styles.modalDescription}
                  />

                  {/* Asistente UniBot IA para mejorar redacción y etiquetar */}
                  <View style={styles.iaToolbar}>
                    <TouchableOpacity
                      onPress={optimizarTextoConIA}
                      style={styles.iaMagicBtn}
                    >
                      <Ionicons name="sparkles" size={15} color="#4f46e5" />
                      <Text style={styles.iaMagicBtnText}>
                        Mejorar redacción y etiquetar con IA
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {mensajeOptimizacionIA && (
                    <Text style={styles.iaFeedbackText}>
                      {mensajeOptimizacionIA}
                    </Text>
                  )}

                  <Text style={styles.categoriaTitulo}>Categoría</Text>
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

                  {/* Selector de Ubicación en el Campus */}
                  <Text style={styles.categoriaTitulo}>
                    📍 Etiquetar lugar en el campus
                  </Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    style={{ marginBottom: 14 }}
                  >
                    {LUGARES_CAMPUS.map((lugar) => (
                      <TouchableOpacity
                        key={lugar}
                        onPress={() => setUbicacionNueva(lugar)}
                        style={[
                          styles.categoriaModal,
                          ubicacionNueva === lugar &&
                            styles.categoriaModalActiva,
                        ]}
                      >
                        <Text
                          style={[
                            styles.categoriaModalTexto,
                            ubicacionNueva === lugar &&
                              styles.categoriaModalTextoActivo,
                          ]}
                        >
                          {lugar}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>

                  {/* Interruptor de Publicación Anónima */}
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.switchLabel}>
                        Publicar de forma anónima
                      </Text>
                      <Text style={styles.switchSub}>
                        Oculta tu correo y muestra "Estudiante Anónimo"
                      </Text>
                    </View>
                    <Switch
                      value={esAnonimoNuevo}
                      onValueChange={setEsAnonimoNuevo}
                      trackColor={{
                        false: "#cbd5e1",
                        true: UniLifeTheme.brand.primary,
                      }}
                    />
                  </View>

                  {/* Constructor de Encuesta Rápida */}
                  <View style={styles.switchRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.switchLabel}>
                        Incluir encuesta de votación
                      </Text>
                      <Text style={styles.switchSub}>
                        Ideal para elegir horarios, lugares o temas
                      </Text>
                    </View>
                    <Switch
                      value={usarEncuesta}
                      onValueChange={setUsarEncuesta}
                      trackColor={{
                        false: "#cbd5e1",
                        true: UniLifeTheme.brand.primary,
                      }}
                    />
                  </View>

                  {usarEncuesta && (
                    <View style={styles.encuestaBuilder}>
                      {opcionesEncuestaInput.map((opt, idx) => (
                        <TextInput
                          key={idx}
                          placeholder={`Opción ${idx + 1}`}
                          value={opt}
                          onChangeText={(val) => {
                            const copia = [...opcionesEncuestaInput];
                            copia[idx] = val;
                            setOpcionesEncuestaInput(copia);
                          }}
                          style={[styles.modalInput, { marginBottom: 8 }]}
                        />
                      ))}
                      {opcionesEncuestaInput.length < 4 && (
                        <TouchableOpacity
                          onPress={() =>
                            setOpcionesEncuestaInput([
                              ...opcionesEncuestaInput,
                              "",
                            ])
                          }
                          style={styles.agregarOpcionBtn}
                        >
                          <Ionicons
                            name="add-circle-outline"
                            size={18}
                            color={UniLifeTheme.brand.primary}
                          />
                          <Text
                            style={{
                              color: UniLifeTheme.brand.primary,
                              fontWeight: "600",
                            }}
                          >
                            Agregar otra opción
                          </Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  <View style={styles.modalButtons}>
                    <TouchableOpacity
                      style={styles.cancelarBtn}
                      onPress={cerrarModal}
                    >
                      <Text style={styles.cancelarTexto}>Cancelar</Text>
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
                        {modoEdicion ? "Actualizar" : "Publicar"}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              </Pressable>
            </Pressable>
          </Modal>

          {/* MODAL RESPUESTAS CON UNIBOT IA + SOLUCIÓN VERIFICADA */}
          <Modal
            visible={modalRespuestas}
            animationType="slide"
            transparent
            onRequestClose={() => setModalRespuestas(false)}
          >
            <View style={styles.modalOverlay}>
              <View style={styles.modalContainer}>
                <Text style={styles.modalTitle}>Respuestas</Text>

                {/* Botón y tarjeta de Resumen IA del hilo */}
                {foroSeleccionado && (
                  <View style={{ marginBottom: 10 }}>
                    <TouchableOpacity
                      onPress={() =>
                        generarResumenIA(
                          foroSeleccionado.id,
                          foroSeleccionado.titulo,
                          respuestas,
                        )
                      }
                      style={styles.iaResumenBtn}
                    >
                      <Ionicons name="sparkles" size={14} color="#4f46e5" />
                      <Text style={styles.iaResumenBtnText}>
                        {cargandoIAId === String(foroSeleccionado.id)
                          ? "Analizando hilo con IA..."
                          : "Resumir hilo con IA"}
                      </Text>
                    </TouchableOpacity>

                    {resumenesIA[String(foroSeleccionado.id)] && (
                      <View style={styles.iaResumenCard}>
                        <Text style={styles.iaResumenCardText}>
                          {resumenesIA[String(foroSeleccionado.id)]}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                <FlatList
                  data={respuestas}
                  keyExtractor={(item) => item.id.toString()}
                  style={{ maxHeight: 260, marginBottom: 12 }}
                  renderItem={({ item }) => (
                    <View
                      style={[
                        styles.respuestaCard,
                        item.es_solucion && styles.respuestaSolucionCard,
                      ]}
                    >
                      <View style={styles.respuestaHeaderRow}>
                        <Text style={styles.respuestaAutor}>
                          {formatearAutor(item.autor, false)}
                        </Text>

                        {item.es_solucion && (
                          <View style={styles.solucionBadge}>
                            <Ionicons
                              name="checkmark-circle"
                              size={14}
                              color="#15803d"
                            />
                            <Text style={styles.solucionBadgeText}>
                              Solución verificada
                            </Text>
                          </View>
                        )}
                      </View>

                      <Text style={{ marginVertical: 4 }}>{item.mensaje}</Text>

                      <View style={styles.respuestaFooterRow}>
                        <Text
                          style={{
                            fontSize: 12,
                            color: UniLifeTheme.swatches.hex_64748b,
                          }}
                        >
                          {new Date(item.creado).toLocaleDateString()}
                        </Text>

                        {foroSeleccionado?.user_id === user?.id && (
                          <TouchableOpacity
                            onPress={() => marcarSolucion(item)}
                          >
                            <Text style={styles.marcarSolucionText}>
                              {item.es_solucion
                                ? "Quitar solución"
                                : "✓ Marcar solución"}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  )}
                />

                <TextInput
                  placeholder="Escribe una respuesta o ayuda..."
                  value={nuevaRespuesta}
                  onChangeText={setNuevaRespuesta}
                  multiline
                  style={styles.modalDescription}
                />

                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={styles.cancelarBtn}
                    onPress={() => setModalRespuestas(false)}
                  >
                    <Text style={styles.cancelarTexto}>Cerrar</Text>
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
                    <Text style={styles.guardarTexto}>Responder</Text>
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
  pageSubtitle: {
    color: UniLifeTheme.light.textMuted,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 5,
  },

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

  tendenciasBar: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginBottom: 14,
    gap: 8,
  },
  tendenciasHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  tendenciasTitle: {
    fontSize: 13,
    fontWeight: "700",
  },
  tendenciaPill: {
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    maxWidth: 230,
  },
  tendenciaPillText: {
    color: UniLifeTheme.brand.primaryDark,
    fontSize: 12,
    fontWeight: "600",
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

  filtroMapaBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: UniLifeTheme.swatches.hex_f1f5f9,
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
    width: "90%",
    maxWidth: 520,
    maxHeight: "88%",
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderRadius: 18,
    padding: 20,
  },

  modalTitle: {
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
    marginBottom: 16,
    color: UniLifeTheme.swatches.hex_334155,
  },

  modalInput: {
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e2e8f0,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },

  alertaIABox: {
    backgroundColor: "#fef3c7",
    borderWidth: 1,
    borderColor: "#f59e0b",
    borderRadius: 10,
    padding: 9,
    marginBottom: 10,
  },
  alertaIAText: {
    color: "#92400e",
    fontSize: 12,
    fontWeight: "600",
  },

  modalDescription: {
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e2e8f0,
    borderRadius: 10,
    padding: 12,
    height: 85,
    textAlignVertical: "top",
  },

  iaToolbar: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  iaMagicBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#eef2ff",
    borderWidth: 1,
    borderColor: "#818cf8",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  iaMagicBtnText: {
    color: "#4f46e5",
    fontSize: 12,
    fontWeight: "700",
  },
  iaFeedbackText: {
    marginTop: 6,
    fontSize: 12,
    color: "#4338ca",
    fontWeight: "600",
  },

  iaResumenBtn: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    backgroundColor: "#eef2ff",
    borderWidth: 1,
    borderColor: "#818cf8",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  iaResumenBtnText: {
    color: "#4f46e5",
    fontSize: 12,
    fontWeight: "700",
  },
  iaResumenCard: {
    marginTop: 8,
    backgroundColor: "#eef2ff",
    borderLeftWidth: 3,
    borderLeftColor: "#4f46e5",
    padding: 10,
    borderRadius: 10,
  },
  iaResumenCardText: {
    color: "#312e81",
    fontSize: 12,
    lineHeight: 18,
  },

  categoriaTitulo: {
    marginTop: 12,
    marginBottom: 8,
    fontWeight: "600",
    color: UniLifeTheme.swatches.hex_475569,
  },

  categoriaSelector: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginBottom: 10,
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

  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: UniLifeTheme.swatches.hex_e2e8f0,
    gap: 10,
  },
  switchLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: UniLifeTheme.swatches.hex_334155,
  },
  switchSub: {
    fontSize: 12,
    color: UniLifeTheme.swatches.hex_64748b,
  },
  encuestaBuilder: {
    marginTop: 8,
    marginBottom: 10,
    padding: 12,
    backgroundColor: UniLifeTheme.swatches.hex_f8fafc,
    borderRadius: 12,
  },
  agregarOpcionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 4,
  },

  modalButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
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

  categoriaTexto: {
    fontWeight: "600",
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
  noPosts: {
    minHeight: 220,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    borderWidth: 1,
    padding: 28,
    gap: 10,
  },
  noPostsTitle: {
    textAlign: "center",
    fontSize: 17,
    lineHeight: 24,
    fontWeight: "600",
  },
  noPostsText: {
    textAlign: "center",
    fontSize: 14,
    lineHeight: 21,
    maxWidth: 300,
  },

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
  avatarAnonimo: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: "center",
    alignItems: "center",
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
    marginTop: 14,
    fontSize: 15,
    color: UniLifeTheme.light.text,
    lineHeight: 22,
  },

  ubicacionChip: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    marginTop: 12,
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
  },
  ubicacionChipTexto: {
    color: UniLifeTheme.brand.primaryDark,
    fontSize: 12,
    fontWeight: "700",
  },

  encuestaBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
  encuestaHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  encuestaTitulo: {
    fontSize: 12,
    fontWeight: "600",
  },
  opcionEncuestaBtn: {
    height: 38,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    overflow: "hidden",
  },
  barraProgresoEncuesta: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
  },
  opcionEncuestaTexto: {
    fontSize: 13,
    fontWeight: "500",
    zIndex: 1,
  },
  opcionEncuestaPct: {
    fontSize: 12,
    fontWeight: "700",
    zIndex: 1,
  },

  reaccionesRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 14,
  },
  reaccionChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
  },
  reaccionChipText: {
    fontSize: 12,
    fontWeight: "600",
  },

  footer: {
    flexDirection: "row",
    marginTop: 12,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: "rgba(148, 163, 184, 0.2)",
    gap: 16,
    flexWrap: "wrap",
  },

  footerItem: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 40,
    gap: 6,
  },

  footerText: {
    color: UniLifeTheme.swatches.hex_64748b,
    fontWeight: "500",
  },

  respuestaCard: {
    backgroundColor: UniLifeTheme.swatches.hex_f1f5f9,
    padding: 12,
    borderRadius: 12,
    marginBottom: 10,
  },
  respuestaSolucionCard: {
    backgroundColor: "#dcfce7",
    borderWidth: 1,
    borderColor: "#86efac",
  },
  respuestaHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  respuestaAutor: {
    fontWeight: "700",
    color: UniLifeTheme.swatches.hex_334155,
  },
  solucionBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#bbf7d0",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  solucionBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#15803d",
  },
  respuestaFooterRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 6,
  },
  marcarSolucionText: {
    fontSize: 12,
    fontWeight: "700",
    color: UniLifeTheme.brand.primary,
  },
});
