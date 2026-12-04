import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { UniLifeTheme } from "@/constants/theme";
import { supabase } from "./supabase";
import { registrarMateriasDetectadas } from "./profesores";
import { normalizarGrupoHorario } from "./grupo-horario";

export type Clase = {
  id?: string;
  materia: string;
  grado: string | null;
  grupo: string | null;
  tutor: string | null;
  profesor: string | null;
  salon: string | null;
  dia: number; // 1 = lunes ... 7 = domingo
  hora_inicio: string; // "HH:MM"
  hora_fin: string;
  color?: string | null;
};

export type ResultadoEscaneo = {
  es_horario: boolean;
  aviso: string;
  clases: Clase[];
};

export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const DIAS_CORTOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** Paleta de la app para distinguir materias. */
const COLORES = [
  UniLifeTheme.brand.primary,
  UniLifeTheme.brand.secondary,
  UniLifeTheme.brand.blue,
  UniLifeTheme.brand.pink,
  UniLifeTheme.brand.amber,
  UniLifeTheme.brand.accent,
  UniLifeTheme.brand.primaryDark,
  UniLifeTheme.brand.gradient[1],
];

export const notificacionesDisponibles = Platform.OS !== "web";

/** Día de hoy en formato 1 = lunes ... 7 = domingo. */
export function diaDeHoy(fecha = new Date()) {
  const d = fecha.getDay();
  return d === 0 ? 7 : d;
}

export function hhmm(time: string) {
  return time.slice(0, 5);
}

function aMinutos(time: string) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

