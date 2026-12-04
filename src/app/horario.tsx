import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import { File as ExpoFile } from "expo-file-system";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
import {
  ActivityIndicator,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions} from "react-native";
import AppAlert from "../components/AppAlert";
import PageFooter from "../components/PageFooter";
import { pageCardStyle } from "../components/pageCard";
import { UniLifeTheme } from "../constants/theme";
import {
  asignarColores,
  cargarHorario,
  diaDeHoy,
  DIAS,
  DIAS_CORTOS,
  escanearHorario,
  guardarAjustesRecordatorio,
  guardarHorario,
  leerAjustesRecordatorio,
  normalizarHora,
  notificacionesDisponibles,
  ordenarClases,
  pedirPermisoNotificaciones,
  programarRecordatorios,
  proximaClase,
  type AjustesRecordatorio,
  type Clase,
} from "../lib/horario";
import { useUser } from "../lib/user-context";
import { cargarProfesoresVerificados, claveProfesor, type Profesor } from "../lib/profesores";
import { normalizarGrupoHorario } from "../lib/grupo-horario";

const MAX_LADO = 1600;
const OPCIONES_MINUTOS = [5, 10, 15, 30];

type FormClase = { materia: string; grado: string; grupo: string; tutor: string; profesor: string; salon: string; dia: number; hora_inicio: string; hora_fin: string };
const FORM_VACIO: FormClase = { materia: "", grado: "", grupo: "", tutor: "", profesor: "", salon: "", dia: 1, hora_inicio: "", hora_fin: "" };

function informacionDeMateria(ficha: Profesor, clase: Clase) {
  const candidatas = (ficha.materias_info ?? []).filter((materia) => claveProfesor(materia.nombre) === claveProfesor(clase.materia));
  const seccionClase = normalizarGrupoHorario(clase.grado, clase.grupo);
  const exacta = candidatas.find((materia) => {
    const seccionFicha = normalizarGrupoHorario(materia.grado, materia.grupo);
    return claveProfesor(seccionFicha.grado ?? "") === claveProfesor(seccionClase.grado ?? "")
      && claveProfesor(seccionFicha.grupo ?? "") === claveProfesor(seccionClase.grupo ?? "");
  });
  if (exacta) return exacta;
  const general = candidatas.find((materia) => !materia.grado && !materia.grupo);
  if (general) return general;
  return !clase.grado && !clase.grupo && candidatas.length === 1 ? candidatas[0] : undefined;
}

