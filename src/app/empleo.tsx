import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions} from "react-native";
import { UniLifeTheme } from "../constants/theme";
import PageFooter from "../components/PageFooter";
import { pageCardStyle } from "../components/pageCard";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";
import demoOffers from "../lib/empleo-demo.json";

type Convenio = {
  id: string;
  empresa: string;
  giro: string;
  carrera: string;
  tipo: string;
  puesto: string;
  modalidad: string;
  direccion: string;
  colonia: string;
  ciudad: string;
  lat: number;
  lng: number;
  contacto: string;
  correo: string;
  telefono: string;
  es_demo: boolean;
};

type FilterKey = "carrera" | "giro" | "tipo" | "modalidad";
type FilterDialog = { key: FilterKey; title: string; options: string[] } | null;
const CACHE_KEY = "unilife:empleo:convenios:v2";
const PAGE_SIZE = 12;
const FAVORITES_KEY = (userId: string) => `unilife:empleo:favoritos:${userId}`;
const INTERESTS_KEY = (userId: string) => `unilife:empleo:intereses:${userId}`;
const EMPTY_FILTERS: Record<FilterKey, string> = {
  carrera: "Todas",
  giro: "Todos",
  tipo: "Todos",
  modalidad: "Todas",
};

function offerKey(offer: Pick<Convenio, "empresa" | "puesto">) {
  return [offer.empresa, offer.puesto]
    .map((part) => part.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim())
    .join("|");
}

