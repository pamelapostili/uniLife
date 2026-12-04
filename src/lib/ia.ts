import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";

/**
 * Funciones de IA de UniLife. Todas llaman a la Edge Function "ia-unilife",
 * que usa Gemini; la clave nunca está en la app.
 */

export type PersonaIA = { id?: string; nombre: string; intereses: string[]; bio?: string | null };
export type Tip = { emoji: string; titulo: string; tip: string };

async function llamar<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("ia-unilife", { body });
  if (error) {
    let mensaje = "La IA no está disponible en este momento.";
    try {
      const detalle = await (error as any).context?.json?.();
      if (detalle?.error) mensaje = detalle.error;
    } catch {}
    throw new Error(mensaje);
  }
  return data as T;
}

const hoy = () => new Date().toISOString().slice(0, 10);

/** Consejo del día. Se guarda en el dispositivo para pedirlo solo una vez al día. */
export async function tipDelDia(userId: string, intereses: string[], forzar = false): Promise<Tip> {
  const key = `unilife:tip:${userId}`;
  if (!forzar) {
    try {
      const raw = await AsyncStorage.getItem(key);
      if (raw) {
        const guardado = JSON.parse(raw);
        if (guardado.fecha === hoy() && guardado.tip?.tip) return guardado.tip;
      }
    } catch {}
  }

  const tip = await llamar<Tip>({ accion: "tip", intereses, semilla: `${hoy()}-${Math.random().toString(36).slice(2, 6)}` });
  try {
    await AsyncStorage.setItem(key, JSON.stringify({ fecha: hoy(), tip }));
  } catch {}
  return tip;
}

/** Una frase por persona sugerida explicando por qué podrían conectar. Devuelve { id: razón }. */
export async function razonesDeConexion(yo: PersonaIA, personas: PersonaIA[]): Promise<Record<string, string>> {
  if (!personas.length) return {};
  const { conexiones } = await llamar<{ conexiones: { id: string; razon: string }[] }>({
    accion: "conexiones",
    yo,
    personas,
  });
  const mapa: Record<string, string> = {};
  for (const c of conexiones ?? []) if (c.id && c.razon) mapa[c.id] = c.razon;
  return mapa;
}

/** Tres ideas de primer mensaje para escribirle a alguien. */
export async function rompehielos(yo: PersonaIA, persona: PersonaIA): Promise<string[]> {
  const { mensajes } = await llamar<{ mensajes: string[] }>({ accion: "rompehielos", yo, persona });
  return (mensajes ?? []).filter(Boolean).slice(0, 3);
}
