import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { cargarHorario, DIAS, proximaClase, type Clase } from "../lib/horario";
import { useUser } from "../lib/user-context";

/** Tarjeta de inicio: muestra la próxima clase o invita a escanear el horario. */
export default function HorarioCard() {
  const { user } = useUser();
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
    <TouchableOpacity style={styles.card} onPress={() => router.push("/horario")}>
      <View style={[styles.icon, { backgroundColor: proxima?.clase.color ?? "#324F40" }]}>
        <Ionicons name={proxima ? "time-outline" : "scan"} size={24} color="#fff" />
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
            <Text style={styles.label}>Nuevo · con IA</Text>
            <Text style={styles.title}>Escanea tu horario</Text>
            <Text style={styles.meta}>Una foto y la app te avisa antes de cada clase.</Text>
          </>
        )}
      </View>
      <Ionicons name="chevron-forward" size={20} color="#324F40" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#e5e7eb",
  },
  icon: { width: 48, height: 48, borderRadius: 14, justifyContent: "center", alignItems: "center" },
  label: { color: "#324F40", fontSize: 12, fontWeight: "800", textTransform: "uppercase", letterSpacing: 0.5 },
  title: { fontSize: 17, fontWeight: "bold", color: "#1B4079", marginTop: 2 },
  meta: { color: "#6b7280", fontSize: 13, marginTop: 2 },
});
