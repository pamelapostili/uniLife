import { supabase } from "./supabase";
import { normalizarGrupoHorario } from "./grupo-horario";

export type Profesor = {
  id: string;
  nombre: string;
  carrera: string | null;
  materias: string[];
  materias_info: MateriaInfo[];
  correo_institucional: string | null;
  horario_asesoria: string | null;
  lugar_asesoria: string | null;
  contacto_url: string | null;
  materiales: string[];
  publicado: boolean;
  actualizado_at: string;
};

export type MateriaInfo = { nombre: string; grado?: string; grupo?: string; tutor?: string; codigo: string; classroom_url: string };
export type MateriaDetectada = { clave: string; materia: string; grado: string; grupo: string; tutor: string; profesor: string | null };

export type ProfesorInput = Omit<Profesor, "id" | "actualizado_at"> & {
  id?: string;
  actualizado_por: string;
};

export async function esAdminProfesores(userId: string) {
  const { data, error } = await supabase
    .from("profesores_admins")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function cargarProfesoresAdmin() {
  const { data, error } = await supabase
    .from("profesores")
    .select("*")
    .order("nombre", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((profesor: any) => ({
    ...profesor,
    materias_info: (profesor.materias_info ?? []).map((materia: MateriaInfo) => ({ ...materia, ...normalizarGrupoHorario(materia.grado, materia.grupo) })),
  })) as Profesor[];
}

export async function cargarMateriasDetectadas() {
  const { data, error } = await supabase
    .from("materias_detectadas")
    .select("clave,materia,grado,grupo,tutor,profesor,ultima_deteccion")
    .order("ultima_deteccion", { ascending: false });
  if (error) throw error;
  const unicas = new Map<string, MateriaDetectada>();
  for (const materia of data ?? []) {
    const seccion = normalizarGrupoHorario(materia.grado, materia.grupo);
    const normalizada = { ...materia, ...seccion, grado: seccion.grado ?? "", grupo: seccion.grupo ?? "" } as MateriaDetectada;
    const claveNormalizada = [materia.materia, materia.profesor ?? "", normalizada.grado, normalizada.grupo, materia.tutor ?? ""].map(claveProfesor).join("::");
    if (!unicas.has(claveNormalizada)) unicas.set(claveNormalizada, normalizada);
  }
  return [...unicas.values()].sort((a, b) => a.materia.localeCompare(b.materia, "es-MX"));
}

export async function cargarProfesoresVerificados() {
  const { data, error } = await supabase
    .from("profesores")
    .select("*")
    .eq("publicado", true)
    .order("nombre", { ascending: true });
  if (error) throw error;
  return (data ?? []).map((profesor: any) => ({
    ...profesor,
    materias_info: (profesor.materias_info ?? []).map((materia: MateriaInfo) => ({ ...materia, ...normalizarGrupoHorario(materia.grado, materia.grupo) })),
  })) as Profesor[];
}

export async function guardarProfesor(profesor: ProfesorInput) {
  const { error } = await supabase.from("profesores").upsert({
    ...profesor,
    actualizado_at: new Date().toISOString(),
  });
  if (error) throw error;
}

export async function registrarMateriasDetectadas(items: Array<{ materia: string; grado?: string | null; grupo?: string | null; tutor?: string | null; profesor: string | null }>) {
  const unicas = new Map<string, { clave: string; materia: string; grado: string; grupo: string; tutor: string; profesor: string | null }>();
  for (const item of items) {
    const materia = item.materia.trim();
    if (!materia) continue;
    const profesor = item.profesor?.trim() || null;
    const grado = item.grado?.trim() || "";
    const grupo = item.grupo?.trim() || "";
    const tutor = item.tutor?.trim() || "";
    const base = `${claveProfesor(materia)}::${claveProfesor(profesor ?? "")}`;
    const clave = `${base}${grado ? `::grado=${claveProfesor(grado)}` : ""}${grupo ? `::grupo=${claveProfesor(grupo)}` : ""}${tutor ? `::tutor=${claveProfesor(tutor)}` : ""}`;
    unicas.set(clave, { clave, materia, grado, grupo, tutor, profesor });
  }
  if (!unicas.size) return;
  const { error } = await supabase.rpc("registrar_materias_detectadas", { p_items: [...unicas.values()] });
  if (error) throw error;
}

/** Normaliza títulos, acentos y mayúsculas para vincular la ficha a la clase del horario. */
export function claveProfesor(nombre: string) {
  return nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("es-MX")
    .replace(/\b(doctor|doctora|dr|dra|maestro|maestra|mtro|mtra|ingeniero|ingeniera|ing)\.?\s*/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}
