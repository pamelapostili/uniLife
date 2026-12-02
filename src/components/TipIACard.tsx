import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Tip, tipDelDia } from "../lib/ia";

/** Tarjeta de Inicio con el consejo del día generado por la IA según tus intereses. */
export default function TipIACard({ userId, intereses }: { userId: string; intereses: string[] }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function cargar(forzar = false) {
    setCargando(true);
    setError(null);
    try {
      setTip(await tipDelDia(userId, intereses, forzar));
    } catch (e: any) {
      setError(e?.message ?? "La IA no está disponible.");
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    cargar();
  }, [userId, intereses.join("|")]);

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Ionicons name="sparkles" size={12} color="#fff" />
          <Text style={styles.badgeText}>Consejo del día · IA</Text>
        </View>
        <TouchableOpacity onPress={() => cargar(true)} disabled={cargando} hitSlop={10} accessibilityLabel="Otro consejo">
          <Ionicons name="refresh" size={18} color={cargando ? "#cbd5e1" : "#324F40"} />
        </TouchableOpacity>
      </View>

      {cargando ? (
        <View style={styles.row}>
          <ActivityIndicator size="small" color="#324F40" />
          <Text style={styles.muted}>Pensando un consejo para ti...</Text>
        </View>
      ) : error ? (
        <Text style={styles.muted}>{error}</Text>
      ) : tip ? (
        <View style={styles.row}>
          <Text style={styles.emoji}>{tip.emoji}</Text>
          <View style={{ flex: 1 }}>
            <Text style={styles.titulo}>{tip.titulo}</Text>
            <Text style={styles.texto}>{tip.tip}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: "#dfe5dc",
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#324F40",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: "#fff", fontSize: 11, fontWeight: "700" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  emoji: { fontSize: 30 },
  titulo: { fontSize: 16, fontWeight: "700", color: "#1e293b", marginBottom: 2 },
  texto: { fontSize: 14, color: "#475569", lineHeight: 20 },
  muted: { color: "#94a3b8", fontSize: 14 },
});
