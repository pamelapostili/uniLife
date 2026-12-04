import { UniLifeTheme } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import {
  applyUpdate,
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
  const { width } = useWindowDimensions();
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
        <Ionicons name="cloud-offline-outline" size={18} color={UniLifeTheme.swatches.hex_fff} />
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
        <View style={[styles.installFloat, width >= 768 ? styles.installFloatDesktop : [styles.installFloatCompact, { bottom: loggedIn ? 76 : 16 }]]}>
          <TouchableOpacity
            style={[styles.installAction, width < 768 && styles.installActionCompact]}
            onPress={() => void install()}
            accessibilityRole="button"
            accessibilityLabel="Instalar UniLife"
          >
            <Ionicons name="download-outline" size={19} color={UniLifeTheme.swatches.hex_fff} />
            {width >= 768 && <Text style={styles.installActionText}>Instalar UniLife</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.installClose}
            onPress={() => hide("install")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cerrar aviso de instalación"
          >
            <Ionicons name="close" size={19} color={UniLifeTheme.swatches.hex_64748b} />
          </TouchableOpacity>
        </View>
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
      <Ionicons name={icon} size={20} color={UniLifeTheme.swatches.hex_324f40} />
      <Text style={styles.text}>{text}</Text>
      {action && (
        <TouchableOpacity style={styles.action} onPress={() => onAction?.()}>
          <Text style={styles.actionText}>{action}</Text>
        </TouchableOpacity>
      )}
      {onClose && (
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Cerrar aviso">
          <Ionicons name="close" size={20} color={UniLifeTheme.swatches.hex_64748b} />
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
    backgroundColor: UniLifeTheme.swatches.hex_ffffff,
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e5e7eb,
    shadowColor: UniLifeTheme.swatches.hex_000,
    shadowOpacity: 0.12,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    zIndex: 1000,
  },
  installFloat: {
    position: "absolute",
    right: 14,
    bottom: 76,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    padding: 5,
    borderRadius: 18,
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderWidth: 1,
    borderColor: UniLifeTheme.swatches.hex_e5e7eb,
    shadowColor: UniLifeTheme.swatches.hex_000,
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
    zIndex: 1000,
  },
  installFloatDesktop: { bottom: 92, right: 24 },
  // En celular: sólo el ícono, para no tapar botones ni texto.
  installFloatCompact: { right: 12, padding: 3, gap: 0, borderRadius: 26 },
  installActionCompact: { width: 44, minHeight: 44, paddingHorizontal: 0, borderRadius: 22 },
  installAction: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 15,
    borderRadius: 14,
    backgroundColor: UniLifeTheme.swatches.hex_324f40,
  },
  installActionText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 13, fontWeight: "700" },
  installClose: { width: 34, height: 40, alignItems: "center", justifyContent: "center" },
  offline: {
    backgroundColor: UniLifeTheme.swatches.hex_334155,
    borderColor: UniLifeTheme.swatches.hex_334155,
  },
  offlineText: {
    flex: 1,
    color: UniLifeTheme.swatches.hex_fff,
    fontSize: 13,
  },
  text: {
    flex: 1,
    color: UniLifeTheme.swatches.hex_1f2937,
    fontSize: 13,
    lineHeight: 18,
  },
  action: {
    backgroundColor: UniLifeTheme.swatches.hex_324f40,
    borderRadius: 10,
    paddingVertical: 7,
    paddingHorizontal: 14,
  },
  actionText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontWeight: "600",
    fontSize: 13,
  },
});