/** Normaliza "7:00", "07:00:00", etc. a "HH:MM"; null si no es una hora válida. */
export function normalizarHora(time: string): string | null {
  const match = time.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Misma materia = mismo color, en cualquier día. */
export function asignarColores(clases: Clase[]): Clase[] {
  const porMateria = new Map<string, string>();
  return clases.map((c) => {
    const key = c.materia.trim().toLowerCase();
    if (!porMateria.has(key)) porMateria.set(key, COLORES[porMateria.size % COLORES.length]);
    return { ...c, color: porMateria.get(key)! };
  });
}

export function ordenarClases(clases: Clase[]) {
  return [...clases].sort((a, b) => a.dia - b.dia || aMinutos(a.hora_inicio) - aMinutos(b.hora_inicio));
}

/** La clase en curso o la siguiente de la semana, a partir de ahora. */
export function proximaClase(clases: Clase[], ahora = new Date()) {
  if (!clases.length) return null;
  const hoy = diaDeHoy(ahora);
  const minutosAhora = ahora.getHours() * 60 + ahora.getMinutes();

  for (let offset = 0; offset < 7; offset++) {
    const dia = ((hoy - 1 + offset) % 7) + 1;
    const delDia = ordenarClases(clases.filter((c) => c.dia === dia));
    for (const c of delDia) {
      if (offset > 0 || aMinutos(c.hora_fin) > minutosAhora) {
        const enCurso = offset === 0 && aMinutos(c.hora_inicio) <= minutosAhora;
        return { clase: c, enCurso, esHoy: offset === 0, esManana: offset === 1 };
      }
    }
  }
  return null;
}

export async function cargarHorario(userId: string) {
  const { data, error } = await supabase
    .from("horario_clases")
    .select("id, materia, grado, grupo, tutor, profesor, salon, dia, hora_inicio, hora_fin, color")
    .eq("user_id", userId)
    .order("dia")
    .order("hora_inicio");

  if (error) throw error;
  return (data ?? []).map((c: any) => ({ ...c, ...normalizarGrupoHorario(c.grado, c.grupo), hora_inicio: hhmm(c.hora_inicio), hora_fin: hhmm(c.hora_fin) })) as Clase[];
}

/** Manda una imagen o PDF a la Edge Function para leer el horario. */
export async function escanearHorario(base64: string, mediaType: string): Promise<ResultadoEscaneo> {
  const { data, error } = await supabase.functions.invoke("escanear-horario", {
    body: { image: base64, mediaType },
  });

  if (error) {
    // El cuerpo del error trae el mensaje en español que regresa la función.
    let mensaje = "No se pudo leer el horario. Intenta de nuevo.";
    try {
      const body = await (error as any).context?.json?.();
      if (body?.error) mensaje = body.error;
    } catch {}
    throw new Error(mensaje);
  }

  const clases: Clase[] = [];
  for (const c of data?.clases ?? []) {
    const inicio = normalizarHora(String(c.hora_inicio ?? ""));
    const fin = normalizarHora(String(c.hora_fin ?? ""));
    if (!c.materia || !inicio || !fin || !(c.dia >= 1 && c.dia <= 7)) continue;
    const seccion = normalizarGrupoHorario(c.grado, c.grupo);
    clases.push({
      materia: String(c.materia).trim(),
      ...seccion,
      tutor: c.tutor?.trim() || null,
      profesor: c.profesor?.trim() || null,
      salon: c.salon?.trim() || null,
      dia: c.dia,
      hora_inicio: inicio,
      hora_fin: fin,
    });
  }

  return { es_horario: !!data?.es_horario, aviso: data?.aviso ?? "", clases: asignarColores(ordenarClases(clases)) };
}

/** Reemplaza todo el horario del usuario por estas clases. */
export async function guardarHorario(userId: string, clases: Clase[]) {
  const { error: delError } = await supabase.from("horario_clases").delete().eq("user_id", userId);
  if (delError) throw delError;

  if (!clases.length) return [];

  const clasesNormalizadas = clases.map((clase) => ({ ...clase, ...normalizarGrupoHorario(clase.grado, clase.grupo) }));
  const { data, error } = await supabase
    .from("horario_clases")
    .insert(
      asignarColores(clasesNormalizadas).map((c) => ({
        user_id: userId,
        materia: c.materia,
        grado: c.grado?.trim() || null,
        grupo: c.grupo?.trim() || null,
        tutor: c.tutor?.trim() || null,
        profesor: c.profesor || null,
        salon: c.salon || null,
        dia: c.dia,
        hora_inicio: c.hora_inicio,
        hora_fin: c.hora_fin,
        color: c.color,
      }))
    )
    .select("id, materia, grado, grupo, tutor, profesor, salon, dia, hora_inicio, hora_fin, color");

  if (error) throw error;
  try {
    await registrarMateriasDetectadas(clasesNormalizadas.map((c) => ({ materia: c.materia, grado: c.grado, grupo: c.grupo, tutor: c.tutor, profesor: c.profesor })));
  } catch (e) {
    console.warn("[materias_detectadas] No se pudieron registrar las materias del horario.", e);
  }
  return (data ?? []).map((c: any) => ({ ...c, ...normalizarGrupoHorario(c.grado, c.grupo), hora_inicio: hhmm(c.hora_inicio), hora_fin: hhmm(c.hora_fin) })) as Clase[];
}

// ---------- Recordatorios ----------

const AJUSTES_KEY = "unilife.horario.recordatorios";

export type AjustesRecordatorio = { activos: boolean; minutosAntes: number };

export async function leerAjustesRecordatorio(): Promise<AjustesRecordatorio> {
  try {
    const raw = await AsyncStorage.getItem(AJUSTES_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { activos: false, minutosAntes: 10 };
}

export async function guardarAjustesRecordatorio(ajustes: AjustesRecordatorio) {
  await AsyncStorage.setItem(AJUSTES_KEY, JSON.stringify(ajustes));
}

if (notificacionesDisponibles) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function pedirPermisoNotificaciones() {
  if (!notificacionesDisponibles) return false;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("clases", {
      name: "Recordatorios de clases",
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  const actual = await Notifications.getPermissionsAsync();
  if (actual.granted) return true;
  const pedido = await Notifications.requestPermissionsAsync();
  return pedido.granted;
}

async function cancelarRecordatorios() {
  const programadas = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    programadas
      .filter((n) => (n.content.data as any)?.tipo === "clase")
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier))
  );
}

/** Vuelve a programar un aviso semanal por cada clase (o los quita si están apagados). */
export async function programarRecordatorios(clases: Clase[], ajustes: AjustesRecordatorio) {
  if (!notificacionesDisponibles) return;
  await cancelarRecordatorios();
  if (!ajustes.activos) return;

  const minutosSemana = 7 * 24 * 60;

  for (const c of clases) {
    // Minuto de la semana (0 = lunes 00:00) en que debe sonar el aviso; puede caer el día anterior.
    let t = (c.dia - 1) * 24 * 60 + aMinutos(c.hora_inicio) - ajustes.minutosAntes;
    t = ((t % minutosSemana) + minutosSemana) % minutosSemana;

    const dia = Math.floor(t / (24 * 60)) + 1; // 1 = lunes
    const hour = Math.floor((t % (24 * 60)) / 60);
    const minute = t % 60;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${c.materia} en ${ajustes.minutosAntes} min`,
        body: [c.salon && `Salón ${c.salon}`, c.profesor, `${c.hora_inicio} – ${c.hora_fin}`]
          .filter(Boolean)
          .join(" · "),
        data: { tipo: "clase" },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday: (dia % 7) + 1, // expo: 1 = domingo, 2 = lunes ... 7 = sábado
        hour,
        minute,
        channelId: "clases",
      },
    });
  }
}
