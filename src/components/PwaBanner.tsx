import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import {
  applyUpdate,
  isIOS,
  isStandalone,
  notificationPermission,
  requestNotificationPermission,
  useInstallPrompt,
  useOnline,
  useUpdateAvailable,
} from "../lib/pwa";

function readFlag(key: string) {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

function saveFlag(key: string) {
  try {
    window.localStorage.setItem(key, "1");
  } catch {
    // Sin almacenamiento (modo privado): el aviso volverá a salir, no pasa nada.
  }
}

/**
 * Avisos de la PWA que flotan sobre la barra de pestañas (sólo en web):
 * sin conexión, nueva versión, instalar la app y activar notificaciones.
 * Se muestra uno a la vez, en ese orden de prioridad.
 */
export default function PwaBanner({ loggedIn }: { loggedIn: boolean }) {
  const online = useOnline();
  const updateReady = useUpdateAvailable();
  const install = useInstallPrompt();
  const [dismissed, setDismissed] = useState(() => ({
    install: readFlag("unilife:hide-install"),
    notif: readFlag("unilife:hide-notif"),
  }));
  const [permission, setPermission] = useState(notificationPermission());

  if (Platform.OS !== "web") return null;

  const hide = (which: "install" | "notif") => {
    saveFlag(`unilife:hide-${which}`);
    setDismissed((d) => ({ ...d, [which]: true }));
  };

  if (!online) {
    return (
      <View style={[styles.bar, styles.offline]} accessibilityRole="alert">
        <Ionicons name="cloud-offline-outline" size={18} color="#fff" />
        <Text style={styles.offlineText}>Sin conexión. Verás lo último que se cargó; los cambios no se guardarán.</Text>
      </View>
    );
  }

  if (updateReady) {
    return (
      <Banner icon="refresh" text="Hay una nueva versión de UniLife." action="Actualizar" onAction={applyUpdate} />
    );
  }

  const standalone = isStandalone();
  if (!standalone && !dismissed.install) {
    if (install) {
      return (
        <Banner
          icon="download-outline"
          text="Instala UniLife en tu dispositivo para abrirla como una app."
          action="Instalar"
          onAction={install}
          onClose={() => hide("install")}
        />
      );
    }
    if (isIOS()) {
      return (
        <Banner
          icon="share-outline"
          text="Para instalar UniLife toca Compartir y luego «Agregar a inicio»."
          onClose={() => hide("install")}
        />
      );
    }
  }

  if (loggedIn && permission === "default" && !dismissed.notif) {
    return (
      <Banner
        icon="notifications-outline"
        text="Activa las notificaciones para enterarte de mensajes nuevos."
        action="Activar"
        onAction={async () => {
          await requestNotificationPermission();
          setPermission(notificationPermission());
        }}
        onClose={() => hide("notif")}
      />
    );
  }

  return null;
}

function Banner({
  icon,
  text,
  action,
  onAction,
  onClose,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  text: string;
  action?: string;
  onAction?: () => unknown;
  onClose?: () => void;
}) {
  return (
    <View style={styles.bar}>
      <Ionicons name={icon} size={20} color="#324F40" />
      <Text style={styles.text}>{text}</Text>
      {action && (
        <TouchableOpacity style={styles.action} onPress={() => onAction?.()}>
          <Text style={styles.actionText}>{action}</Text>
        </TouchableOpacity>
      )}
      {onClose && (
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Cerrar aviso">
          <Ionicons name="close" size={20} color="#64748b" />
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: "absolute",
    left: 12,
    right: 12,
    bottom: 64,
    maxWidth: 560,
    alignSelf: "center",
    marginHorizontal: "auto",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#e5e7eb",
    shadowColor: "#000",
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    zIndex: 1000,
  },
  offline: {
    backgroundColor: "#334155",
    borderColor: "#334155",
  },
  offlineText: {
    flex: 1,
    color: "#fff",
    fontSize: 13,
  },
  text: {
    flex: 1,
    color: "#1f2937",
    fontSize: 13,
    lineHeight: 18,
  },
  action: {
    backgroundColor: "#324F40",
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  actionText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 13,
  },
});
