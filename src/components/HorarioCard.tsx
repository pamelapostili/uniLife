import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Platform, StyleSheet, Text, TouchableOpacity, View} from "react-native";
import { UniLifeTheme } from "../constants/theme";
import { cargarHorario, DIAS, proximaClase, type Clase } from "../lib/horario";
import { useUser } from "../lib/user-context";

/** Tarjeta de inicio: muestra la próxima clase o invita a escanear el horario. */
export default function HorarioCard() {
  const { user } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const gradient = dark
    ? `linear-gradient(135deg, ${UniLifeTheme.dark.background}, ${UniLifeTheme.dark.surface})`
    : `linear-gradient(135deg, ${UniLifeTheme.brand.primary}, ${UniLifeTheme.brand.secondary})`;
  const router = useRouter();
  const [clases, setClases] = useState<Clase[] | null>(null);

  // Se recarga cada vez que vuelves a Inicio (por si acabas de escanear o editar).
  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      cargarHorario(user.id)
        .then(setClases)
        .catch(() => setClases([]));
    }, [user])
  );

  if (clases === null) return null;

  const proxima = proximaClase(clases);

  return (
    <TouchableOpacity style={[styles.card, { backgroundColor: dark ? UniLifeTheme.dark.surface : UniLifeTheme.brand.primary }, Platform.OS === "web" ? ({ experimental_backgroundImage: gradient } as any) : null]} onPress={() => router.push("/horario")}>
      <View style={[styles.icon, { backgroundColor: proxima?.clase.color ?? (dark ? UniLifeTheme.dark.primary : UniLifeTheme.brand.accent) }]}>
        <Ionicons name={proxima ? "time-outline" : "scan"} size={24} color={UniLifeTheme.swatches.hex_fff} />
      </View>
      <View style={{ flex: 1 }}>
        {proxima ? (
          <>
            <Text style={styles.label}>
              {proxima.enCurso
                ? "En clase ahora"
                : proxima.esHoy
                ? "Tu siguiente clase"
                : proxima.esManana
                ? "Mañana"
                : DIAS[proxima.clase.dia - 1]}
            </Text>
            <Text style={styles.title} numberOfLines={1}>
              {proxima.clase.materia}
            </Text>
            <Text style={styles.meta}>
              {proxima.clase.hora_inicio} – {proxima.clase.hora_fin}
              {proxima.clase.salon ? ` · ${proxima.clase.salon}` : ""}
            </Text>
          </>
        ) : (
          <>
            <Text style={styles.label}>TU HORARIO · CON IA</Text>
            <Text style={styles.title}>Escanea tu horario</Text>
            <Text style={styles.meta}>Una foto y la app te avisa antes de cada clase.</Text>
          </>
        )}
      </View>
      <View style={[styles.action, { backgroundColor: palette.surface }]}>
        <Text style={[styles.actionText, { color: palette.primary }]}>{proxima ? "Ver horario" : "Escanear"}</Text>
        <Ionicons name="arrow-forward" size={16} color={palette.primary} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 116,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 18,
    marginBottom: 16,
    overflow: "hidden",
  },
  icon: { width: 50, height: 50, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  label: { color: UniLifeTheme.swatches.hex_fff, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.7 },
  title: { fontSize: 17, lineHeight: 23, fontWeight: "700", color: UniLifeTheme.swatches.hex_fff, marginTop: 3 },
  meta: { color: UniLifeTheme.swatches.hex_e3ece6, fontSize: 13, lineHeight: 18, marginTop: 3 },
  action: { minHeight: 40, paddingHorizontal: 11, borderRadius: UniLifeTheme.radius.pill, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 5 },
  actionText: { fontSize: 12, fontWeight: "700" },
});
