import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { Platform, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { UniLifeTheme } from "../constants/theme";
import { CATEGORIAS } from "../lib/categorias";
import demoOffers from "../lib/empleo-demo.json";
import { useUser } from "../lib/user-context";
import { useColorScheme } from "@/hooks/use-color-scheme";

type OfferPreview = { empresa: string; puesto: string; colonia: string; es_demo?: boolean };

export default function DesktopRightRail() {
  const { user } = useUser();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const offers = (demoOffers as OfferPreview[]).slice(0, 2);

  if (Platform.OS !== "web" || width < 1200 || !user) return null;

  return (
    <View style={[styles.rail, { right: Math.max(0, (Math.min(width, UniLifeTheme.layout.contentMax) - UniLifeTheme.layout.navigationMax) / 2 + (UniLifeTheme.layout.navigationMax - UniLifeTheme.layout.desktopContentWidth - UniLifeTheme.layout.desktopRightRailWidth - UniLifeTheme.space.x8) / 2) }]}>
      <View style={styles.content}>
        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.headingRow}>
            <Ionicons name="briefcase-outline" size={18} color={palette.primary} />
            <Text style={[styles.heading, { color: palette.text }]}>Empleos recomendados</Text>
          </View>
          {offers.map((offer) => (
            <TouchableOpacity key={offer.empresa} style={styles.offer} onPress={() => router.push("/empleo")} accessibilityRole="button">
              <Text style={[styles.offerCompany, { color: palette.text }]} numberOfLines={1}>{offer.empresa}</Text>
              <Text style={[styles.secondary, { color: palette.textMuted }]} numberOfLines={1}>{offer.puesto}</Text>
              <Text style={[styles.caption, { color: palette.textMuted }]} numberOfLines={1}>{offer.colonia} · Demo</Text>
            </TouchableOpacity>
          ))}
          <TouchableOpacity onPress={() => router.push("/empleo")} style={styles.moreLink} accessibilityRole="button">
            <Text style={[styles.linkText, { color: palette.primary }]}>Ver todas las ofertas</Text>
            <Ionicons name="arrow-forward" size={15} color={palette.primary} />
          </TouchableOpacity>
        </View>

        <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.headingRow}>
            <Ionicons name="people-outline" size={18} color={palette.primary} />
            <Text style={[styles.heading, { color: palette.text }]}>Grupos populares</Text>
          </View>
          {CATEGORIAS.slice(0, 3).map((group) => (
            <TouchableOpacity key={group.titulo} style={styles.group} onPress={() => router.push(`/grupo/${encodeURIComponent(group.titulo)}`)} accessibilityRole="button">
              <View style={[styles.groupIcon, { backgroundColor: group.color }]}><Ionicons name={group.icon as any} size={15} color={UniLifeTheme.brand.onPrimary} /></View>
              <Text style={[styles.groupName, { color: palette.text }]} numberOfLines={1}>{group.titulo}</Text>
              <Ionicons name="chevron-forward" size={15} color={palette.textMuted} />
            </TouchableOpacity>
          ))}
        </View>

        <TouchableOpacity
          style={[styles.card, styles.peopleCard, { backgroundColor: palette.surface, borderColor: palette.border }]}
          onPress={() => router.push("/cercanos")}
          accessibilityRole="button"
        >
          <View style={styles.headingRow}>
            <Ionicons name="person-add-outline" size={18} color={palette.primary} />
            <Text style={[styles.heading, { color: palette.text }]}>Personas que quizá conozcas</Text>
          </View>
          <Text style={[styles.secondary, { color: palette.textMuted }]}>Descubre estudiantes de tu comunidad y conecta con ellos.</Text>
          <View style={styles.moreLink}>
            <Text style={[styles.linkText, { color: palette.primary }]}>Explorar personas</Text>
            <Ionicons name="arrow-forward" size={15} color={palette.primary} />
          </View>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  rail: { position: "absolute", top: 100, right: 0, bottom: 0, width: UniLifeTheme.layout.desktopRightRailWidth },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 32, gap: 16 },
  card: { borderWidth: 1, borderRadius: UniLifeTheme.radius.large, padding: 16, gap: 11 },
  headingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  heading: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: "600" },
  offer: { borderTopWidth: 1, borderTopColor: UniLifeTheme.light.border, paddingTop: 10, gap: 3 },
  offerCompany: { fontSize: 13, fontWeight: "700" },
  secondary: { fontSize: 13, lineHeight: 19 },
  caption: { fontSize: 11, lineHeight: 16 },
  moreLink: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  linkText: { fontSize: 13, fontWeight: "700" },
  group: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 9 },
  groupIcon: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  groupName: { flex: 1, fontSize: 13, fontWeight: "600" },
  peopleCard: { gap: 10 },
});
