import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Device from "expo-device";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { supabase } from "./supabase";

/**
 * Notificaciones push reales.
 * - Web / PWA: Web Push con claves VAPID; el service worker (public/sw.js) las muestra.
 * - Celular: Expo Push; requiere una compilación de la app (EAS), no funciona en Expo Go.
 * El envío lo hace la Edge Function "enviar-notificaciones" cuando ocurre algo en la base de datos.
 */

// Clave pública VAPID (es pública por diseño; la privada vive sólo en los secretos de Supabase).
export const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY
  ?? "BAkP1tsfN3ASNPbAEXGVszRcQ7AE9AGhxO4VJvnagkFxDqHb4eIl9hUsINPhX_3jI258LPWziGf1ZFxqgXeR2HQ";

export type CategoriaNotificacion = "mensajes" | "solicitudes" | "foros" | "seguidores" | "empleo" | "noticias";
export type Preferencias = Record<CategoriaNotificacion, boolean> & { carrera_empleo: string | null };

export const PREFERENCIAS_POR_DEFECTO: Preferencias = {
  mensajes: true, solicitudes: true, foros: true, seguidores: true, empleo: true, noticias: true, carrera_empleo: null,
};

export type EstadoPush = "activo" | "inactivo" | "bloqueado" | "no-soportado";

const isWeb = Platform.OS === "web" && typeof window !== "undefined";
// La persona apagó el push en este dispositivo: no se vuelve a registrar solo.
const APAGADO_KEY = "unilife:push:apagado";

function webPushSoportado() {
  return isWeb && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function base64UrlToUint8Array(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

async function registroServiceWorker() {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) return navigator.serviceWorker.ready;
  // El registro normal ocurre en public/index.html; esto cubre el caso en que aún no exista.
  const basePath = window.location.pathname.startsWith("/uniLife-aparte") ? "/uniLife-aparte" : "";
  await navigator.serviceWorker.register(`${basePath}/sw.js`);
  return navigator.serviceWorker.ready;
}

function projectId() {
  return Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
}

/** Estado actual en este dispositivo, sin pedir permisos. */
export async function estadoPush(): Promise<EstadoPush> {
  const apagado = (await AsyncStorage.getItem(APAGADO_KEY)) === "1";
  if (isWeb) {
    if (!webPushSoportado()) return "no-soportado";
    if (Notification.permission === "denied") return "bloqueado";
    if (Notification.permission !== "granted" || apagado) return "inactivo";
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub ? "activo" : "inactivo";
  }
  if (!Device.isDevice) return "no-soportado";
  const permisos = await Notifications.getPermissionsAsync();
  if (permisos.granted) return apagado ? "inactivo" : "activo";
  return permisos.canAskAgain ? "inactivo" : "bloqueado";
}

async function guardarDispositivo(userId: string, plataforma: "web" | "expo", token: string, suscripcion: unknown) {
  const { error } = await supabase.from("push_dispositivos").upsert(
    { user_id: userId, plataforma, token, suscripcion, actualizado: new Date().toISOString() },
    { onConflict: "token" },
  );
  if (error) throw new Error(error.message);
}

/**
 * Activa el push en este dispositivo y lo guarda en Supabase.
 * `pedirPermiso` debe ser true sólo cuando la persona tocó un botón (los navegadores lo exigen).
 */
export async function activarPush(userId: string, pedirPermiso = true): Promise<EstadoPush> {
  if (!pedirPermiso && (await AsyncStorage.getItem(APAGADO_KEY)) === "1") return "inactivo";
  const resultado = await registrar(userId, pedirPermiso);
  if (resultado === "activo") await AsyncStorage.removeItem(APAGADO_KEY);
  return resultado;
}

async function registrar(userId: string, pedirPermiso: boolean): Promise<EstadoPush> {
  if (isWeb) {
    if (!webPushSoportado()) return "no-soportado";
    if (Notification.permission !== "granted") {
      if (!pedirPermiso) return "inactivo";
      const permiso = await Notification.requestPermission();
      if (permiso !== "granted") return permiso === "denied" ? "bloqueado" : "inactivo";
    }
    const reg = await registroServiceWorker();
    const sub = (await reg.pushManager.getSubscription())
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToUint8Array(VAPID_PUBLIC_KEY) });
    const json = sub.toJSON();
    await guardarDispositivo(userId, "web", sub.endpoint, { endpoint: json.endpoint, keys: json.keys });
    return "activo";
  }

  if (!Device.isDevice) return "no-soportado";
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("default", {
      name: "Mensajes y novedades",
      importance: Notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: "#17B97F",
    });
  }
  let permisos = await Notifications.getPermissionsAsync();
  if (!permisos.granted) {
    if (!pedirPermiso || !permisos.canAskAgain) return permisos.canAskAgain ? "inactivo" : "bloqueado";
    permisos = await Notifications.requestPermissionsAsync();
    if (!permisos.granted) return permisos.canAskAgain ? "inactivo" : "bloqueado";
  }
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
  await guardarDispositivo(userId, "expo", token, null);
  return "activo";
}

/** Deja de recibir push en este dispositivo. */
export async function desactivarPush(): Promise<void> {
  await AsyncStorage.setItem(APAGADO_KEY, "1");
  if (isWeb) {
    if (!webPushSoportado()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      await supabase.from("push_dispositivos").delete().eq("token", sub.endpoint);
      await sub.unsubscribe();
    }
    return;
  }
  if (!Device.isDevice) return;
  try {
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: projectId() });
    await supabase.from("push_dispositivos").delete().eq("token", token);
  } catch {
    // Sin token no hay nada que borrar.
  }
}

export async function cargarPreferencias(userId: string): Promise<Preferencias> {
  const { data } = await supabase.from("preferencias_notificaciones")
    .select("mensajes, solicitudes, foros, seguidores, empleo, noticias, carrera_empleo")
    .eq("user_id", userId).maybeSingle();
  return { ...PREFERENCIAS_POR_DEFECTO, ...(data ?? {}) };
}

export async function guardarPreferencias(userId: string, cambios: Partial<Preferencias>) {
  const actuales = await cargarPreferencias(userId);
  const { error } = await supabase.from("preferencias_notificaciones").upsert(
    { user_id: userId, ...actuales, ...cambios, actualizado: new Date().toISOString() },
    { onConflict: "user_id" },
  );
  if (error) throw new Error(error.message);
}
