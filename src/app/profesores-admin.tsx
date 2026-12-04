import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { pageCardStyle } from "../components/pageCard";
import PageFooter from "../components/PageFooter";
import { UniLifeTheme } from "../constants/theme";
import { cargarMateriasDetectadas, cargarProfesoresAdmin, claveProfesor, esAdminProfesores, guardarProfesor, type MateriaDetectada, type MateriaInfo, type Profesor } from "../lib/profesores";
import { useUser } from "../lib/user-context";

type Formulario = {
  nombre: string;
  carrera: string;
  materias_info: MateriaInfo[];
  correo_institucional: string;
  horario_asesoria: string;
  lugar_asesoria: string;
  contacto_url: string;
  materiales: string;
  publicado: boolean;
};

const FORM_VACIO: Formulario = {
  nombre: "",
  carrera: "",
  materias_info: [],
  correo_institucional: "",
  horario_asesoria: "",
  lugar_asesoria: "",
  contacto_url: "",
  materiales: "",
  publicado: false,
};

function lista(texto: string) {
  return Array.from(new Set(texto.split(/[,\n]/).map((item) => item.trim()).filter(Boolean)));
}

export default function ProfesoresAdminScreen() {
  const { user } = useUser();
  const router = useRouter();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [esAdmin, setEsAdmin] = useState(false);
  const [profesores, setProfesores] = useState<Profesor[]>([]);
  const [materiasDetectadas, setMateriasDetectadas] = useState<MateriaDetectada[]>([]);
  const [formVisible, setFormVisible] = useState(false);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState<Formulario>(FORM_VACIO);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");

  async function cargar() {
    if (!user) return;
    setCargando(true);
    setError("");
    try {
      const permitido = await esAdminProfesores(user.id);
      setEsAdmin(permitido);
      if (!permitido) {
        setProfesores([]);
        return;
      }
      setProfesores(await cargarProfesoresAdmin());
      setMateriasDetectadas(await cargarMateriasDetectadas());
    } catch (e: any) {
      setError(e.message ?? "No se pudieron cargar las fichas. Revisa que se haya ejecutado sql/profesores.sql en Supabase.");
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
    void cargar();
  }, [user]);

  function abrirNuevaFicha() {
    setEditandoId(null);
    setForm(FORM_VACIO);
    setAviso("");
    setFormVisible(true);
  }

  function editar(profesor: Profesor) {
    setEditandoId(profesor.id);
    setForm({
      nombre: profesor.nombre,
      carrera: profesor.carrera ?? "",
      materias_info: profesor.materias_info ?? profesor.materias.map((nombre) => ({ nombre, codigo: "", classroom_url: "" })),
      correo_institucional: profesor.correo_institucional ?? "",
      horario_asesoria: profesor.horario_asesoria ?? "",
      lugar_asesoria: profesor.lugar_asesoria ?? "",
      contacto_url: profesor.contacto_url ?? "",
      materiales: profesor.materiales.join("\n"),
      publicado: profesor.publicado,
    });
    setAviso("");
    setFormVisible(true);
  }

  function abrirMateriaDetectada(detectada: MateriaDetectada) {
    const profesor = detectada.profesor
      ? profesores.find((item) => claveProfesor(item.nombre) === claveProfesor(detectada.profesor!))
      : undefined;
    const materiasInfo = profesor?.materias_info ?? profesor?.materias.map((nombre) => ({ nombre, codigo: "", classroom_url: "" })) ?? [];
    const mismaSeccion = (materia: MateriaInfo) => claveProfesor(materia.grado ?? "") === claveProfesor(detectada.grado ?? "") && claveProfesor(materia.grupo ?? "") === claveProfesor(detectada.grupo ?? "") && claveProfesor(materia.tutor ?? "") === claveProfesor(detectada.tutor ?? "");
    const yaIncluida = materiasInfo.some((materia) => claveProfesor(materia.nombre) === claveProfesor(detectada.materia) && mismaSeccion(materia));
    setEditandoId(profesor?.id ?? null);
    setForm({
      ...(profesor ? {
        nombre: profesor.nombre,
        carrera: profesor.carrera ?? "",
        correo_institucional: profesor.correo_institucional ?? "",
        horario_asesoria: profesor.horario_asesoria ?? "",
        lugar_asesoria: profesor.lugar_asesoria ?? "",
        contacto_url: profesor.contacto_url ?? "",
        materiales: profesor.materiales.join("\n"),
        publicado: profesor.publicado,
      } : { ...FORM_VACIO, nombre: detectada.profesor ?? "" }),
      materias_info: yaIncluida ? materiasInfo : [...materiasInfo, { nombre: detectada.materia, grado: detectada.grado ?? "", grupo: detectada.grupo ?? "", tutor: detectada.tutor ?? "", codigo: "", classroom_url: "" }],
    });
    setError("");
    setAviso("");
    setFormVisible(true);
  }

  async function guardar() {
    if (!user) return;
    if (!form.nombre.trim()) {
      setError("Escribe el nombre del profesor.");
      return;
    }
    setGuardando(true);
    setError("");
    try {
      await guardarProfesor({
        ...(editandoId ? { id: editandoId } : {}),
        nombre: form.nombre.trim(),
        carrera: form.carrera.trim() || null,
        materias: form.materias_info.map((materia) => materia.nombre.trim()).filter(Boolean),
        materias_info: form.materias_info.filter((materia) => materia.nombre.trim()),
        correo_institucional: form.correo_institucional.trim() || null,
        horario_asesoria: form.horario_asesoria.trim() || null,
        lugar_asesoria: form.lugar_asesoria.trim() || null,
        contacto_url: form.contacto_url.trim() || null,
        materiales: lista(form.materiales),
        publicado: form.publicado,
        actualizado_por: user.id,
      });
      setFormVisible(false);
      setAviso(editandoId ? "Ficha actualizada." : "Ficha agregada.");
      await cargar();
    } catch (e: any) {
      setError(e.message ?? "No se pudo guardar la ficha.");
    } finally {
      setGuardando(false);
    }
  }

  function campo(clave: keyof Formulario, etiqueta: string, ayuda: string, placeholder: string, multiline = false) {
    const valor = form[clave];
    if (typeof valor !== "string") return null;
    return (
      <View style={{ marginBottom: 12 }} key={clave}>
        <Text style={{ color: palette.text, fontWeight: "700" }}>{etiqueta}</Text>
        <Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 2, marginBottom: 6 }}>{ayuda}</Text>
        <TextInput
          value={valor}
          onChangeText={(next) => setForm((prev) => ({ ...prev, [clave]: next }))}
          placeholder={placeholder}
          placeholderTextColor={palette.textMuted}
          multiline={multiline}
          autoCapitalize={clave.includes("url") || clave.includes("correo") ? "none" : "sentences"}
          keyboardType={clave.includes("correo") ? "email-address" : "default"}
          style={{ minHeight: multiline ? 92 : 46, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.background, borderRadius: 10, padding: 11, color: palette.text, textAlignVertical: multiline ? "top" : "center" }}
        />
      </View>
    );
  }

  if (cargando) {
    return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: palette.background }}><ActivityIndicator size="large" color={UniLifeTheme.brand.primary} /></View>;
  }

  if (!esAdmin) {
    return (
      <View style={[{ flex: 1, padding: 24, alignItems: "center", justifyContent: "center", backgroundColor: palette.background }, pageCardStyle(palette)]}>
        <Ionicons name="lock-closed-outline" size={36} color={palette.textMuted} />
        <Text style={{ color: palette.text, fontSize: 20, fontWeight: "800", marginTop: 12 }}>Acceso de administración</Text>
        <Text style={{ color: palette.textMuted, textAlign: "center", marginTop: 8 }}>Esta sección es solo para cuentas autorizadas. Una persona responsable puede agregarte desde Supabase.</Text>
        <TouchableOpacity onPress={() => router.replace("/perfil")} style={{ backgroundColor: UniLifeTheme.brand.primary, borderRadius: 12, paddingHorizontal: 18, paddingVertical: 12, marginTop: 18 }}><Text style={{ color: "white", fontWeight: "700" }}>Volver al perfil</Text></TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView style={[{ flex: 1, backgroundColor: palette.background }, pageCardStyle(palette)]} contentContainerStyle={{ width: "100%", maxWidth: 820, alignSelf: "center", padding: 20, paddingBottom: 40 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 8 }}>
        <TouchableOpacity onPress={() => formVisible ? setFormVisible(false) : router.replace("/perfil")} accessibilityRole="button" accessibilityLabel={formVisible ? "Volver a materias detectadas" : "Volver al perfil"}><Ionicons name="arrow-back" size={22} color={palette.text} /></TouchableOpacity>
        <View style={{ flex: 1 }}><Text style={{ color: palette.text, fontSize: 24, fontWeight: "800" }}>Profesores</Text><Text style={{ color: palette.textMuted, marginTop: 3 }}>Administra y publica las fichas que quieras mostrar en los horarios.</Text></View>
      </View>

      {!!aviso && <Text style={{ color: UniLifeTheme.brand.primary, marginVertical: 10, fontWeight: "700" }}>{aviso}</Text>}
      {!!error && <Text style={{ color: UniLifeTheme.swatches.hex_ef3340, marginVertical: 10 }}>{error}</Text>}

      {!formVisible ? (
        <>
          <Text style={{ color: palette.text, fontSize: 17, fontWeight: "800", marginTop: 14, marginBottom: 4 }}>Materias detectadas ({materiasDetectadas.length})</Text>
          <Text style={{ color: palette.textMuted, fontSize: 12, marginBottom: 10 }}>Selecciona una materia para completar o editar la ficha de su profesor.</Text>
          {materiasDetectadas.map((materia) => {
            const ficha = materia.profesor ? profesores.find((item) => claveProfesor(item.nombre) === claveProfesor(materia.profesor!)) : undefined;
            const tieneInfo = ficha?.materias_info?.some((item) => claveProfesor(item.nombre) === claveProfesor(materia.materia) && claveProfesor(item.grado ?? "") === claveProfesor(materia.grado ?? "") && claveProfesor(item.grupo ?? "") === claveProfesor(materia.grupo ?? "") && claveProfesor(item.tutor ?? "") === claveProfesor(materia.tutor ?? ""));
            return (
              <TouchableOpacity key={materia.clave} onPress={() => abrirMateriaDetectada(materia)} style={{ backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Ionicons name={tieneInfo ? "checkmark-circle" : "book-outline"} size={21} color={tieneInfo ? UniLifeTheme.brand.primary : palette.textMuted} />
                <View style={{ flex: 1 }}><Text style={{ color: palette.text, fontWeight: "800" }}>{materia.materia}{materia.grado || materia.grupo ? ` · ${materia.grado}${materia.grupo ? materia.grupo : ""}` : ""}</Text><Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 2 }}>{materia.profesor || "Profesor no detectado"}{materia.tutor ? ` · Tutor: ${materia.tutor}` : ""} · {tieneInfo ? "Ficha con información" : "Completar ficha"}</Text></View>
                <Ionicons name="chevron-forward" size={18} color={palette.textMuted} />
              </TouchableOpacity>
            );
          })}
          {!materiasDetectadas.length && <Text style={{ color: palette.textMuted, marginBottom: 12 }}>Aún no hay materias guardadas desde horarios. Guarda un horario para que aparezcan aquí.</Text>}
          <TouchableOpacity onPress={abrirNuevaFicha} style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: UniLifeTheme.brand.primary, padding: 13, borderRadius: 12, marginVertical: 14 }}>
            <Ionicons name="person-add-outline" size={18} color="white" /><Text style={{ color: "white", fontWeight: "800" }}>Agregar profesor manualmente</Text>
          </TouchableOpacity>
        </>
      ) : (
        <View style={{ backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1, borderRadius: 16, padding: 16, marginVertical: 14 }}>
          <Text style={{ color: palette.text, fontSize: 18, fontWeight: "800", marginBottom: 14 }}>{editandoId ? "Editar ficha" : "Nueva ficha"}</Text>
          {campo("nombre", "Nombre del profesor *", "Escríbelo como aparece en el horario para vincular su ficha con sus clases.", "Ej. María López")}
          {campo("carrera", "Carrera o área", "Indica el programa académico o área a la que pertenece.", "Ej. Tecnologías de la Información")}
          <View style={{ marginBottom: 12 }}>
            <Text style={{ color: palette.text, fontWeight: "700", marginBottom: 5 }}>Materias, código y Classroom</Text>
            <Text style={{ color: palette.textMuted, fontSize: 12, marginBottom: 8 }}>El grado y el grupo se toman del horario escaneado. Agrega el código y Classroom correspondiente a cada materia.</Text>
            {form.materias_info.map((materia, index) => (
              <View key={index} style={{ borderWidth: 1, borderColor: palette.border, backgroundColor: palette.background, borderRadius: 10, padding: 10, marginBottom: 8 }}>
                {([
                  { key: "nombre", titulo: "Materia", ayuda: "Nombre exacto que aparece en el horario.", placeholder: "Ej. Desarrollo Móvil Integral" },
                  { key: "tutor", titulo: "Tutor del grupo", ayuda: "Nombre que aparece como tutor de este grupo en el horario.", placeholder: "Ej. María López" },
                  { key: "codigo", titulo: "Código de la materia", ayuda: "Clave oficial de la asignatura, si la tienes.", placeholder: "Ej. DSM-204" },
                  { key: "classroom_url", titulo: "Classroom de esta materia", ayuda: "Pega el enlace del salón virtual de esta asignatura y grupo.", placeholder: "https://classroom.google.com/..." },
                ] as const).map(({ key, titulo, ayuda, placeholder }) => (
                  <View key={key} style={{ marginBottom: 7 }}>
                    <Text style={{ color: palette.text, fontSize: 12, fontWeight: "700" }}>{titulo}</Text>
                    <Text style={{ color: palette.textMuted, fontSize: 11, marginTop: 1 }}>{ayuda}</Text>
                    <TextInput value={materia[key] ?? ""} onChangeText={(value) => setForm((prev) => ({ ...prev, materias_info: prev.materias_info.map((item, i) => i === index ? { ...item, [key]: value } : item) }))} placeholder={placeholder} placeholderTextColor={palette.textMuted} autoCapitalize={key === "classroom_url" ? "none" : "sentences"} style={{ minHeight: 42, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface, borderRadius: 9, color: palette.text, paddingHorizontal: 10, marginTop: 4 }} />
                  </View>
                ))}
                <TouchableOpacity onPress={() => setForm((prev) => ({ ...prev, materias_info: prev.materias_info.filter((_, i) => i !== index) }))} style={{ alignSelf: "flex-end", padding: 6 }}><Text style={{ color: UniLifeTheme.swatches.hex_ef3340, fontWeight: "700" }}>Quitar materia</Text></TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity onPress={() => setForm((prev) => ({ ...prev, materias_info: [...prev.materias_info, { nombre: "", grado: "", grupo: "", tutor: "", codigo: "", classroom_url: "" }] }))} style={{ alignItems: "center", padding: 11, borderRadius: 10, borderWidth: 1, borderColor: palette.border }}><Text style={{ color: UniLifeTheme.brand.primary, fontWeight: "700" }}>+ Agregar materia</Text></TouchableOpacity>
          </View>
          {campo("correo_institucional", "Correo institucional", "Correo universitario para contactar al profesor.", "profesor@universidad.edu")}
          {campo("horario_asesoria", "Horario de asesoría", "Días y horas en que atiende dudas fuera de clase.", "Ej. Martes y jueves, 12:00 a 14:00")}
          {campo("lugar_asesoria", "Lugar de asesoría", "Edificio, salón o cubículo donde da asesorías.", "Ej. Edificio B, cubículo 12")}
          {campo("contacto_url", "Enlace institucional", "Perfil del profesor en la universidad u otro contacto general. El enlace de Classroom va en la materia.", "https://...")}
          {campo("materiales", "Materiales oficiales", "Enlaces a guías, lecturas o recursos del profesor; uno por línea.", "Un enlace por línea", true)}
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16, borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 12, marginTop: 2 }}>
            <View style={{ flex: 1 }}><Text style={{ color: palette.text, fontWeight: "700" }}>Publicar ficha</Text><Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 3 }}>Si está desactivado, solo administración podrá verla.</Text></View>
            <Switch value={form.publicado} onValueChange={(publicado) => setForm((prev) => ({ ...prev, publicado }))} trackColor={{ true: UniLifeTheme.brand.secondary }} />
          </View>
          <View style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
            <TouchableOpacity onPress={() => setFormVisible(false)} style={{ flex: 1, padding: 12, alignItems: "center", borderRadius: 10, borderWidth: 1, borderColor: palette.border }}><Text style={{ color: palette.text, fontWeight: "700" }}>Cancelar</Text></TouchableOpacity>
            <TouchableOpacity onPress={guardar} disabled={guardando} style={{ flex: 1, padding: 12, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: UniLifeTheme.brand.primary }}>
              {guardando ? <ActivityIndicator color="white" /> : <Text style={{ color: "white", fontWeight: "800" }}>Guardar ficha</Text>}
            </TouchableOpacity>
          </View>
        </View>
      )}

      <Text style={{ color: palette.text, fontSize: 17, fontWeight: "800", marginTop: 8, marginBottom: 10 }}>Fichas registradas ({profesores.length})</Text>
      {profesores.length ? profesores.map((profesor) => (
          <View key={profesor.id} style={{ backgroundColor: palette.surface, borderColor: palette.border, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 10, flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: profesor.publicado ? UniLifeTheme.brand.primary : palette.surfaceMuted }}><Ionicons name={profesor.publicado ? "checkmark-circle" : "time-outline"} size={22} color={profesor.publicado ? "white" : palette.textMuted} /></View>
          <View style={{ flex: 1 }}><Text style={{ color: palette.text, fontWeight: "800" }}>{profesor.nombre}</Text><Text style={{ color: palette.textMuted, fontSize: 12, marginTop: 3 }}>{profesor.carrera || "Carrera no indicada"} · {profesor.publicado ? "Publicada" : "Borrador"}</Text></View>
          <TouchableOpacity onPress={() => editar(profesor)} accessibilityRole="button" accessibilityLabel={`Editar ficha de ${profesor.nombre}`}><Ionicons name="create-outline" size={21} color={UniLifeTheme.brand.primary} /></TouchableOpacity>
        </View>
      )) : <Text style={{ color: palette.textMuted }}>Todavía no hay fichas. Agrega la primera para empezar.</Text>}

      <PageFooter />
    </ScrollView>
  );
}
