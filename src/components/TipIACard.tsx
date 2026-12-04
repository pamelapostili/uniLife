import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View} from "react-native";
import { UniLifeTheme } from "../constants/theme";
import { Tip, tipDelDia } from "../lib/ia";

/** Tarjeta de Inicio con el consejo del día generado por la IA según tus intereses. */
export default function TipIACard({ userId, intereses }: { userId: string; intereses: string[] }) {
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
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
    <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Ionicons name="sparkles" size={12} color={UniLifeTheme.swatches.hex_fff} />
          <Text style={styles.badgeText}>Consejo del día · IA</Text>
        </View>
        <TouchableOpacity style={[styles.refreshButton, { backgroundColor: palette.surfaceMuted }]} onPress={() => cargar(true)} disabled={cargando} accessibilityRole="button" accessibilityLabel="Recargar consejo del día">
          <Ionicons name="refresh" size={19} color={cargando ? palette.textMuted : palette.primary} />
        </TouchableOpacity>
      </View>

      {cargando ? (
        <View style={styles.row}>
          <ActivityIndicator size="small" color={UniLifeTheme.brand.primary} />
          <Text style={[styles.muted, { color: palette.textMuted }]}>Pensando un consejo para ti...</Text>
        </View>
      ) : error ? (
        <Text style={[styles.muted, { color: palette.textMuted }]}>{error}</Text>
      ) : tip ? (
        <View style={styles.row}>
          <Text style={styles.emoji}>{tip.emoji}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[styles.titulo, { color: palette.text }]}>{tip.titulo}</Text>
            <Text style={[styles.texto, { color: palette.textMuted }]}>{tip.tip}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: UniLifeTheme.light.surface,
    borderRadius: UniLifeTheme.radius.large,
    padding: 18,
    marginBottom: UniLifeTheme.space.x8,
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
  },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: UniLifeTheme.brand.primary,
    borderRadius: UniLifeTheme.radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 11, fontWeight: "700" },
  refreshButton: { width: 44, height: 44, borderRadius: UniLifeTheme.radius.pill, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  emoji: { fontSize: 30 },
  titulo: { fontSize: 16, fontWeight: "700", color: UniLifeTheme.light.text, marginBottom: 2 },
  texto: { fontSize: 14, color: UniLifeTheme.light.textMuted, lineHeight: 20 },
  muted: { color: UniLifeTheme.light.textMuted, fontSize: 14 },
});