export default function EmpleoScreen() {
  const { user } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const currentUserId = user?.id;
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const wideLayout = windowWidth >= 768;
  const [offers, setOffers] = useState<Convenio[]>([]);
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [interests, setInterests] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [filterDialog, setFilterDialog] = useState<FilterDialog>(null);
  const [loading, setLoading] = useState(true);
  const [usingCache, setUsingCache] = useState(false);
  const [localMode, setLocalMode] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const loadOffers = useCallback(async () => {
    let cached: Convenio[] = [];
    try {
      const saved = await AsyncStorage.getItem(CACHE_KEY);
      if (saved) cached = JSON.parse(saved);
    } catch {
      // Una caché dañada no debe impedir consultar el catálogo en línea.
    }

    const { data, error } = await supabase
      .from("convenios")
      .select("id, empresa, giro, carrera, tipo, puesto, modalidad, direccion, colonia, ciudad, lat, lng, contacto, correo, telefono, es_demo")
      .eq("activo", true)
      .order("empresa");

    if (!error && data?.length) {
      const serverOffers = data as Convenio[];
      // Mientras el catálogo siga en modo demo, completa la tabla con los
      // ejemplos incluidos en la app si todavía no se han importado todos.
      const existingKeys = new Set(serverOffers.map(offerKey));
      const bundledOffers = serverOffers.every((offer) => offer.es_demo)
        ? (demoOffers as Convenio[]).filter((offer) => !existingKeys.has(offerKey(offer)))
        : [];
      const list = [...serverOffers, ...bundledOffers];
      setOffers(list);
      setUsingCache(false);
      setLocalMode(false);
      setNotice("");
      try {
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(list));
      } catch {
        // Si el dispositivo no permite guardar, la lista en línea sigue visible.
      }
    } else {
      const list = cached.length ? cached : (demoOffers as Convenio[]);
      setOffers(list);
      setLocalMode(true);
      setUsingCache(cached.length > 0);
      setNotice(cached.length
        ? "Sin conexión o sin acceso al catálogo: estás viendo la última lista guardada."
        : "Modo demostración: estas 12 empresas son ficticias y se guardan solo en este dispositivo.");
      try {
        await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(list));
      } catch {
        // El catálogo de demostración también viene incluido en la app.
      }
    }
    setLoading(false);
  }, []);

  const loadFavorites = useCallback(async () => {
    const userId = currentUserId ?? "presentacion";
    let localSaved: string[] = [];
    try {
      localSaved = JSON.parse((await AsyncStorage.getItem(FAVORITES_KEY(userId))) ?? "[]");
      const localInterests = JSON.parse((await AsyncStorage.getItem(INTERESTS_KEY(userId))) ?? "[]");
      setInterests(new Set(localInterests));
    } catch {
      localSaved = [];
    }
    if (!currentUserId) {
      setFavorites(new Set(localSaved));
      return;
    }
    const { data, error } = await supabase.from("favoritos").select("convenio_id").eq("user_id", currentUserId);
    if (!error && data) setFavorites(new Set([...localSaved, ...data.map((row) => row.convenio_id)]));
    else {
      setFavorites(new Set(localSaved));
      setLocalMode(true);
    }
  }, [currentUserId]);

  useEffect(() => {
    void loadOffers();
    void loadFavorites();
  }, [loadOffers, loadFavorites]);

  const filteredOffers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-MX");
    return offers.filter((offer) => {
      const matchesSearch = !query || [offer.empresa, offer.puesto, offer.carrera, offer.giro, offer.colonia]
        .some((value) => value.toLocaleLowerCase("es-MX").includes(query));
      return matchesSearch
        && (filters.carrera === "Todas" || offer.carrera === filters.carrera)
        && (filters.giro === "Todos" || offer.giro === filters.giro)
        && (filters.tipo === "Todos" || offer.tipo === filters.tipo)
        && (filters.modalidad === "Todas" || offer.modalidad === filters.modalidad)
        && (!onlyFavorites || favorites.has(offer.id));
    });
  }, [offers, search, filters, onlyFavorites, favorites]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [search, filters, onlyFavorites]);

  const visibleOffers = useMemo(() => filteredOffers.slice(0, visibleCount), [filteredOffers, visibleCount]);

  async function toggleFavorite(offer: Convenio) {
    if (busyId) return;
    setBusyId(offer.id);
    setNotice("");
    const saved = favorites.has(offer.id);
    const userId = user?.id ?? "presentacion";
    if (localMode || offer.id.startsWith("demo-")) {
      const next = new Set(favorites);
      if (saved) next.delete(offer.id);
      else next.add(offer.id);
      setFavorites(next);
      await AsyncStorage.setItem(FAVORITES_KEY(userId), JSON.stringify([...next]));
      setNotice(saved ? "Quitaste esta oferta de tus guardados." : "Oferta guardada en este dispositivo.");
      setBusyId(null);
      return;
    }
    if (!user) { setBusyId(null); return; }
    const result = saved
      ? await supabase.from("favoritos").delete().eq("user_id", user.id).eq("convenio_id", offer.id)
      : await supabase.from("favoritos").upsert(
          { user_id: user.id, convenio_id: offer.id },
          { onConflict: "user_id,convenio_id" }
        );
    if (result.error) {
      const next = new Set(favorites);
      if (saved) next.delete(offer.id);
      else next.add(offer.id);
      setFavorites(next);
      setLocalMode(true);
      await AsyncStorage.setItem(FAVORITES_KEY(userId), JSON.stringify([...next]));
      setNotice("No hay acceso a Supabase; Guardados se conservó en este dispositivo.");
    } else {
      setFavorites((current) => {
        const next = new Set(current);
        if (saved) next.delete(offer.id);
        else next.add(offer.id);
        return next;
      });
    }
    setBusyId(null);
  }

  async function showInterest(offer: Convenio) {
    if (busyId) return;
    setBusyId(offer.id);
    setNotice("");
    const userId = user?.id ?? "presentacion";
    if (localMode || offer.id.startsWith("demo-")) {
      const next = new Set(interests).add(offer.id);
      setInterests(next);
      await AsyncStorage.setItem(INTERESTS_KEY(userId), JSON.stringify([...next]));
      setNotice(`Listo: interés guardado en este dispositivo para ${offer.empresa}.`);
      setBusyId(null);
      return;
    }
    if (!user) { setBusyId(null); return; }
    const { error } = await supabase.from("postulaciones").upsert(
      { user_id: user.id, convenio_id: offer.id, estado: "interesado" },
      { onConflict: "user_id,convenio_id", ignoreDuplicates: true }
    );
    if (error) {
      const next = new Set(interests).add(offer.id);
      setInterests(next);
      setLocalMode(true);
      await AsyncStorage.setItem(INTERESTS_KEY(userId), JSON.stringify([...next]));
      setNotice("No hay acceso a Supabase; tu interés se guardó en este dispositivo.");
    } else {
      setInterests((current) => new Set(current).add(offer.id));
      setNotice(`Listo: marcaste interés en ${offer.empresa}.`);
    }
    setBusyId(null);
  }

  function openFilter(key: FilterKey, title: string, values: string[]) {
    const allLabel = key === "carrera" || key === "modalidad" ? "Todas" : "Todos";
    setFilterDialog({ key, title, options: [allLabel, ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es"))] });
  }

  function filterLabel(key: FilterKey) {
    const labels: Record<FilterKey, string> = { carrera: "Carrera", giro: "Giro", tipo: "Tipo", modalidad: "Modalidad" };
    return `${labels[key]} · ${filters[key]}`;
  }

  return (
    <View style={[styles.screen, pageCardStyle(palette)]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.headingRow}>
          <View style={styles.headingIcon}><Ionicons name="briefcase-outline" size={22} color={UniLifeTheme.brand.primary} /></View>
          <View style={styles.headingText}>
            <Text style={[styles.heading, { color: palette.text }]}>UniLife Empleo</Text>
            <Text style={[styles.subtitle, { color: palette.textMuted }]}>Prácticas, estadías y tu primer empleo</Text>
          </View>
        </View>

        <View style={styles.introCard}>
          <Text style={styles.introTitle}>Da el siguiente paso profesional</Text>
          <Text style={styles.introText}>Explora oportunidades para estudiantes y guarda las que te interesan.</Text>
          <Text style={styles.count}>{offers.length} {offers.length === 1 ? "oportunidad disponible" : "oportunidades disponibles"}</Text>
          <View style={[styles.bannerSearch, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Ionicons name="search-outline" size={19} color={palette.textMuted} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Buscar empresa, puesto o carrera"
              placeholderTextColor={palette.textMuted}
              style={[styles.searchInput, { color: palette.text }]}
              accessibilityLabel="Buscar oportunidades"
            />
            {!!search && <TouchableOpacity onPress={() => setSearch("")}><Ionicons name="close-circle" size={19} color={palette.textMuted} /></TouchableOpacity>}
          </View>
        </View>

        <View style={[styles.quickLinks, wideLayout && styles.quickLinksWide]}>
        <TouchableOpacity style={[styles.cvLink, wideLayout && styles.cvLinkWide, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={() => router.push("/cv-empleo")}>
          <View style={styles.cvIcon}><Ionicons name="document-text-outline" size={20} color={UniLifeTheme.swatches.hex_324f40} /></View>
          <View style={styles.cvCopy}><Text style={[styles.cvTitle, { color: palette.text }]}>Crear mi CV profesional</Text><Text style={[styles.cvSubtitle, { color: palette.textMuted }]}>Organiza tus habilidades y proyectos</Text></View>
          <Ionicons name="chevron-forward" size={18} color={UniLifeTheme.swatches.hex_64736a} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.cvLink, wideLayout && styles.cvLinkWide, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={() => router.push("/empleo-mapa")}>
          <View style={styles.cvIcon}><Ionicons name="map-outline" size={20} color={UniLifeTheme.swatches.hex_324f40} /></View>
          <View style={styles.cvCopy}><Text style={[styles.cvTitle, { color: palette.text }]}>Ver mapa de empresas</Text><Text style={[styles.cvSubtitle, { color: palette.textMuted }]}>Explora dónde están las oportunidades</Text></View>
          <Ionicons name="chevron-forward" size={18} color={UniLifeTheme.swatches.hex_64736a} />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.cvLink, wideLayout && styles.cvLinkWide, { backgroundColor: palette.surface, borderColor: palette.border }]} onPress={() => router.push("/empleo-alertas")}>
          <View style={styles.cvIcon}><Ionicons name="notifications-outline" size={20} color={UniLifeTheme.swatches.hex_324f40} /></View>
          <View style={styles.cvCopy}><Text style={[styles.cvTitle, { color: palette.text }]}>Alertas para mi carrera</Text><Text style={[styles.cvSubtitle, { color: palette.textMuted }]}>Activa avisos cuando llegue una nueva oferta</Text></View>
          <Ionicons name="chevron-forward" size={18} color={UniLifeTheme.swatches.hex_64736a} />
        </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          <TouchableOpacity style={[styles.filterChip, { backgroundColor: onlyFavorites ? palette.primary : palette.surface, borderColor: onlyFavorites ? palette.primary : palette.border }]} onPress={() => setOnlyFavorites((value) => !value)}>
            <Ionicons name="bookmark" size={14} color={onlyFavorites ? palette.onPrimary : palette.text} />
            <Text style={[styles.filterText, { color: onlyFavorites ? palette.onPrimary : palette.text }]}>{onlyFavorites ? "Mis guardados" : "Guardados"}</Text>
          </TouchableOpacity>
          {([
            ["carrera", "Carrera", offers.map((item) => item.carrera)],
            ["giro", "Giro", offers.map((item) => item.giro)],
            ["tipo", "Tipo", offers.map((item) => item.tipo)],
            ["modalidad", "Modalidad", offers.map((item) => item.modalidad)],
          ] as [FilterKey, string, string[]][]).map(([key, title, values]) => (
            <TouchableOpacity key={key} style={[styles.filterChip, { backgroundColor: filters[key] !== EMPTY_FILTERS[key] ? palette.surfaceMuted : palette.surface, borderColor: filters[key] !== EMPTY_FILTERS[key] ? palette.primary : palette.border }]} onPress={() => openFilter(key, title, values)}>
              <Text style={[styles.filterText, { color: filters[key] !== EMPTY_FILTERS[key] ? palette.primary : palette.text }]}>{filterLabel(key)}</Text><Ionicons name="chevron-down" size={14} color={palette.textMuted} />
            </TouchableOpacity>
          ))}
        </ScrollView>

        {usingCache && <View style={styles.offlineNote}><Ionicons name="cloud-offline-outline" size={16} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.offlineText}>{notice}</Text></View>}
        {!usingCache && !!notice && <Text style={styles.notice}>{notice}</Text>}

        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.muted}>Cargando oportunidades…</Text></View>
        ) : filteredOffers.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="search-outline" size={28} color={UniLifeTheme.swatches.hex_839087} />
            <Text style={styles.emptyTitle}>{offers.length ? "No encontramos resultados" : "Aún no hay convenios"}</Text>
            <Text style={styles.muted}>{offers.length ? "Prueba con otros filtros o palabras." : "Cuando se cargue el catálogo, las oportunidades aparecerán aquí."}</Text>
          </View>
        ) : <>
        <Text style={[styles.resultsCount, { color: palette.textMuted }]}>Mostrando {visibleOffers.length} de {filteredOffers.length} {filteredOffers.length === 1 ? "resultado" : "resultados"}</Text>
        <View style={[styles.offerGrid, wideLayout && styles.offerGridWide]}>{visibleOffers.map((offer) => (
          <View key={offer.id} style={[styles.offerCard, wideLayout && styles.offerCardWide, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <View style={styles.cardTop}>
            <View style={styles.companyIcon}><Ionicons name="business-outline" size={20} color={UniLifeTheme.brand.primary} /></View>
              <View style={styles.companyBlock}>
                <Text style={[styles.company, { color: palette.text }]} numberOfLines={2}>{offer.empresa}</Text>
                <Text style={[styles.role, { color: palette.textMuted }]} numberOfLines={2}>{offer.puesto}</Text>
              </View>
              {offer.es_demo && <View style={styles.demoBadge}><Text style={styles.demoText}>Demo</Text></View>}
            </View>
            <View style={styles.tagRow}>
              <View style={styles.typeBadge}><Text style={styles.typeText}>{offer.tipo}</Text></View>
              <Text style={[styles.modality, { color: palette.textMuted }]}>{offer.modalidad}</Text>
            </View>
            <View style={styles.detailRow}><Ionicons name="location-outline" size={16} color={palette.textMuted} /><Text style={[styles.detail, { color: palette.textMuted }]}>{offer.colonia}, {offer.ciudad}</Text></View>
            <View style={styles.detailRow}><Ionicons name="school-outline" size={16} color={palette.textMuted} /><Text style={[styles.detail, { color: palette.textMuted }]}>{offer.carrera} · {offer.giro}</Text></View>
            <View style={styles.buttonRow}>
              <TouchableOpacity style={[styles.actionButton, styles.saveButton, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]} onPress={() => toggleFavorite(offer)} disabled={busyId === offer.id}>
                <Ionicons name={favorites.has(offer.id) ? "bookmark" : "bookmark-outline"} size={17} color={UniLifeTheme.swatches.hex_324f40} />
                <Text style={styles.saveText}>{favorites.has(offer.id) ? "Guardado" : "Guardar"}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionButton, styles.interestButton]} onPress={() => showInterest(offer)} disabled={busyId === offer.id}>
                {busyId === offer.id ? <ActivityIndicator size="small" color={UniLifeTheme.swatches.hex_fff} /> : <Ionicons name="paper-plane-outline" size={16} color={UniLifeTheme.swatches.hex_fff} />}
                <Text style={styles.interestText}>{interests.has(offer.id) ? "Te interesa" : "Me interesa"}</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              style={styles.practiceButton}
              onPress={() => router.push({ pathname: "/empleo-entrevista", params: { empresa: offer.empresa, puesto: offer.puesto } })}
            >
              <Ionicons name="chatbubbles-outline" size={16} color={UniLifeTheme.swatches.hex_324f40} />
              <Text style={styles.practiceText}>Practicar entrevista para este puesto</Text>
            </TouchableOpacity>
          </View>
        ))}</View>
        {visibleOffers.length < filteredOffers.length && (
          <TouchableOpacity style={[styles.loadMoreButton, { borderColor: palette.border, backgroundColor: palette.surface }]} onPress={() => setVisibleCount((count) => count + PAGE_SIZE)} accessibilityRole="button">
            <Text style={[styles.loadMoreText, { color: palette.primary }]}>Ver más ofertas</Text>
            <Ionicons name="chevron-down" size={17} color={palette.primary} />
          </TouchableOpacity>
        )}
        </>}
        <PageFooter />
      </ScrollView>

      <Modal visible={!!filterDialog} transparent animationType="fade" onRequestClose={() => setFilterDialog(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Filtrar por {filterDialog?.title.toLowerCase()}</Text>
            <ScrollView style={styles.optionsList}>
              {filterDialog?.options.map((option) => (
                <TouchableOpacity key={option} style={styles.option} onPress={() => {
                  if (filterDialog) setFilters((current) => ({ ...current, [filterDialog.key]: option }));
                  setFilterDialog(null);
                }}>
                  <Text style={styles.optionText}>{option}</Text>
                  {filters[filterDialog.key] === option && <Ionicons name="checkmark" size={18} color={UniLifeTheme.swatches.hex_324f40} />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.closeButton} onPress={() => setFilterDialog(null)}><Text style={styles.closeText}>Cerrar</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { width: "100%", maxWidth: 900, alignSelf: "center", paddingHorizontal: 18, paddingTop: 18, paddingBottom: 36 },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  headingIcon: { width: 46, height: 46, borderRadius: UniLifeTheme.radius.medium, backgroundColor: UniLifeTheme.swatches.hex_e6eee6, alignItems: "center", justifyContent: "center", marginRight: 12 },
  headingText: { flex: 1 },
  heading: { color: UniLifeTheme.light.text, fontWeight: "800", fontSize: 25 },
  subtitle: { color: UniLifeTheme.light.textMuted, fontSize: 13, marginTop: 3 },
  introCard: { backgroundColor: UniLifeTheme.brand.primary, borderRadius: UniLifeTheme.radius.large, padding: 20, marginBottom: 14, ...UniLifeTheme.shadow.card },
  introTitle: { color: UniLifeTheme.swatches.hex_fff, fontSize: 17, fontWeight: "700" },
  introText: { color: UniLifeTheme.swatches.hex_e3ece6, fontSize: 13, marginTop: 5, lineHeight: 19 },
  count: { color: UniLifeTheme.swatches.hex_fff, fontWeight: "700", fontSize: 12, marginTop: 10 },
  bannerSearch: { minHeight: 48, borderRadius: UniLifeTheme.radius.pill, borderWidth: 1, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", gap: 9, marginTop: 14 },
  quickLinks: { gap: 9, marginBottom: 5 },
  quickLinksWide: { flexDirection: "row", alignItems: "stretch" },
  cvLink: { minHeight: 78, flexDirection: "row", alignItems: "center", backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.medium, padding: 12, borderWidth: 1, borderColor: UniLifeTheme.light.border, ...UniLifeTheme.shadow.card },
  cvLinkWide: { width: "32%" },
  cvIcon: { width: 42, height: 42, borderRadius: 13, backgroundColor: UniLifeTheme.swatches.hex_e6eee6, alignItems: "center", justifyContent: "center", marginRight: 11 },
  cvCopy: { flex: 1 },
  cvTitle: { color: UniLifeTheme.brand.primaryDark, fontSize: 14, fontWeight: "800" },
  cvSubtitle: { color: UniLifeTheme.light.textMuted, fontSize: 12, marginTop: 3 },
  searchInput: { flex: 1, color: UniLifeTheme.swatches.hex_24372d, fontSize: 14, paddingVertical: 10, outlineStyle: "none" as any },
  filters: { gap: 8, paddingVertical: 12, paddingRight: 8 },
  filterChip: { minHeight: 44, borderRadius: UniLifeTheme.radius.pill, borderColor: UniLifeTheme.light.border, borderWidth: 1, backgroundColor: UniLifeTheme.light.surface, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 6 },
  filterText: { color: UniLifeTheme.brand.primaryDark, fontSize: 12, fontWeight: "700" },
  offerGrid: { gap: 12 },
  offerGridWide: { flexDirection: "row", flexWrap: "wrap", alignItems: "stretch" },
  offerCard: { backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, padding: 17, borderWidth: 1, borderColor: UniLifeTheme.light.border, ...UniLifeTheme.shadow.card },
  offerCardWide: { width: "48%" },
  resultsCount: { fontSize: 12, fontWeight: "600", marginBottom: 12 },
  loadMoreButton: { minHeight: 44, borderRadius: UniLifeTheme.radius.pill, borderWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 4, marginBottom: 16 },
  loadMoreText: { fontSize: 13, fontWeight: "700" },
  cardTop: { flexDirection: "row", alignItems: "center" },
  companyIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UniLifeTheme.swatches.hex_e6eee6, alignItems: "center", justifyContent: "center", marginRight: 11 },
  companyBlock: { flex: 1, paddingRight: 8 },
  company: { color: UniLifeTheme.light.text, fontWeight: "800", fontSize: 16 },
  role: { color: UniLifeTheme.light.textMuted, fontSize: 13, marginTop: 3 },
  demoBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: UniLifeTheme.swatches.hex_fff1d6 },
  demoText: { color: UniLifeTheme.swatches.hex_845b13, fontSize: 11, fontWeight: "800" },
  tagRow: { flexDirection: "row", alignItems: "center", gap: 9, marginTop: 13, marginBottom: 11 },
  typeBadge: { backgroundColor: UniLifeTheme.swatches.hex_e8f0e9, borderRadius: UniLifeTheme.radius.pill, paddingHorizontal: 10, paddingVertical: 6 },
  typeText: { color: UniLifeTheme.brand.primaryDark, fontSize: 12, fontWeight: "700" },
  modality: { color: UniLifeTheme.light.textMuted, fontSize: 12 },
  detailRow: { flexDirection: "row", alignItems: "center", gap: 7, marginTop: 6 },
  detail: { color: UniLifeTheme.swatches.hex_536158, fontSize: 12, flexShrink: 1 },
  buttonRow: { flexDirection: "row", gap: 9, marginTop: 15 },
  actionButton: { minHeight: 42, borderRadius: 12, flex: 1, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 7 },
  saveButton: { backgroundColor: UniLifeTheme.light.surfaceMuted, borderWidth: 1, borderColor: UniLifeTheme.light.border },
  saveText: { color: UniLifeTheme.brand.primaryDark, fontWeight: "700", fontSize: 13 },
  interestButton: { backgroundColor: UniLifeTheme.brand.primary },
  interestText: { color: UniLifeTheme.swatches.hex_fff, fontWeight: "700", fontSize: 13 },
  practiceButton: { minHeight: 44, borderRadius: UniLifeTheme.radius.pill, borderWidth: 1, borderColor: UniLifeTheme.light.border, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 9, backgroundColor: UniLifeTheme.light.surfaceMuted },
  practiceText: { color: UniLifeTheme.brand.primaryDark, fontSize: 12, fontWeight: "700" },
  loading: { padding: 28, alignItems: "center", gap: 10 },
  muted: { color: UniLifeTheme.swatches.hex_718077, fontSize: 13, textAlign: "center" },
  emptyCard: { backgroundColor: UniLifeTheme.light.surface, borderRadius: UniLifeTheme.radius.large, borderWidth: 1, borderColor: UniLifeTheme.light.border, padding: 28, alignItems: "center", gap: 9 },
  emptyTitle: { color: UniLifeTheme.brand.primaryDark, fontSize: 16, fontWeight: "700" },
  notice: { color: UniLifeTheme.swatches.hex_805d20, fontSize: 12, backgroundColor: UniLifeTheme.swatches.hex_fff3d9, borderRadius: 10, padding: 11, marginBottom: 10 },
  offlineNote: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: UniLifeTheme.swatches.hex_e5efe7, borderRadius: 10, padding: 10, marginBottom: 10 },
  offlineText: { flex: 1, color: UniLifeTheme.swatches.hex_324f40, fontSize: 12 },
  modalBackdrop: { flex: 1, backgroundColor: UniLifeTheme.swatches.rgba_rgba_20_32_25_0_42, justifyContent: "center", padding: 22 },
  modalCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 18, padding: 18, maxHeight: "75%", width: "100%", maxWidth: 440, alignSelf: "center" },
  modalTitle: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 18, fontWeight: "800", marginBottom: 10 },
  optionsList: { flexGrow: 0 },
  option: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UniLifeTheme.swatches.hex_e8ece8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionText: { color: UniLifeTheme.swatches.hex_34483b, fontSize: 14 },
  closeButton: { backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, borderRadius: 11, minHeight: 42, alignItems: "center", justifyContent: "center", marginTop: 12 },
  closeText: { color: UniLifeTheme.swatches.hex_324f40, fontWeight: "700" },
});
