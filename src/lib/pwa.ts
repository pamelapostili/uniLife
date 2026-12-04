import { useEffect, useState } from "react";
import { Platform } from "react-native";

/**
 * Utilidades de la PWA (sólo hacen algo en web). El registro del service
 * worker y la captura del aviso de instalación viven en public/index.html,
 * porque esos eventos pueden llegar antes de que cargue React; aquí sólo se
 * escuchan los eventos personalizados que ese script dispara.
 */
const isWeb = Platform.OS === "web" && typeof window !== "undefined";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __unilifeInstallPrompt?: InstallPromptEvent | null;
    __unilifeWaitingSW?: ServiceWorker | null;
  }
}

/** true si la app se abrió desde el ícono instalado (no desde el navegador). */
export function isStandalone(): boolean {
  if (!isWeb) return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    (navigator as any).standalone === true
  );
}

export function isIOS(): boolean {
  if (!isWeb) return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** Estado de conexión a internet. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(isWeb ? navigator.onLine : true);
  useEffect(() => {
    if (!isWeb) return;
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/** Devuelve una función para instalar la app, o null si el navegador no lo ofrece. */
export function useInstallPrompt(): (() => Promise<boolean>) | null {
  const [available, setAvailable] = useState(isWeb && !!window.__unilifeInstallPrompt);
  useEffect(() => {
    if (!isWeb) return;
    const update = () => setAvailable(!!window.__unilifeInstallPrompt);
    window.addEventListener("unilife:installable", update);
    window.addEventListener("unilife:installed", update);
    return () => {
      window.removeEventListener("unilife:installable", update);
      window.removeEventListener("unilife:installed", update);
    };
  }, []);
  if (!available) return null;
  return async () => {
    const prompt = window.__unilifeInstallPrompt;
    if (!prompt) return false;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    window.__unilifeInstallPrompt = null;
    setAvailable(false);
    return outcome === "accepted";
  };
}

/** true cuando ya se descargó una versión nueva de la app. */
export function useUpdateAvailable(): boolean {
  const [ready, setReady] = useState(isWeb && !!window.__unilifeWaitingSW);
  useEffect(() => {
    if (!isWeb) return;
    const update = () => setReady(true);
    window.addEventListener("unilife:update", update);
    return () => window.removeEventListener("unilife:update", update);
  }, []);
  return ready;
}

/** Activa la versión nueva; la página se recarga sola al terminar. */
export function applyUpdate() {
  window.__unilifeWaitingSW?.postMessage("SKIP_WAITING");
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  if (!isWeb || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (notificationPermission() === "unsupported") return false;
  return (await Notification.requestPermission()) === "granted";
}

/**
 * Muestra una notificación del sistema si el usuario dio permiso y no está
 * viendo la app en ese momento (pestaña oculta o app minimizada).
 */
export async function notify(title: string, body: string, url = "/", tag?: string) {
  if (notificationPermission() !== "granted" || !document.hidden) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  // Si este navegador ya recibe push del servidor, ese aviso llega solo: no lo duplicamos.
  if (await reg?.pushManager?.getSubscription()) return;
  const basePath = window.location.pathname.startsWith("/uniLife-aparte") ? "/uniLife-aparte" : "";
  const targetUrl = `${basePath}${url.startsWith("/") ? url : `/${url}`}`;
  const options: NotificationOptions = { body, tag, icon: "/icons/icon-192.png", badge: "/icons/icon-192.png", data: { url: targetUrl } };
  if (reg) {
    reg.showNotification(title, options);
  } else {
    new Notification(title, options);
  }
}
