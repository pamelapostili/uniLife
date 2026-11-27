import { Ionicons } from "@expo/vector-icons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
} from "react-native";
import AppAlert from "../components/AppAlert";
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

const MAX_LADO = 1600;
const OPCIONES_MINUTOS = [5, 10, 15, 30];

type FormClase = { materia: string; profesor: string; salon: string; dia: number; hora_inicio: string; hora_fin: string };
const FORM_VACIO: FormClase = { materia: "", profesor: "", salon: "", dia: 1, hora_inicio: "", hora_fin: "" };

export default function HorarioScreen() {
  const { user } = useUser();
  const [clases, setClases] = useState<Clase[]>([]);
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

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        setClases(await cargarHorario(user.id));
      } catch (e: any) {
        setErrorMsg(`No se pudo cargar tu horario: ${e.message ?? e}`);
      } finally {
        setCargando(false);
      }
      setAjustes(await leerAjustesRecordatorio());
    })();
  }, [user]);

  const proxima = useMemo(() => proximaClase(clases), [clases]);
  const delDia = useMemo(() => ordenarClases(clases.filter((c) => c.dia === diaSel)), [clases, diaSel]);

  // ---------- Escáner con IA ----------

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

      if (!res.es_horario || !res.clases.length) {
        setErrorMsg(res.aviso || "No encontramos un horario en esa imagen. Intenta con una foto más clara y completa.");
        return;
      }

      setBorrador(res.clases);
      setAvisoIA(res.aviso);
    } catch (e: any) {
      setErrorMsg(e.message ?? "No se pudo leer el horario.");
    } finally {
      setEscaneando(false);
    }
  }

  // ---------- Edición del borrador ----------

  function abrirEditor(index: number) {
    const c = index >= 0 && borrador ? borrador[index] : null;
    setForm(
      c
        ? { materia: c.materia, profesor: c.profesor ?? "", salon: c.salon ?? "", dia: c.dia, hora_inicio: c.hora_inicio, hora_fin: c.hora_fin }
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
      <View style={styles.loading}>
        <ActivityIndicator size="large" color="#324F40" />
      </View>
    );
  }

  if (borrador) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.reviewBanner}>
            <Ionicons name="sparkles" size={20} color="#324F40" />
            <View style={{ flex: 1 }}>
              <Text style={styles.reviewTitle}>Revisa tu horario</Text>
              <Text style={styles.reviewText}>
                {borrador.length} clases. Toca una para corregirla antes de guardar.
              </Text>
              {avisoIA ? <Text style={styles.reviewAviso}>⚠️ {avisoIA}</Text> : null}
            </View>
          </View>

          {DIAS.map((nombre, i) => {
            const items = borrador.map((c, idx) => ({ c, idx })).filter(({ c }) => c.dia === i + 1);
            if (!items.length) return null;
            return (
              <View key={nombre} style={styles.reviewDay}>
                <Text style={styles.reviewDayTitle}>{nombre}</Text>
                {items.map(({ c, idx }) => (
                  <TouchableOpacity key={idx} style={styles.reviewItem} onPress={() => abrirEditor(idx)}>
                    <View style={[styles.colorBar, { backgroundColor: c.color ?? "#324F40" }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.claseMateria}>{c.materia}</Text>
                      <Text style={styles.claseMeta}>
                        {c.hora_inicio} – {c.hora_fin}
                        {c.salon ? ` · ${c.salon}` : ""}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => quitarDelBorrador(idx)} hitSlop={10}>
                      <Ionicons name="trash-outline" size={20} color="#EF3340" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                ))}
              </View>
            );
          })}

          <TouchableOpacity style={styles.addButton} onPress={() => abrirEditor(-1)}>
            <Ionicons name="add-circle-outline" size={20} color="#324F40" />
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
            {guardando ? <ActivityIndicator color="#fff" /> : <Text style={styles.footerPrimaryText}>Guardar horario</Text>}
          </TouchableOpacity>
        </View>

        {renderEditor()}
        {renderAlerts()}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        {/* Próxima clase */}
        {proxima ? (
          <View style={[styles.nextCard, { backgroundColor: proxima.clase.color ?? "#324F40" }]}>
            <Text style={styles.nextLabel}>
              {proxima.enCurso ? "AHORA" : proxima.esHoy ? "SIGUIENTE CLASE" : proxima.esManana ? "MAÑANA" : DIAS[proxima.clase.dia - 1].toUpperCase()}
            </Text>
            <Text style={styles.nextMateria}>{proxima.clase.materia}</Text>
            <Text style={styles.nextMeta}>
              {proxima.clase.hora_inicio} – {proxima.clase.hora_fin}
              {proxima.clase.salon ? ` · ${proxima.clase.salon}` : ""}
            </Text>
            {proxima.clase.profesor ? <Text style={styles.nextMeta}>{proxima.clase.profesor}</Text> : null}
          </View>
        ) : null}

        {/* Escáner */}
        <TouchableOpacity style={styles.scanCard} onPress={() => setMenuEscaner(true)} disabled={escaneando}>
          <View style={styles.scanIcon}>
            {escaneando ? <ActivityIndicator color="#fff" /> : <Ionicons name="scan" size={26} color="#fff" />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.scanTitle}>
              {escaneando ? "Leyendo tu horario..." : clases.length ? "Escanear un horario nuevo" : "Escanea tu horario con IA"}
            </Text>
            <Text style={styles.scanText}>
              {escaneando
                ? "La IA está identificando materias, días y horas."
                : "Toma una foto de tu horario impreso o sube una captura del portal."}
            </Text>
          </View>
          {!escaneando && <Ionicons name="chevron-forward" size={20} color="#324F40" />}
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
                  <TouchableOpacity key={d} style={[styles.dayChip, activo && styles.dayChipActive]} onPress={() => setDiaSel(dia)}>
                    <Text style={[styles.dayChipText, activo && styles.dayChipTextActive]}>{d}</Text>
                    <View style={[styles.dayDot, tieneClases && { backgroundColor: activo ? "#fff" : "#324F40" }]} />
                  </TouchableOpacity>
                );
              })}
            </View>

            {delDia.length === 0 ? (
              <View style={styles.emptyDay}>
                <Ionicons name="cafe-outline" size={28} color="#9ca3af" />
                <Text style={styles.emptyDayText}>Sin clases el {DIAS[diaSel - 1].toLowerCase()}</Text>
              </View>
            ) : (
              delDia.map((c) => (
                <View key={c.id ?? `${c.dia}-${c.hora_inicio}`} style={styles.claseCard}>
                  <View style={styles.claseHoras}>
                    <Text style={styles.claseHora}>{c.hora_inicio}</Text>
                    <Text style={styles.claseHoraFin}>{c.hora_fin}</Text>
                  </View>
                  <View style={[styles.colorBar, { backgroundColor: c.color ?? "#324F40" }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.claseMateria}>{c.materia}</Text>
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
                  </View>
                </View>
              ))
            )}

            <TouchableOpacity style={styles.addButton} onPress={() => setBorrador(clases.map((c) => ({ ...c })))}>
              <Ionicons name="create-outline" size={20} color="#324F40" />
              <Text style={styles.addButtonText}>Editar horario</Text>
            </TouchableOpacity>

            {/* Recordatorios */}
            <View style={styles.reminderCard}>
              <View style={styles.reminderRow}>
                <Ionicons name="notifications-outline" size={22} color="#1B4079" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.reminderTitle}>Avisos antes de cada clase</Text>
                  <Text style={styles.reminderText}>
                    {notificacionesDisponibles
                      ? "Te llega una notificación aunque la app esté cerrada."
                      : "Disponible en la app del teléfono."}
                  </Text>
                </View>
                <Switch
                  value={ajustes.activos}
                  disabled={!notificacionesDisponibles}
                  onValueChange={(v) => cambiarAjustes({ ...ajustes, activos: v })}
                  trackColor={{ true: "#324F40", false: "#d1d5db" }}
                  thumbColor="#fff"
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
      </ScrollView>

      {/* Elegir origen de la imagen */}
      <Modal visible={menuEscaner} transparent animationType="fade" onRequestClose={() => setMenuEscaner(false)}>
        <Pressable style={styles.sheetOverlay} onPress={() => setMenuEscaner(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Escanear horario</Text>
            <View style={styles.sheetOptions}>
              {Platform.OS !== "web" && (
                <SheetOption icon="camera" label="Tomar foto" color="#1B4079" onPress={() => escanear("camara")} />
              )}
              <SheetOption icon="images" label="Galería o captura" color="#324F40" onPress={() => escanear("galeria")} />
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
        <Ionicons name={icon} size={26} color="#fff" />
      </View>
      <Text style={styles.sheetOptionLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F4F5F0" },
  loading: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#F4F5F0" },
  content: { padding: 16, paddingBottom: 40, width: "100%", maxWidth: 720, alignSelf: "center" },

  nextCard: { borderRadius: 16, padding: 18, marginBottom: 14 },
  nextLabel: { color: "rgba(255,255,255,0.8)", fontSize: 12, fontWeight: "800", letterSpacing: 1 },
  nextMateria: { color: "#fff", fontSize: 22, fontWeight: "bold", marginTop: 4 },
  nextMeta: { color: "rgba(255,255,255,0.9)", marginTop: 4 },

  scanCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#e5e7eb",
    marginBottom: 16,
  },
  scanIcon: { width: 50, height: 50, borderRadius: 14, backgroundColor: "#324F40", justifyContent: "center", alignItems: "center" },
  scanTitle: { fontSize: 16, fontWeight: "bold", color: "#1B4079" },
  scanText: { color: "#6b7280", fontSize: 13, marginTop: 2 },

  daysRow: { flexDirection: "row", justifyContent: "space-between", marginBottom: 12 },
  dayChip: { flex: 1, marginHorizontal: 2, paddingVertical: 8, borderRadius: 12, alignItems: "center", backgroundColor: "#fff" },
  dayChipActive: { backgroundColor: "#324F40" },
  dayChipText: { fontWeight: "700", color: "#374151", fontSize: 13 },
  dayChipTextActive: { color: "#fff" },
  dayDot: { width: 5, height: 5, borderRadius: 3, marginTop: 4, backgroundColor: "transparent" },

  emptyDay: { alignItems: "center", paddingVertical: 30, gap: 6 },
  emptyDayText: { color: "#9ca3af" },

  claseCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
  },
  claseHoras: { width: 48, alignItems: "flex-end" },
  claseHora: { fontWeight: "800", color: "#1f2937" },
  claseHoraFin: { color: "#9ca3af", fontSize: 12 },
  colorBar: { width: 4, alignSelf: "stretch", borderRadius: 2 },
  claseMateria: { fontWeight: "700", color: "#1f2937", fontSize: 15 },
  claseMeta: { color: "#6b7280", fontSize: 13, marginTop: 2 },

  addButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12, marginTop: 4 },
  addButtonText: { color: "#324F40", fontWeight: "700" },
  manualLink: { alignItems: "center", paddingVertical: 8 },
  manualLinkText: { color: "#324F40", textDecorationLine: "underline" },

  reminderCard: { backgroundColor: "#fff", borderRadius: 16, padding: 14, marginTop: 8 },
  reminderRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  reminderTitle: { fontWeight: "700", color: "#1f2937" },
  reminderText: { color: "#6b7280", fontSize: 12, marginTop: 2 },
  minutesRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  minuteChip: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center", backgroundColor: "#f1f5f9" },
  minuteChipActive: { backgroundColor: "#1B4079" },
  minuteText: { fontWeight: "600", color: "#374151" },
  minuteTextActive: { color: "#fff" },

  reviewBanner: {
    flexDirection: "row",
    gap: 10,
    backgroundColor: "#eef3e3",
    borderLeftWidth: 4,
    borderLeftColor: "#324F40",
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
  },
  reviewTitle: { fontWeight: "800", color: "#324F40", fontSize: 16 },
  reviewText: { color: "#374151", marginTop: 2 },
  reviewAviso: { color: "#8B5E3C", marginTop: 6, fontSize: 13 },
  reviewDay: { marginBottom: 12 },
  reviewDayTitle: { fontWeight: "800", color: "#1B4079", marginBottom: 6 },
  reviewItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 12,
    marginBottom: 6,
  },

  footer: { flexDirection: "row", gap: 10, padding: 12, backgroundColor: "#fff", borderTopWidth: 1, borderColor: "#e5e7eb" },
  footerButton: { flex: 1, paddingVertical: 14, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  footerOutline: { borderWidth: 1, borderColor: "#d1d5db" },
  footerOutlineText: { fontWeight: "700", color: "#374151" },
  footerPrimary: { backgroundColor: "#324F40" },
  footerPrimaryText: { fontWeight: "700", color: "#fff" },

  sheetOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 30,
    borderTopWidth: 4,
    borderTopColor: "#324F40",
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
  },
  sheetHandle: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: "#d1d5db", marginBottom: 12 },
  sheetTitle: { fontSize: 18, fontWeight: "bold", color: "#1B4079", marginBottom: 16 },
  sheetOptions: { flexDirection: "row", justifyContent: "space-around" },
  sheetOption: { alignItems: "center", gap: 8 },
  sheetOptionIcon: { width: 60, height: 60, borderRadius: 30, justifyContent: "center", alignItems: "center" },
  sheetOptionLabel: { color: "#1f2937", fontWeight: "600" },
  sheetHint: { textAlign: "center", color: "#6b7280", fontSize: 12, marginTop: 18 },

  input: { backgroundColor: "#f1f5f9", borderRadius: 10, padding: 12, marginBottom: 10 },
  inputRow: { flexDirection: "row", gap: 10 },
  formDays: { flexDirection: "row", gap: 4, marginBottom: 10 },
  formDay: { flex: 1, paddingVertical: 8, borderRadius: 10, alignItems: "center", backgroundColor: "#f1f5f9" },
  formError: { color: "#EF3340", marginBottom: 6 },
});
