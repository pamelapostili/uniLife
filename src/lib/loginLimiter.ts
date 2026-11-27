import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Límite de intentos de inicio de sesión en el dispositivo: tras
 * MAX_INTENTOS fallidos seguidos se bloquea el botón BLOQUEO_MS. Se guarda en
 * AsyncStorage para que recargar la página no lo reinicie. Supabase Auth
 * además aplica su propio límite de peticiones en el servidor.
 */
const KEY = "unilife:login-intentos";
const MAX_INTENTOS = 5;
const BLOQUEO_MS = 2 * 60 * 1000;

type Estado = { fallos: number; bloqueadoHasta: number };

async function leer(): Promise<Estado> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Sin almacenamiento: se trata como si no hubiera intentos previos.
  }
  return { fallos: 0, bloqueadoHasta: 0 };
}

async function guardar(estado: Estado) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(estado));
  } catch {
    // Ignorado a propósito.
  }
}

/** Segundos que faltan para poder volver a intentar (0 si no hay bloqueo). */
export async function segundosBloqueado(): Promise<number> {
  const { bloqueadoHasta } = await leer();
  return Math.max(0, Math.ceil((bloqueadoHasta - Date.now()) / 1000));
}

/** Registra un intento fallido y devuelve cuántos quedan antes del bloqueo. */
export async function registrarFallo(): Promise<number> {
  const estado = await leer();
  const fallos = estado.fallos + 1;
  if (fallos >= MAX_INTENTOS) {
    await guardar({ fallos: 0, bloqueadoHasta: Date.now() + BLOQUEO_MS });
    return 0;
  }
  await guardar({ fallos, bloqueadoHasta: 0 });
  return MAX_INTENTOS - fallos;
}

export async function reiniciarIntentos() {
  await guardar({ fallos: 0, bloqueadoHasta: 0 });
}
