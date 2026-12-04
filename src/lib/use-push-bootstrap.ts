import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import { activarPush } from "./push";

/**
 * Se usa una vez en el layout:
 * - Al iniciar sesión, renueva en silencio el registro push si la persona ya dio permiso
 *   (los tokens cambian con el tiempo). Nunca pide permiso por sí solo.
 * - En el celular, al tocar una notificación abre la pantalla que indica (data.url).
 */
export function usePushBootstrap(userId: string | undefined) {
  const router = useRouter();

  useEffect(() => {
    if (!userId) return;
    void activarPush(userId, false).catch(() => undefined);
  }, [userId]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    const abrir = (response: Notifications.NotificationResponse | null) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === "string" && url.startsWith("/")) router.push(url as never);
    };
    void Notifications.getLastNotificationResponseAsync().then(abrir).catch(() => undefined);
    const subscription = Notifications.addNotificationResponseReceivedListener(abrir);
    return () => subscription.remove();
  }, [router]);
}
