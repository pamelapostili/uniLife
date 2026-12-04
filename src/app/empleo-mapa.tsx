import { UniLifeTheme } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "expo-router";
import { ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { supabase } from "../lib/supabase";
import demoOffers from "../lib/empleo-demo.json";

type Company = {
  id: string; empresa: string; giro: string; carrera: string; tipo: string; puesto: string;
  modalidad: string; direccion: string; colonia: string; ciudad: string; lat: number; lng: number; es_demo: boolean;
};
type FilterKey = "carrera" | "giro" | "tipo" | "modalidad";
type FilterDialog = { key: FilterKey; title: string; options: string[] } | null;
const CACHE_KEY = "unilife:empleo:convenios:v1";
const ALL_FILTERS: Record<FilterKey, string> = { carrera: "Todas", giro: "Todos", tipo: "Todos", modalidad: "Todas" };

export default function EmpleoMapaScreen() {
  const router = useRouter();
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(ALL_FILTERS);
  const [dialog, setDialog] = useState<FilterDialog>(null);
  const [loading, setLoading] = useState(true);
  const [MapView, setMapView] = useState<any>(null);
  const [Marker, setMarker] = useState<any>(null);
  const mapRef = useRef<any>(null);

  async function loadCompanies() {
    let cached: Company[] = [];
    try {
      const saved = await AsyncStorage.getItem(CACHE_KEY);
      if (saved) cached = JSON.parse(saved);
    } catch { cached = []; }

    try {
      const { data, error } = await supabase.from("convenios")
        .select("id, empresa, giro, carrera, tipo, puesto, modalidad, direccion, colonia, ciudad, lat, lng, es_demo")
        .eq("activo", true).order("empresa");
      const list = !error && data?.length ? data as Company[] : cached.length ? cached : demoOffers as Company[];
      setCompanies(list);
      setSelectedId(list[0]?.id ?? "");
      await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(list));
    } catch {
      const list = cached.length ? cached : demoOffers as Company[];
      setCompanies(list);
      setSelectedId(list[0]?.id ?? "");
    }
    setLoading(false);
  }

  useEffect(() => {
    if (Platform.OS !== "web") {
      // Carga condicional: react-native-maps no se utiliza en la PWA web.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const maps = require("react-native-maps");
      setMapView(() => maps.default);
      setMarker(() => maps.Marker);
    }
    void loadCompanies();
  }, []);

  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-MX");
    return companies.filter((company) => {
      const matchesText = !query || [company.empresa, company.puesto, company.carrera, company.colonia]
        .some((value) => value.toLocaleLowerCase("es-MX").includes(query));
      return matchesText
        && (filters.carrera === "Todas" || company.carrera === filters.carrera)
        && (filters.giro === "Todos" || company.giro === filters.giro)
        && (filters.tipo === "Todos" || company.tipo === filters.tipo)
        && (filters.modalidad === "Todas" || company.modalidad === filters.modalidad);
    });
  }, [companies, search, filters]);

  const selected = filtered.find((company) => company.id === selectedId) ?? filtered[0];
  const centerLat = selected?.lat ?? 19.0414;
  const centerLng = selected?.lng ?? -98.2063;

  useEffect(() => {
    if (selected) {
      mapRef.current?.animateToRegion?.({ latitude: selected.lat, longitude: selected.lng, latitudeDelta: 0.025, longitudeDelta: 0.025 }, 500);
    }
  }, [selected]);

  function selectCompany(company: Company) {
    setSelectedId(company.id);
    mapRef.current?.animateToRegion?.({ latitude: company.lat, longitude: company.lng, latitudeDelta: 0.025, longitudeDelta: 0.025 }, 500);
  }

  function openFilter(key: FilterKey, title: string, values: string[]) {
    const allLabel = key === "carrera" || key === "modalidad" ? "Todas" : "Todos";
    setDialog({ key, title, options: [allLabel, ...Array.from(new Set(values)).sort((a, b) => a.localeCompare(b, "es"))] });
  }

  function filterLabel(key: FilterKey) {
    const labels: Record<FilterKey, string> = { carrera: "Carrera", giro: "Giro", tipo: "Tipo", modalidad: "Modalidad" };
    return `${labels[key]} · ${filters[key]}`;
  }

  const mapRegion = { latitude: centerLat, longitude: centerLng, latitudeDelta: 0.08, longitudeDelta: 0.08 };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.back} onPress={() => router.back()}><Ionicons name="arrow-back" size={18} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.backText}>Volver a Empleo</Text></TouchableOpacity>
        <View style={styles.headingRow}><View style={styles.icon}><Ionicons name="map-outline" size={22} color={UniLifeTheme.swatches.hex_324f40} /></View><View><Text style={styles.title}>Mapa de empresas</Text><Text style={styles.subtitle}>Ubicaciones de los convenios disponibles</Text></View></View>

        <View style={styles.searchBox}><Ionicons name="search-outline" size={18} color={UniLifeTheme.swatches.hex_68756d} /><TextInput value={search} onChangeText={setSearch} placeholder="Buscar empresa, puesto o colonia" placeholderTextColor={UniLifeTheme.swatches.hex_818a84} style={styles.searchInput} /></View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
          {([
            ["carrera", "Carrera", companies.map((item) => item.carrera)],
            ["giro", "Giro", companies.map((item) => item.giro)],
            ["tipo", "Tipo", companies.map((item) => item.tipo)],
            ["modalidad", "Modalidad", companies.map((item) => item.modalidad)],
          ] as [FilterKey, string, string[]][]).map(([key, title, values]) => (
            <TouchableOpacity key={key} style={styles.filterChip} onPress={() => openFilter(key, title, values)}><Text style={styles.filterText}>{filterLabel(key)}</Text><Ionicons name="chevron-down" size={14} color={UniLifeTheme.swatches.hex_324f40} /></TouchableOpacity>
          ))}
        </ScrollView>

        {loading ? <View style={styles.loading}><ActivityIndicator color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.muted}>Cargando mapa…</Text></View> : filtered.length === 0 ? (
          <View style={styles.empty}><Text style={styles.emptyTitle}>No hay empresas con esos filtros</Text><Text style={styles.muted}>Cambia la búsqueda o algún filtro.</Text></View>
        ) : Platform.OS === "web" ? (
          <View style={styles.mapFrame}>
            <Text style={styles.mapCaption}>{selected?.empresa ?? "Empresas en Puebla"}: {selected?.direccion}, {selected?.colonia}, {selected?.ciudad}</Text>
            <iframe
              title="Mapa de empresas de UniLife Empleo"
              style={styles.map as any}
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${centerLng - 0.025}%2C${centerLat - 0.02}%2C${centerLng + 0.025}%2C${centerLat + 0.02}&layer=mapnik&marker=${centerLat}%2C${centerLng}`}
            />
            <Text style={styles.mapHelp}>Selecciona una empresa de la lista para centrar el mapa en su ubicación.</Text>
          </View>
        ) : MapView && Marker ? (
          <MapView ref={mapRef} style={styles.map} initialRegion={mapRegion}>
            {filtered.map((company) => <Marker key={company.id} coordinate={{ latitude: company.lat, longitude: company.lng }} title={company.empresa} description={`${company.puesto} · ${company.colonia}`} onPress={() => setSelectedId(company.id)} />)}
          </MapView>
        ) : <View style={styles.loading}><ActivityIndicator color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.muted}>Preparando el mapa…</Text></View>}

        {selected && <View style={styles.selectedCard}>
          <View style={styles.selectedHeading}><Text style={styles.company}>{selected.empresa}</Text>{selected.es_demo && <View style={styles.demoBadge}><Text style={styles.demoText}>Demo</Text></View>}</View>
          <Text style={styles.position}>{selected.puesto} · {selected.tipo}</Text>
          <Text style={styles.address}>{selected.direccion}, {selected.colonia}, {selected.ciudad}</Text>
          <Text style={styles.meta}>{selected.carrera} · {selected.modalidad}</Text>
        </View>}

        <Text style={styles.listTitle}>Empresas ({filtered.length})</Text>
        {filtered.map((company) => (
          <TouchableOpacity key={company.id} style={[styles.companyRow, selected?.id === company.id && styles.companyRowSelected]} onPress={() => selectCompany(company)}>
            <Ionicons name="location" size={18} color={selected?.id === company.id ? UniLifeTheme.swatches.hex_324f40 : UniLifeTheme.swatches.hex_87928a} />
            <View style={{ flex: 1 }}><Text style={styles.rowCompany}>{company.empresa}{company.es_demo ? " · Demo" : ""}</Text><Text style={styles.rowDetail}>{company.colonia} · {company.puesto}</Text></View>
            <Ionicons name="chevron-forward" size={16} color={UniLifeTheme.swatches.hex_87928a} />
          </TouchableOpacity>
        ))}
      </ScrollView>

      <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => setDialog(null)}>
        <View style={styles.modalBackdrop}><View style={styles.modalCard}><Text style={styles.modalTitle}>Filtrar por {dialog?.title.toLowerCase()}</Text><ScrollView style={{ flexGrow: 0, maxHeight: 350 }}>
          {dialog?.options.map((option) => <TouchableOpacity key={option} style={styles.option} onPress={() => { if (dialog) setFilters((current) => ({ ...current, [dialog.key]: option })); setDialog(null); }}><Text style={styles.optionText}>{option}</Text>{filters[dialog.key] === option && <Ionicons name="checkmark" size={18} color={UniLifeTheme.swatches.hex_324f40} />}</TouchableOpacity>)}
        </ScrollView><TouchableOpacity style={styles.closeButton} onPress={() => setDialog(null)}><Text style={styles.closeText}>Cerrar</Text></TouchableOpacity></View></View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { width: "100%", maxWidth: 900, alignSelf: "center", padding: 16, paddingBottom: 34 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginBottom: 13 },
  backText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "700" },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 13 },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UniLifeTheme.swatches.hex_dce7e1, alignItems: "center", justifyContent: "center", marginRight: 11 },
  title: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 22, fontWeight: "800" },
  subtitle: { color: UniLifeTheme.swatches.hex_68766d, fontSize: 12, marginTop: 3 },
  searchBox: { minHeight: 44, borderRadius: 12, backgroundColor: UniLifeTheme.swatches.hex_fff, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e2e7e2, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 8 },
  searchInput: { flex: 1, color: UniLifeTheme.swatches.hex_24372d, fontSize: 13, paddingVertical: 9, outlineStyle: "none" as any },
  filters: { gap: 8, paddingVertical: 11 },
  filterChip: { minHeight: 33, borderRadius: 17, borderColor: UniLifeTheme.swatches.hex_cbd7ce, borderWidth: 1, backgroundColor: UniLifeTheme.swatches.hex_fff, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  filterText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 11, fontWeight: "600" },
  mapFrame: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 15, padding: 9, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e1e8e2 },
  mapCaption: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 12, fontWeight: "700", paddingHorizontal: 4, paddingBottom: 8 },
  map: { width: "100%", height: 360, borderRadius: 10, borderWidth: 0 },
  mapHelp: { color: UniLifeTheme.swatches.hex_718077, fontSize: 11, paddingHorizontal: 4, paddingTop: 8 },
  loading: { minHeight: 200, alignItems: "center", justifyContent: "center", gap: 10 },
  muted: { color: UniLifeTheme.swatches.hex_718077, fontSize: 12 },
  empty: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 14, padding: 24, alignItems: "center" },
  emptyTitle: { color: UniLifeTheme.swatches.hex_324f40, fontWeight: "700", marginBottom: 6 },
  selectedCard: { backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, borderRadius: 14, padding: 13, marginTop: 10 },
  selectedHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 9 },
  company: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 15, fontWeight: "800", flex: 1 },
  demoBadge: { backgroundColor: UniLifeTheme.swatches.hex_fff1d6, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  demoText: { color: UniLifeTheme.swatches.hex_805d20, fontSize: 10, fontWeight: "800" },
  position: { color: UniLifeTheme.swatches.hex_52645a, fontSize: 12, marginTop: 5 },
  address: { color: UniLifeTheme.swatches.hex_52645a, fontSize: 12, marginTop: 4 },
  meta: { color: UniLifeTheme.swatches.hex_718077, fontSize: 11, marginTop: 4 },
  listTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 15, fontWeight: "800", marginTop: 17, marginBottom: 8 },
  companyRow: { flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 12, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e5eae6, paddingHorizontal: 11, minHeight: 55, marginBottom: 7 },
  companyRowSelected: { borderColor: UniLifeTheme.swatches.hex_95af9c, backgroundColor: UniLifeTheme.swatches.hex_f7faf7 },
  rowCompany: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 12, fontWeight: "700" },
  rowDetail: { color: UniLifeTheme.swatches.hex_718077, fontSize: 10, marginTop: 3 },
  modalBackdrop: { flex: 1, backgroundColor: UniLifeTheme.swatches.rgba_rgba_20_32_25_0_42, justifyContent: "center", padding: 22 },
  modalCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 18, padding: 18, maxHeight: "75%", width: "100%", maxWidth: 440, alignSelf: "center" },
  modalTitle: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 18, fontWeight: "800", marginBottom: 10 },
  option: { minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: UniLifeTheme.swatches.hex_e8ece8, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionText: { color: UniLifeTheme.swatches.hex_34483b, fontSize: 14 },
  closeButton: { backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, borderRadius: 11, minHeight: 42, alignItems: "center", justifyContent: "center", marginTop: 12 },
  closeText: { color: UniLifeTheme.swatches.hex_324f40, fontWeight: "700" },
});