export default function HorarioScreen() {
  const { user } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const desktop = useWindowDimensions().width >= 1100;
  const [clases, setClases] = useState<Clase[]>([]);
  const [fichasProfesores, setFichasProfesores] = useState<Profesor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [diaSel, setDiaSel] = useState(diaDeHoy());

  // Modo revisión: borrador que viene del escáner (o de "Editar horario") antes de guardarlo.
  const [borrador, setBorrador] = useState<Clase[] | null>(null);
  const [avisoIA, setAvisoIA] = useState("");
  const [escaneando, setEscaneando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [menuEscaner, setMenuEscaner] = useState(false);

  const [editIndex, setEditIndex] = useState<number | null>(null); // -1 = nueva clase
  const [form, setForm] = useState<FormClase>(FORM_VACIO);
  const [formError, setFormError] = useState("");

  const [ajustes, setAjustes] = useState<AjustesRecordatorio>({ activos: false, minutosAntes: 10 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [exitoMsg, setExitoMsg] = useState<string | null>(null);

  useFocusEffect(useCallback(() => {
    if (!user?.id) return;
    let active = true;
    void cargarHorario(user.id)
      .then((rows) => { if (active) setClases(rows); })
      .catch((e: any) => { if (active) setErrorMsg(`No se pudo cargar tu horario: ${e.message ?? e}`); })
      .finally(() => { if (active) setCargando(false); });
    void cargarProfesoresVerificados()
      .then((rows) => { if (active) setFichasProfesores(rows); })
      .catch((e) => { if (active) console.warn("[profesores.select] No se pudieron cargar fichas verificadas.", e.message); });
    return () => { active = false; };
  }, [user?.id]));

  useEffect(() => {
    if (user) void leerAjustesRecordatorio().then(setAjustes);
  }, [user?.id]);

  function abrirEnlace(url: string) {
    if (!/^https?:\/\//i.test(url)) return;
    void Linking.openURL(url).catch(() => setErrorMsg("No se pudo abrir el enlace del profesor."));
  }

  const proxima = useMemo(() => proximaClase(clases), [clases]);
  const delDia = useMemo(() => ordenarClases(clases.filter((c) => c.dia === diaSel)), [clases, diaSel]);

  // ---------- Escáner con IA ----------

  function aplicarResultadoEscaneo(res: Awaited<ReturnType<typeof escanearHorario>>, mensajeVacio: string) {
    if (!res.es_horario || !res.clases.length) {
      setErrorMsg(res.aviso || mensajeVacio);
      return;
    }
    setBorrador(res.clases);
    setAvisoIA(res.aviso);
  }

  async function escanear(origen: "camara" | "galeria") {
    setMenuEscaner(false);

    const permiso =
      origen === "camara"
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permiso.granted) {
      setErrorMsg(origen === "camara" ? "Necesitamos acceso a la cámara." : "Necesitamos acceso a tus fotos.");
      return;
    }

    const opciones: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
    const resultado =
      origen === "camara"
        ? await ImagePicker.launchCameraAsync(opciones)
        : await ImagePicker.launchImageLibraryAsync(opciones);
    if (resultado.canceled || !resultado.assets?.length) return;

    const asset = resultado.assets[0];
    setEscaneando(true);
    try {
      // Reducimos la imagen para que suba rápido y quepa en el límite de la IA.
      const ctx = ImageManipulator.manipulate(asset.uri);
      if (asset.width > MAX_LADO || asset.height > MAX_LADO) {
        ctx.resize(asset.width >= asset.height ? { width: MAX_LADO } : { height: MAX_LADO });
      }
      const imagen = await (await ctx.renderAsync()).saveAsync({ compress: 0.8, format: SaveFormat.JPEG, base64: true });
      if (!imagen.base64) throw new Error("No se pudo preparar la imagen.");

      const res = await escanearHorario(imagen.base64, "image/jpeg");

      aplicarResultadoEscaneo(res, "No encontramos un horario en esa imagen. Intenta con una foto más clara y completa.");
    } catch (e: any) {
      setErrorMsg(e.message ?? "No se pudo leer el horario.");
    } finally {
      setEscaneando(false);
    }
  }

  async function escanearPDF() {
    setMenuEscaner(false);
    try {
      const resultado = await DocumentPicker.getDocumentAsync({
        type: "application/pdf",
        copyToCacheDirectory: true,
        base64: Platform.OS === "web",
      });
      if (resultado.canceled || !resultado.assets?.length) return;

      const archivo = resultado.assets[0];
      if (archivo.mimeType !== "application/pdf" && !archivo.name.toLowerCase().endsWith(".pdf")) {
        setErrorMsg("Elige un archivo PDF.");
        return;
      }
      if (archivo.size && archivo.size > 4 * 1024 * 1024) {
        setErrorMsg("El PDF debe pesar menos de 4 MB. Guarda una copia más ligera e inténtalo de nuevo.");
        return;
      }

      setEscaneando(true);
      const contenido = archivo.base64 ?? await new ExpoFile(archivo.uri).base64();
      const base64 = contenido.startsWith("data:") ? contenido.slice(contenido.indexOf(",") + 1) : contenido;
      if (base64.length > 5_800_000) {
        throw new Error("El PDF es demasiado grande. Elige uno de menos de 4 MB.");
      }
      const res = await escanearHorario(base64, "application/pdf");
      aplicarResultadoEscaneo(res, "No encontramos un horario en ese PDF. Intenta con otro archivo.");
    } catch (e: any) {
      setErrorMsg(e.message ?? "No se pudo leer el PDF.");
    } finally {
      setEscaneando(false);
    }
  }

  // ---------- Edición del borrador ----------

  function abrirEditor(index: number) {
    const c = index >= 0 && borrador ? borrador[index] : null;
    setForm(
      c
        ? { materia: c.materia, grado: c.grado ?? "", grupo: c.grupo ?? "", tutor: c.tutor ?? "", profesor: c.profesor ?? "", salon: c.salon ?? "", dia: c.dia, hora_inicio: c.hora_inicio, hora_fin: c.hora_fin }
        : { ...FORM_VACIO, dia: diaSel }
    );
    setFormError("");
    setEditIndex(index);
  }

  function guardarForm() {
    const inicio = normalizarHora(form.hora_inicio);
    const fin = normalizarHora(form.hora_fin);
    if (!form.materia.trim()) return setFormError("Escribe el nombre de la materia.");
    if (!inicio || !fin) return setFormError("Usa el formato de 24 horas, por ejemplo 07:00 o 14:30.");
    if (fin <= inicio) return setFormError("La hora de fin debe ser después de la de inicio.");

    const clase: Clase = {
      materia: form.materia.trim(),
      grado: form.grado.trim() || null,
      grupo: form.grupo.trim() || null,
      tutor: form.tutor.trim() || null,
      profesor: form.profesor.trim() || null,
      salon: form.salon.trim() || null,
      dia: form.dia,
      hora_inicio: inicio,
      hora_fin: fin,
    };

    setBorrador((prev) => {
      const lista = [...(prev ?? [])];
      if (editIndex === -1 || editIndex === null) lista.push(clase);
      else lista[editIndex] = clase;
      return asignarColores(ordenarClases(lista));
    });
    setEditIndex(null);
  }

  function quitarDelBorrador(index: number) {
    setBorrador((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  }

  function actualizarDatosGrupo(campo: "grado" | "grupo" | "tutor", valor: string) {
    setBorrador((prev) => prev?.map((clase) => ({ ...clase, [campo]: valor.trim() || null })) ?? null);
  }

  async function confirmarBorrador() {
    if (!user || !borrador) return;
    setGuardando(true);
    try {
      const guardadas = await guardarHorario(user.id, borrador);
      setClases(guardadas);
      setBorrador(null);
      setAvisoIA("");
      await programarRecordatorios(guardadas, ajustes);
      setExitoMsg(
        guardadas.length
          ? `Tu horario quedó guardado con ${guardadas.length} clases.`
          : "Tu horario quedó vacío."
      );
    } catch (e: any) {
      setErrorMsg(`No se pudo guardar el horario: ${e.message ?? e}`);
    } finally {
      setGuardando(false);
    }
  }

  // ---------- Recordatorios ----------

  async function cambiarAjustes(nuevos: AjustesRecordatorio) {
    if (nuevos.activos && !ajustes.activos) {
      const ok = await pedirPermisoNotificaciones();
      if (!ok) {
        setErrorMsg("Activa las notificaciones de UniLife en los ajustes de tu teléfono para recibir avisos.");
        return;
      }
    }
    setAjustes(nuevos);
    await guardarAjustesRecordatorio(nuevos);
    await programarRecordatorios(clases, nuevos);
  }

  // ---------- Render ----------

  if (cargando) {
    return (
      <View style={[styles.loading, { backgroundColor: palette.background }]}>
        <ActivityIndicator size="large" color={UniLifeTheme.brand.primary} />
      </View>
    );
  }

  if (borrador) {
    return (
      <View style={[styles.container, pageCardStyle(palette)]}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.reviewBanner}>
            <Ionicons name="sparkles" size={20} color={UniLifeTheme.swatches.hex_324f40} />
            <View style={{ flex: 1 }}>
              <Text style={styles.reviewTitle}>Revisa tu horario</Text>
              <Text style={styles.reviewText}>
                {borrador.length} clases. Toca una para corregirla antes de guardar.
              </Text>
              {avisoIA ? <Text style={styles.reviewAviso}>⚠️ {avisoIA}</Text> : null}
            </View>
          </View>

          <View style={[styles.reviewDay, { backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1, borderRadius: 14, padding: 14 }]}>
            <Text style={[styles.reviewDayTitle, { color: palette.text }]}>Datos del grupo</Text>
            <Text style={{ color: palette.textMuted, fontSize: 12, marginBottom: 10 }}>Se aplican a todas las clases de este horario. Revísalos antes de guardar.</Text>
            <View style={styles.inputRow}>
              <TextInput style={[styles.input, { flex: 1 }]} placeholder="Grado (ej. 10)" value={borrador[0]?.grado ?? ""} onChangeText={(v) => actualizarDatosGrupo("grado", v)} />
              <TextInput style={[styles.input, { flex: 1 }]} placeholder="Grupo (ej. D)" value={borrador[0]?.grupo ?? ""} onChangeText={(v) => actualizarDatosGrupo("grupo", v)} />
            </View>
            <TextInput style={styles.input} placeholder="Tutor del grupo" value={borrador[0]?.tutor ?? ""} onChangeText={(v) => actualizarDatosGrupo("tutor", v)} />
          </View>

          {DIAS.map((nombre, i) => {
            const items = borrador.map((c, idx) => ({ c, idx })).filter(({ c }) => c.dia === i + 1);
            if (!items.length) return null;
            return (
              <View key={nombre} style={styles.reviewDay}>
                <Text style={styles.reviewDayTitle}>{nombre}</Text>
                {items.map(({ c, idx }) => (
                  <TouchableOpacity key={idx} style={styles.reviewItem} onPress={() => abrirEditor(idx)}>
                    <View style={[styles.colorBar, { backgroundColor: c.color ?? UniLifeTheme.swatches.hex_324f40 }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.claseMateria}>{c.materia}</Text>
                      <Text style={styles.claseMeta}>
                        {c.hora_inicio} – {c.hora_fin}
                        {c.salon ? ` · ${c.salon}` : ""}
                      </Text>
                      {c.profesor ? <Text style={styles.claseMeta}>{c.profesor}</Text> : null}
                    </View>
                    <TouchableOpacity onPress={() => quitarDelBorrador(idx)} hitSlop={10}>
                      <Ionicons name="trash-outline" size={20} color={UniLifeTheme.swatches.hex_ef3340} />
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            );
          })}

          <TouchableOpacity style={styles.addButton} onPress={() => abrirEditor(-1)}>
            <Ionicons name="add-circle-outline" size={20} color={UniLifeTheme.swatches.hex_324f40} />
            <Text style={styles.addButtonText}>Agregar clase</Text>
          </TouchableOpacity>
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.footerButton, styles.footerOutline]}
            onPress={() => {
              setBorrador(null);
              setAvisoIA("");
            }}
          >
            <Text style={styles.footerOutlineText}>Cancelar</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.footerButton, styles.footerPrimary]} onPress={confirmarBorrador} disabled={guardando}>
            {guardando ? <ActivityIndicator color={UniLifeTheme.swatches.hex_fff} /> : <Text style={styles.footerPrimaryText}>Guardar horario</Text>}
          </TouchableOpacity>
        </View>

        {renderEditor()}
        {renderAlerts()}
      </View>
    );
  }

  return (
    <View style={[styles.container, pageCardStyle(palette)]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.pageHeading}>
          <Text style={[styles.pageTitle, { color: palette.text }]}>Mi horario</Text>
          <Text style={[styles.pageSubtitle, { color: palette.textMuted }]}>Tus clases y recordatorios de la semana.</Text>
        </View>
        {/* Próxima clase */}
        {proxima ? (
          <View style={[styles.nextCard, { backgroundColor: proxima.clase.color ?? UniLifeTheme.swatches.hex_324f40 }]}>
            <Text style={styles.nextLabel}>
              {proxima.enCurso ? "AHORA" : proxima.esHoy ? "SIGUIENTE CLASE" : proxima.esManana ? "MAÑANA" : DIAS[proxima.clase.dia - 1].toUpperCase()}
            </Text>
            <Text style={styles.nextMateria}>{proxima.clase.materia}</Text>
            {proxima.clase.grado || proxima.clase.grupo ? <Text style={styles.nextMeta}>{[proxima.clase.grado ? `Grado ${proxima.clase.grado}` : "", proxima.clase.grupo ? `Grupo ${proxima.clase.grupo}` : ""].filter(Boolean).join(" · ")}</Text> : null}
            {proxima.clase.tutor ? <Text style={styles.nextMeta}>Tutor: {proxima.clase.tutor}</Text> : null}
            <Text style={styles.nextMeta}>
              {proxima.clase.hora_inicio} – {proxima.clase.hora_fin}
              {proxima.clase.salon ? ` · ${proxima.clase.salon}` : ""}
            </Text>
            {proxima.clase.profesor ? <Text style={styles.nextMeta}>{proxima.clase.profesor}</Text> : null}
          </View>
        ) : null}

        {/* Escáner */}
        <TouchableOpacity style={[styles.scanCard, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={() => setMenuEscaner(true)} disabled={escaneando}>
          <View style={styles.scanIcon}>
            {escaneando ? <ActivityIndicator color={UniLifeTheme.swatches.hex_fff} /> : <Ionicons name="scan" size={26} color={UniLifeTheme.swatches.hex_fff} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.scanTitle, { color: palette.text }]}>
              {escaneando ? "Leyendo tu horario..." : clases.length ? "Escanear un horario nuevo" : "Escanea tu horario con IA"}
            </Text>
            <Text style={[styles.scanText, { color: palette.textMuted }]}>
              {escaneando
                ? "La IA está identificando materias, días y horas."
                : "Toma una foto, sube una captura o elige el PDF de tu horario."}
            </Text>
          </View>
          {!escaneando && <Ionicons name="chevron-forward" size={20} color={UniLifeTheme.swatches.hex_324f40} />}
        </TouchableOpacity>

        {clases.length > 0 && (
          <>
            {/* Días de la semana */}
            <View style={styles.daysRow}>
              {DIAS_CORTOS.map((d, i) => {
                const dia = i + 1;
                const activo = dia === diaSel;
                const tieneClases = clases.some((c) => c.dia === dia);
                return (
                  <TouchableOpacity key={d} style={[styles.dayChip, { backgroundColor: palette.surface, borderColor: palette.border }, activo && styles.dayChipActive]} onPress={() => setDiaSel(dia)}>
                    <Text style={[styles.dayChipText, activo && styles.dayChipTextActive]}>{d}</Text>
                    <View style={[styles.dayDot, tieneClases && { backgroundColor: activo ? UniLifeTheme.swatches.hex_fff : UniLifeTheme.swatches.hex_324f40 }]} />
                  </TouchableOpacity>
                );
              })}
            </View>

            {delDia.length === 0 ? (
              <View style={styles.emptyDay}>
                <Ionicons name="cafe-outline" size={28} color={UniLifeTheme.swatches.hex_9ca3af} />
                <Text style={styles.emptyDayText}>Sin clases el {DIAS[diaSel - 1].toLowerCase()}</Text>
              </View>
            ) : (
              <View style={[styles.classGrid, desktop && styles.classGridWide]}>{delDia.map((c) => {
                const ficha = c.profesor
                  ? fichasProfesores.find((profesor) => claveProfesor(profesor.nombre) === claveProfesor(c.profesor!))
                  : undefined;
                const infoMateria = ficha ? informacionDeMateria(ficha, c) : undefined;
                return (
                <View key={c.id ?? `${c.dia}-${c.hora_inicio}`} style={[styles.claseCard, desktop && styles.claseCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
                  <View style={styles.claseHoras}>
                    <Text style={[styles.claseHora, { color: palette.text }]}>{c.hora_inicio}</Text>
                    <Text style={styles.claseHoraFin}>{c.hora_fin}</Text>
                  </View>
                  <View style={[styles.colorBar, { backgroundColor: c.color ?? UniLifeTheme.swatches.hex_324f40 }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.claseMateria, { color: palette.text }]}>{c.materia}</Text>
                    {c.grado || c.grupo ? <Text style={styles.claseMeta}>{[c.grado ? `Grado ${c.grado}` : "", c.grupo ? `Grupo ${c.grupo}` : ""].filter(Boolean).join(" · ")}</Text> : null}
                    {c.tutor ? <Text style={styles.claseMeta}>Tutor: {c.tutor}</Text> : null}
                    {c.salon ? (
                      <Text style={styles.claseMeta}>
                        <Ionicons name="location-outline" size={12} /> {c.salon}
                      </Text>
                    ) : null}
                    {c.profesor ? (
                      <Text style={styles.claseMeta}>
                        <Ionicons name="person-outline" size={12} /> {c.profesor}
                      </Text>
                    ) : null}
                    {ficha && (
                      <View style={{ marginTop: 10, padding: 10, borderRadius: 10, backgroundColor: palette.background, borderWidth: 1, borderColor: palette.border, gap: 5 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                          <Ionicons name="checkmark-circle" size={14} color={UniLifeTheme.brand.primary} />
                          <Text style={{ color: palette.text, fontWeight: "800", fontSize: 12 }}>Ficha de profesor</Text>
                        </View>
                        {!!ficha.carrera && <Text style={styles.claseMeta}>{ficha.carrera}</Text>}
                        {!!infoMateria?.codigo && <Text style={styles.claseMeta}>Código: {infoMateria.codigo}</Text>}
                        {!!infoMateria?.classroom_url && <TouchableOpacity onPress={() => abrirEnlace(infoMateria.classroom_url)}><Text style={[styles.claseMeta, { color: UniLifeTheme.brand.primary }]}>Abrir Classroom de {infoMateria.nombre}</Text></TouchableOpacity>}
                        {!!ficha.horario_asesoria && <Text style={styles.claseMeta}>Asesorías: {ficha.horario_asesoria}</Text>}
                        {!!ficha.lugar_asesoria && <Text style={styles.claseMeta}>Lugar: {ficha.lugar_asesoria}</Text>}
                        {!!ficha.correo_institucional && (
                          <TouchableOpacity onPress={() => void Linking.openURL(`mailto:${ficha.correo_institucional}`).catch(() => setErrorMsg("No se pudo abrir el correo."))}>
                            <Text style={[styles.claseMeta, { color: UniLifeTheme.brand.primary }]}>Correo: {ficha.correo_institucional}</Text>
                          </TouchableOpacity>
                        )}
                        {!!ficha.contacto_url && <TouchableOpacity onPress={() => abrirEnlace(ficha.contacto_url!)}><Text style={[styles.claseMeta, { color: UniLifeTheme.brand.primary }]}>Abrir enlace institucional</Text></TouchableOpacity>}
                        {ficha.materiales.map((url) => <TouchableOpacity key={url} onPress={() => abrirEnlace(url)}><Text style={[styles.claseMeta, { color: UniLifeTheme.brand.primary }]}>{url}</Text></TouchableOpacity>)}
                      </View>
                    )}
                  </View>
                </View>
              );})}</View>
            )}

            <TouchableOpacity style={styles.addButton} onPress={() => setBorrador(clases.map((c) => ({ ...c })))}>
              <Ionicons name="create-outline" size={20} color={UniLifeTheme.swatches.hex_324f40} />
              <Text style={styles.addButtonText}>Editar horario</Text>
            </TouchableOpacity>

            {/* Recordatorios */}
          <View style={[styles.reminderCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <View style={styles.reminderRow}>
                <Ionicons name="notifications-outline" size={22} color={UniLifeTheme.swatches.hex_244a38} />
                <View style={{ flex: 1 }}>
                  <Text style={[styles.reminderTitle, { color: palette.text }]}>Avisos antes de cada clase</Text>
                  <Text style={[styles.reminderText, { color: palette.textMuted }]}>
                    {notificacionesDisponibles
                      ? "Te llega una notificación aunque la app esté cerrada."
                      : "Disponible en la app del teléfono."}
                  </Text>
                </View>
                <Switch
                  value={ajustes.activos}
                  disabled={!notificacionesDisponibles}
                  onValueChange={(v) => cambiarAjustes({ ...ajustes, activos: v })}
                  trackColor={{ true: UniLifeTheme.swatches.hex_324f40, false: UniLifeTheme.swatches.hex_d1d5db }}
                  thumbColor={UniLifeTheme.swatches.hex_fff}
                />
              </View>
              {ajustes.activos && notificacionesDisponibles && (
                <View style={styles.minutesRow}>
                  {OPCIONES_MINUTOS.map((m) => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.minuteChip, ajustes.minutosAntes === m && styles.minuteChipActive]}
                      onPress={() => cambiarAjustes({ ...ajustes, minutosAntes: m })}
                    >
                      <Text style={[styles.minuteText, ajustes.minutosAntes === m && styles.minuteTextActive]}>{m} min</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          </>
        )}

        {clases.length === 0 && !escaneando && (
          <TouchableOpacity style={styles.manualLink} onPress={() => setBorrador([])}>
            <Text style={styles.manualLinkText}>o captura tu horario a mano</Text>
          </TouchableOpacity>
        )}
        <PageFooter />
      </ScrollView>

      {/* Elegir origen de la imagen */}
      <Modal visible={menuEscaner} transparent animationType="fade" onRequestClose={() => setMenuEscaner(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuEscaner(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Escanear horario</Text>
            <View style={styles.sheetOptions}>
              {Platform.OS !== "web" && (
                <SheetOption icon="camera" label="Tomar foto" color={UniLifeTheme.swatches.hex_244a38} onPress={() => escanear("camara")} />
              )}
              <SheetOption icon="images" label="Galería o captura" color={UniLifeTheme.swatches.hex_324f40} onPress={() => escanear("galeria")} />
              <SheetOption icon="document-text" label="Elegir PDF" color={UniLifeTheme.swatches.hex_324f40} onPress={() => escanearPDF()} />
            </View>
            <Text style={styles.sheetHint}>Procura que se vean completos los días y las horas.</Text>
          </Pressable>
        </Pressable>
      </Modal>

      {renderAlerts()}
    </View>
  );

  function renderEditor() {
    return (
      <Modal visible={editIndex !== null} transparent animationType="fade" onRequestClose={() => setEditIndex(null)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setEditIndex(null)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{editIndex === -1 ? "Nueva clase" : "Editar clase"}</Text>

            <TextInput
              style={styles.input}
              placeholder="Materia"
              value={form.materia}
              onChangeText={(v) => setForm((f) => ({ ...f, materia: v }))}
            />
            <TextInput
              style={styles.input}
              placeholder='Grupo (ej. 10"D")'
              value={form.grupo}
              onChangeText={(v) => setForm((f) => ({ ...f, grupo: v }))}
            />
            <View style={styles.inputRow}>
              <TextInput style={[styles.input, { flex: 1 }]} placeholder="Grado (ej. 10)" value={form.grado} onChangeText={(v) => setForm((f) => ({ ...f, grado: v }))} />
              <TextInput style={[styles.input, { flex: 1.4 }]} placeholder="Tutor del grupo" value={form.tutor} onChangeText={(v) => setForm((f) => ({ ...f, tutor: v }))} />
            </View>
            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Salón"
                value={form.salon}
                onChangeText={(v) => setForm((f) => ({ ...f, salon: v }))}
              />
              <TextInput
                style={[styles.input, { flex: 1.4 }]}
                placeholder="Profesor"
                value={form.profesor}
                onChangeText={(v) => setForm((f) => ({ ...f, profesor: v }))}
              />
            </View>

            <View style={styles.formDays}>
              {DIAS_CORTOS.map((d, i) => (
                <TouchableOpacity
                  key={d}
                  style={[styles.formDay, form.dia === i + 1 && styles.dayChipActive]}
                  onPress={() => setForm((f) => ({ ...f, dia: i + 1 }))}
                >
                  <Text style={[styles.dayChipText, form.dia === i + 1 && styles.dayChipTextActive]}>{d}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.inputRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Inicio (07:00)"
                value={form.hora_inicio}
                onChangeText={(v) => setForm((f) => ({ ...f, hora_inicio: v }))}
                keyboardType="numbers-and-punctuation"
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Fin (08:40)"
                value={form.hora_fin}
                onChangeText={(v) => setForm((f) => ({ ...f, hora_fin: v }))}
                keyboardType="numbers-and-punctuation"
              />
            </View>

            {formError ? <Text style={styles.formError}>{formError}</Text> : null}

            <TouchableOpacity style={[styles.footerButton, styles.footerPrimary, { marginTop: 8 }]} onPress={guardarForm}>
              <Text style={styles.footerPrimaryText}>Listo</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    );
  }

  function renderAlerts() {
    return (
      <>
        <AppAlert visible={!!errorMsg} type="error" title="Ups" message={errorMsg ?? ""} onClose={() => setErrorMsg(null)} />
        <AppAlert visible={!!exitoMsg} type="success" title="¡Listo!" message={exitoMsg ?? ""} onClose={() => setExitoMsg(null)} />
      </>
    );
  }
}

function SheetOption({
  icon,
  label,
  color,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  color: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity style={styles.sheetOption} onPress={onPress}>
      <View style={[styles.sheetOptionIcon, { backgroundColor: color }]}>
        <Ionicons name={icon} size={26} color={UniLifeTheme.swatches.hex_fff} />
      </View>
      <Text style={styles.sheetOptionLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  loading: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: UniLifeTheme.light.background },
  content: { padding: UniLifeTheme.space.x4, paddingBottom: UniLifeTheme.space.x8, width: "100%", maxWidth: 820, alignSelf: "center" },
  pageHeading: { marginBottom: UniLifeTheme.space.x4 },
  pageTitle: { fontSize: 25, lineHeight: 31, fontWeight: "800", color: UniLifeTheme.light.text },
  pageSubtitle: { marginTop: 3, fontSize: 13, color: UniLifeTheme.light.textMuted },

  nextCard: { borderRadius: UniLifeTheme.radius.large, padding: 20, marginBottom: UniLifeTheme.space.x4, ...UniLifeTheme.shadow.card },
  nextLabel: { color: UniLifeTheme.swatches.rgba_rgba_255_255_255_0_8, fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  nextMateria: { color: UniLifeTheme.swatches.hex_fff, fontSize: 22, fontWeight: "bold", marginTop: 4 },
  nextMeta: { color: UniLifeTheme.swatches.rgba_rgba_255_255_255_0_9, marginTop: 4 },

  scanCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: 14,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
    marginBottom: 16,
  },
  scanIcon: { width: 50, height: 50, borderRadius: 15, backgroundColor: UniLifeTheme.brand.primary, justifyContent: "center", alignItems: "center" },
  scanTitle: { fontSize: 16, fontWeight: "800", color: UniLifeTheme.light.text },
  scanText: { color: UniLifeTheme.light.textMuted, fontSize: 13, marginTop: 3, lineHeight: 18 },

  daysRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  dayChip: { flex: 1, marginHorizontal: 2, minHeight: 44, paddingVertical: 8, borderRadius: UniLifeTheme.radius.medium, alignItems: "center", justifyContent: "center", backgroundColor: UniLifeTheme.light.surface, borderWidth: 1, borderColor: UniLifeTheme.light.border },
  dayChipActive: { backgroundColor: UniLifeTheme.brand.primary, borderColor: UniLifeTheme.brand.primary },
  dayChipText: { fontWeight: "700", color: UniLifeTheme.light.text, fontSize: 13 },
  dayChipTextActive: { color: UniLifeTheme.swatches.hex_fff },
  dayDot: { width: 5, height: 5, borderRadius: 3, marginTop: 4, backgroundColor: UniLifeTheme.swatches.transparent },

  emptyDay: { alignItems: "center", paddingVertical: 30, gap: 6 },
  classGrid: { gap: 8 },
  classGridWide: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch" },
  emptyDayText: { color: UniLifeTheme.swatches.hex_9ca3af },

  claseCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
  },
  claseCardWide: { width: "48%" },
  claseHoras: { width: 48, alignItems: "flex-end" },
  claseHora: { fontWeight: "800", color: UniLifeTheme.light.text },
  claseHoraFin: { color: UniLifeTheme.swatches.hex_9ca3af, fontSize: 12 },
  colorBar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  claseMateria: { fontWeight: "800", color: UniLifeTheme.light.text, fontSize: 15 },
  claseMeta: { color: UniLifeTheme.swatches.hex_6b7280, fontSize: 13, marginTop: 2 },

  addButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, marginTop: 4 },
  addButtonText: { color: UniLifeTheme.brand.primary, fontWeight: "800" },
  manualLink: { alignItems: "center", paddingVertical: 8 },
  manualLinkText: { color: UniLifeTheme.brand.primary, textDecorationLine: "underline" },

  reminderCard: { backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, padding: 15, marginTop: 8, borderWidth: 1, borderColor: UniLifeTheme.light.border },
  reminderRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  reminderTitle: { fontWeight: "800", color: UniLifeTheme.light.text },
  reminderText: { color: UniLifeTheme.light.textMuted, fontSize: 12, marginTop: 3, lineHeight: 18 },
  minutesRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  minuteChip: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center", backgroundColor: UniLifeTheme.swatches.hex_f1f5f9 },
  minuteChipActive: { backgroundColor: UniLifeTheme.brand.primary },
  minuteText: { fontWeight: "600", color: UniLifeTheme.swatches.hex_374151 },
  minuteTextActive: { color: UniLifeTheme.swatches.hex_fff },

  reviewBanner: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: UniLifeTheme.swatches.hex_e8f0e9,
    borderLeftWidth: 4,
    borderLeftColor: UniLifeTheme.brand.primary,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  reviewTitle: { fontWeight: "800", color: UniLifeTheme.brand.primaryDark, fontSize: 16 },
  reviewText: { color: UniLifeTheme.swatches.hex_374151, marginTop: 2 },
  reviewAviso: { color: UniLifeTheme.swatches.hex_8b5e3c, marginTop: 6, fontSize: 13 },
  reviewDay: { marginBottom: 12 },
  reviewDayTitle: { fontWeight: "800", color: UniLifeTheme.swatches.hex_244a38, marginBottom: 6 },
  reviewItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 12,
    marginBottom: 6,
  },

  footer: { flexDirection: "row", gap: 10, padding: 12, backgroundColor: UniLifeTheme.swatches.hex_fff, borderTopWidth: 1, borderColor: UniLifeTheme.swatches.hex_e5e7eb },
  footerButton: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  footerOutline: { borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_d1d5db },
  footerOutlineText: { fontWeight: "700", color: UniLifeTheme.swatches.hex_374151 },
  footerPrimary: { backgroundColor: UniLifeTheme.swatches.hex_324f40 },
  footerPrimaryText: { fontWeight: "700", color: UniLifeTheme.swatches.hex_fff },

  sheetOverlay: { flex: 1, backgroundColor: UniLifeTheme.swatches.rgba_rgba_0_0_0_0_35, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 30,
    borderTopWidth: 4,
    borderTopColor: UniLifeTheme.swatches.hex_324f40,
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: UniLifeTheme.swatches.hex_d1d5db, marginBottom: 12 },
  sheetTitle: { fontSize: 18, fontWeight: "bold", color: UniLifeTheme.swatches.hex_244a38, marginBottom: 16 },
  sheetOptions: { flexDirection: "row", justifyContent: "center", flexWrap: "wrap", gap: 8 },
  sheetOption: { width: 100, alignItems: "center", gap: 8 },
  sheetOptionIcon: { width: 60, height: 60, borderRadius: 30, justifyContent: "center", alignItems: "center" },
  sheetOptionLabel: { color: UniLifeTheme.swatches.hex_1f2937, fontWeight: "600" },
  sheetHint: { textAlign: "center", color: UniLifeTheme.swatches.hex_6b7280, fontSize: 12, marginTop: 18 },

  input: { backgroundColor: UniLifeTheme.swatches.hex_f1f5f9, borderRadius: 10, padding: 12, marginBottom: 10 },
  inputRow: { flexDirection: "row", gap: 10 },
  formDays: { flexDirection: "row", gap: 4, marginBottom: 10 },
  formDay: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center", backgroundColor: UniLifeTheme.swatches.hex_f1f5f9 },
  formError: { color: UniLifeTheme.swatches.hex_ef3340, marginBottom: 6 },
});
