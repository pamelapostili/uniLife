import { UniLifeTheme } from "@/constants/theme";
import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo, ActivityIndicator, Image, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Text,
  TextInput, TouchableOpacity, useWindowDimensions, View,
} from "react-native";
import CompanyMap from "../components/empleo-map/CompanyMap";
import { initials, PERSON_COLOR, TYPE_COLORS, TYPE_ICONS, typeColor, type CompanyMapHandle, type LatLng, type MapCompany, type MapPerson } from "../components/empleo-map/types";
import demoOffers from "../lib/empleo-demo.json";
import { distanceKm, formatDistance } from "../lib/geo";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type FilterKey = "carrera" | "giro" | "modalidad";
type FilterDialog = { key: FilterKey; title: string; options: string[] } | null;
type SortKey = "az" | "cerca";

const CACHE_KEY = "unilife:empleo:convenios:v1";
const FAVORITES_KEY = (userId: string) => `unilife:empleo:favoritos:${userId}`;
const ALL = "Todas";
const NO_FILTERS: Record<FilterKey, string> = { carrera: ALL, giro: ALL, modalidad: ALL };
const FILTER_LABELS: Record<FilterKey, string> = { carrera: "Carrera", giro: "Giro", modalidad: "Modalidad" };
const TOUR_INTERVAL_MS = 5200;
const TYPES = Object.keys(TYPE_COLORS);
const RADIOS: (number | null)[] = [null, 1, 3, 5, 10];

function avatarFor(name: string | null | undefined, url: string | null | undefined, seed: string) {
  return url || `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(name ?? seed)}`;
}

function enLinea(updatedAt: string | null | undefined) {
  return !!updatedAt && Date.now() - new Date(updatedAt).getTime() < 3 * 60 * 1000;
}

export default function EmpleoMapaScreen() {
  const router = useRouter();
  const { user } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const { width, height } = useWindowDimensions();
  const wide = width >= 960;

  const mapRef = useRef<CompanyMapHandle | null>(null);
  const pageRef = useRef<ScrollView | null>(null);
  const carouselRef = useRef<ScrollView | null>(null);
  const carouselTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [companies, setCompanies] = useState<MapCompany[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(NO_FILTERS);
  const [activeTypes, setActiveTypes] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<FilterDialog>(null);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [mode3D, setMode3D] = useState(true);
  const [orbiting, setOrbiting] = useState(false);
  const [touring, setTouring] = useState(false);
  const [userLocation, setUserLocation] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>("az");
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState("");
  const [reduceMotion, setReduceMotion] = useState(false);
  const [people, setPeople] = useState<MapPerson[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState<string | undefined>();
  const [showCompanies, setShowCompanies] = useState(true);
  const [showPeople, setShowPeople] = useState(true);
  const [radiusKm, setRadiusKm] = useState<number | null>(null);
  const [radiusOpen, setRadiusOpen] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => undefined);
  }, []);

  // --- Datos -----------------------------------------------------------------
  useEffect(() => {
    void (async () => {
      let cached: MapCompany[] = [];
      try {
        const saved = await AsyncStorage.getItem(CACHE_KEY);
        if (saved) cached = JSON.parse(saved);
      } catch { cached = []; }
      try {
        const { data, error } = await supabase.from("convenios")
          .select("id, empresa, giro, carrera, tipo, puesto, modalidad, direccion, colonia, ciudad, lat, lng, es_demo")
          .eq("activo", true).order("empresa");
        const list = !error && data?.length ? data as MapCompany[] : cached.length ? cached : demoOffers as MapCompany[];
        setCompanies(list.map((item) => ({ ...item, lat: Number(item.lat), lng: Number(item.lng) })));
        if (!error && data?.length) await AsyncStorage.setItem(CACHE_KEY, JSON.stringify(list));
      } catch {
        setCompanies(cached.length ? cached : demoOffers as MapCompany[]);
      }
      setLoading(false);
    })();
  }, []);

  const userKey = user?.id ?? "presentacion";
  useEffect(() => {
    void (async () => {
      let local: string[] = [];
      try { local = JSON.parse((await AsyncStorage.getItem(FAVORITES_KEY(userKey))) ?? "[]"); } catch { local = []; }
      if (!user) { setFavorites(new Set(local)); return; }
      const { data, error } = await supabase.from("favoritos").select("convenio_id").eq("user_id", user.id);
      setFavorites(new Set(error || !data ? local : [...local, ...data.map((row) => String(row.convenio_id))]));
    })();
  }, [user, userKey]);

  // Amigos (solicitud aceptada) que compartieron su ubicación en Cercanos.
  useEffect(() => {
    if (!user) { setPeople([]); return; }
    let active = true;
    const load = async () => {
      const { data: accepted } = await supabase.from("message_requests")
        .select("sender_id, receiver_id").eq("status", "accepted")
        .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);
      const ids = (accepted ?? []).map((r) => (r.sender_id === user.id ? r.receiver_id : r.sender_id));
      if (!ids.length) { if (active) setPeople([]); return; }
      const { data } = await supabase.from("profiles")
        .select("id, full_name, avatar_url, latitude, longitude, updated_at")
        .in("id", ids).not("latitude", "is", null).not("longitude", "is", null).limit(100);
      if (!active) return;
      setPeople((data ?? []).map((p) => ({
        id: p.id, name: p.full_name || "Amigo", avatarUrl: avatarFor(p.full_name, p.avatar_url, p.id),
        lat: Number(p.latitude), lng: Number(p.longitude), online: enLinea(p.updated_at),
      })));
    };
    void load();
    const timer = setInterval(load, 60_000);
    return () => { active = false; clearInterval(timer); };
  }, [user]);

  // Si ya diste permiso de ubicación, el mapa te muestra sin preguntar otra vez.
  useEffect(() => {
    void (async () => {
      try {
        const { granted } = await Location.getForegroundPermissionsAsync();
        if (!granted) return;
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        setUserLocation({ latitude: position.coords.latitude, longitude: position.coords.longitude });
      } catch {
        // Sin ubicación el mapa funciona igual.
      }
    })();
  }, []);

  // --- Filtros y orden -------------------------------------------------------
  const filtered = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-MX");
    const list = companies.filter((company) => {
      if (radiusKm && userLocation && distanceKm(userLocation, { latitude: company.lat, longitude: company.lng }) > radiusKm) return false;
      const matchesText = !query || [company.empresa, company.puesto, company.carrera, company.colonia, company.giro]
        .some((value) => value?.toLocaleLowerCase("es-MX").includes(query));
      return matchesText
        && (activeTypes.size === 0 || activeTypes.has(company.tipo))
        && (filters.carrera === ALL || company.carrera === filters.carrera)
        && (filters.giro === ALL || company.giro === filters.giro)
        && (filters.modalidad === ALL || company.modalidad === filters.modalidad);
    });
    if (sortBy === "cerca" && userLocation) {
      return [...list].sort((a, b) => distanceKm(userLocation, { latitude: a.lat, longitude: a.lng }) - distanceKm(userLocation, { latitude: b.lat, longitude: b.lng }));
    }
    return [...list].sort((a, b) => a.empresa.localeCompare(b.empresa, "es"));
  }, [companies, search, activeTypes, filters, sortBy, userLocation, radiusKm]);

  const nearbyPeople = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-MX");
    const list = people.filter((person) => {
      if (query && !person.name.toLocaleLowerCase("es-MX").includes(query)) return false;
      return !(radiusKm && userLocation && distanceKm(userLocation, { latitude: person.lat, longitude: person.lng }) > radiusKm);
    });
    if (!userLocation) return list;
    return [...list].sort((a, b) => distanceKm(userLocation, { latitude: a.lat, longitude: a.lng }) - distanceKm(userLocation, { latitude: b.lat, longitude: b.lng }));
  }, [people, search, radiusKm, userLocation]);
  const selectedPerson = showPeople ? nearbyPeople.find((person) => person.id === selectedPersonId) : undefined;
  const personDistance = (person: MapPerson) => (userLocation ? distanceKm(userLocation, { latitude: person.lat, longitude: person.lng }) : null);

  const selected = filtered.find((company) => company.id === selectedId);
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    companies.forEach((company) => { counts[company.tipo] = (counts[company.tipo] ?? 0) + 1; });
    return counts;
  }, [companies]);
  const coloniaCount = useMemo(() => new Set(filtered.map((company) => company.colonia)).size, [filtered]);
  const remoteCount = useMemo(() => filtered.filter((company) => company.modalidad !== "Presencial").length, [filtered]);
  const distanceTo = useCallback((company: MapCompany) => (
    userLocation ? distanceKm(userLocation, { latitude: company.lat, longitude: company.lng }) : null
  ), [userLocation]);
  const nearest = useMemo(() => {
    if (!userLocation || !filtered.length) return null;
    return filtered.reduce((best, company) => ((distanceTo(company) ?? Infinity) < (distanceTo(best) ?? Infinity) ? company : best));
  }, [filtered, userLocation, distanceTo]);
  const activeFilterCount = activeTypes.size + Object.values(filters).filter((value) => value !== ALL).length + (search ? 1 : 0) + (radiusKm ? 1 : 0);

  // Si los filtros dejan fuera a la empresa seleccionada, se deselecciona.
  useEffect(() => {
    if (selectedId && !filtered.some((company) => company.id === selectedId)) setSelectedId(undefined);
  }, [filtered, selectedId]);

  // --- Carrusel (móvil) sincronizado con el mapa ------------------------------
  const cardWidth = Math.min(width - 56, 340);
  const cardStep = cardWidth + 12;
  useEffect(() => {
    if (wide || !selectedId) return;
    const index = filtered.findIndex((company) => company.id === selectedId);
    if (index >= 0) carouselRef.current?.scrollTo({ x: index * cardStep, animated: !reduceMotion });
  }, [selectedId, filtered, wide, cardStep, reduceMotion]);

  function onCarouselScroll(x: number) {
    if (carouselTimer.current) clearTimeout(carouselTimer.current);
    carouselTimer.current = setTimeout(() => {
      const company = filtered[Math.max(0, Math.min(filtered.length - 1, Math.round(x / cardStep)))];
      if (company && company.id !== selectedId) {
        stopAutoplay();
        setSelectedId(company.id);
      }
    }, 160);
  }

  // --- Recorrido automático -------------------------------------------------
  useEffect(() => {
    if (!touring || !filtered.length) return;
    const advance = () => setSelectedId((current) => {
      const index = filtered.findIndex((company) => company.id === current);
      return filtered[(index + 1) % filtered.length].id;
    });
    advance();
    const timer = setInterval(advance, TOUR_INTERVAL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touring]);

  const tourIndex = selected ? filtered.findIndex((company) => company.id === selected.id) + 1 : 0;

  function stopAutoplay() {
    setTouring(false);
    setOrbiting(false);
  }

  function selectPerson(id: string, fromList = false) {
    stopAutoplay();
    setSelectedId(undefined);
    setSelectedPersonId(id);
    if (fromList && !wide) pageRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }

  function chooseRadius(value: number | null) {
    setRadiusOpen(false);
    setRadiusKm(value);
    if (value && !userLocation) void locateMe();
  }

  function selectCompany(id: string, fromList = false) {
    stopAutoplay();
    setSelectedPersonId(undefined);
    setSelectedId(id);
    if (fromList && !wide) pageRef.current?.scrollTo({ y: 0, animated: !reduceMotion });
  }

  // --- Acciones -------------------------------------------------------------
  async function locateMe() {
    if (userLocation) {
      mapRef.current?.flyToUser(userLocation);
      return;
    }
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setNotice("Sin permiso de ubicación. Actívalo para ver qué empresas te quedan más cerca.");
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const location = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setUserLocation(location);
      setSortBy("cerca");
      stopAutoplay();
      mapRef.current?.flyToUser(location);
      setNotice("Ordenamos las empresas de la más cercana a la más lejana.");
    } catch {
      setNotice("No pudimos obtener tu ubicación. Intenta de nuevo en un momento.");
    } finally {
      setLocating(false);
    }
  }

  function openDirections(company: MapCompany) {
    void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${company.lat},${company.lng}`);
  }

  async function shareCompany(company: MapCompany) {
    const url = `https://www.google.com/maps/search/?api=1&query=${company.lat},${company.lng}`;
    try {
      await Share.share({ message: `${company.empresa} busca ${company.puesto} (${company.tipo}, ${company.modalidad}). ${company.direccion}, ${company.colonia}. ${url}` });
    } catch {
      // La persona canceló o el navegador no permite compartir.
    }
  }

  async function toggleFavorite(company: MapCompany) {
    const saved = favorites.has(company.id);
    const next = new Set(favorites);
    if (saved) next.delete(company.id);
    else next.add(company.id);
    setFavorites(next);
    let synced = false;
    if (user) {
      const result = saved
        ? await supabase.from("favoritos").delete().eq("user_id", user.id).eq("convenio_id", company.id)
        : await supabase.from("favoritos").upsert({ user_id: user.id, convenio_id: company.id }, { onConflict: "user_id,convenio_id" });
      synced = !result.error;
    }
    if (!synced) await AsyncStorage.setItem(FAVORITES_KEY(userKey), JSON.stringify([...next]));
    setNotice(saved ? "Quitaste esta empresa de tus guardados." : synced ? "Guardada en tus ofertas." : "Guardada en este dispositivo.");
  }

  function toggleType(tipo: string) {
    stopAutoplay();
    setActiveTypes((current) => {
      const next = new Set(current);
      if (next.has(tipo)) next.delete(tipo);
      else next.add(tipo);
      return next.size === TYPES.length ? new Set() : next;
    });
  }

  function clearFilters() {
    setRadiusKm(null);
    setSearch("");
    setFilters(NO_FILTERS);
    setActiveTypes(new Set());
  }

  function openFilter(key: FilterKey) {
    const values = Array.from(new Set(companies.map((company) => company[key]))).sort((a, b) => a.localeCompare(b, "es"));
    setDialog({ key, title: FILTER_LABELS[key], options: [ALL, ...values] });
  }

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3800);
    return () => clearTimeout(timer);
  }, [notice]);

  // --- UI -------------------------------------------------------------------
  const glass = {
    backgroundColor: dark ? "rgba(27,43,34,0.86)" : "rgba(255,255,255,0.9)",
    borderColor: dark ? "rgba(63,191,138,0.18)" : "rgba(19,38,28,0.08)",
    ...(Platform.OS === "web" ? ({ backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)" } as object) : {}),
  };

  const mapHeight = wide ? undefined : Math.round(Math.max(460, Math.min(height * 0.68, 700)));

  const controls: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; active?: boolean; busy?: boolean; text?: string; onPress: () => void }[] = [
    { key: "3d", icon: "cube-outline", text: mode3D ? "3D" : "2D", label: mode3D ? "Cambiar a vista 2D" : "Cambiar a vista 3D", active: mode3D, onPress: () => { setOrbiting(false); setMode3D((value) => !value); } },
    { key: "orbit", icon: "sync-outline", label: orbiting ? "Detener giro 360°" : "Girar 360°", active: orbiting, onPress: () => { setTouring(false); setMode3D(true); setOrbiting((value) => !value); } },
    { key: "tour", icon: touring ? "pause" : "play", label: touring ? "Detener recorrido" : "Recorrido automático", active: touring, onPress: () => { setOrbiting(false); setMode3D(true); setTouring((value) => !value); } },
    { key: "locate", icon: "navigate", label: "Mi ubicación", active: !!userLocation, busy: locating, onPress: () => void locateMe() },
    { key: "fit", icon: "scan-outline", label: "Ver todo", onPress: () => { stopAutoplay(); setSelectedId(undefined); setSelectedPersonId(undefined); mapRef.current?.fitAll(); } },
  ];

  const mapSection = (
    <View style={[styles.mapSection, wide ? styles.mapSectionWide : { height: mapHeight }, { backgroundColor: palette.surfaceMuted }]}>
      {loading ? (
        <View style={styles.center}><ActivityIndicator color={palette.primary} /><Text style={[styles.muted, { color: palette.textMuted }]}>Cargando mapa…</Text></View>
      ) : (
        <CompanyMap
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          companies={showCompanies ? filtered : []}
          selectedId={selectedId}
          onSelect={(id) => selectCompany(id)}
          people={showPeople ? nearbyPeople : []}
          selectedPersonId={selectedPersonId}
          onSelectPerson={(id) => selectPerson(id)}
          mode3D={mode3D}
          orbiting={orbiting}
          onUserGesture={stopAutoplay}
          dark={dark}
          userLocation={userLocation}
          reduceMotion={reduceMotion}
        />
      )}

      {/* Barra superior flotante: búsqueda, tipos y filtros */}
      <View style={styles.topOverlay} pointerEvents="box-none">
        <View style={[styles.searchBar, glass]}>
          <Ionicons name="search" size={18} color={palette.textMuted} />
          <TextInput
            value={search}
            onChangeText={(value) => { stopAutoplay(); setSearch(value); }}
            placeholder="Buscar empresa, puesto, colonia o amigo"
            placeholderTextColor={palette.textMuted}
            style={[styles.searchInput, { color: palette.text }]}
            accessibilityLabel="Buscar empresas en el mapa"
          />
          {!!search && <TouchableOpacity onPress={() => setSearch("")} accessibilityLabel="Borrar búsqueda"><Ionicons name="close-circle" size={18} color={palette.textMuted} /></TouchableOpacity>}
          <View style={[styles.countPill, { backgroundColor: palette.primary }]}><Text style={[styles.countPillText, { color: palette.onPrimary }]}>{(showCompanies ? filtered.length : 0) + (showPeople ? nearbyPeople.length : 0)}</Text></View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <TouchableOpacity onPress={() => { stopAutoplay(); setShowCompanies((v) => !v); }} style={[styles.chip, glass, showCompanies && { backgroundColor: palette.primary, borderColor: palette.primary }]} accessibilityRole="switch" accessibilityState={{ checked: showCompanies }} accessibilityLabel="Mostrar empresas">
            <Ionicons name="business" size={13} color={showCompanies ? palette.onPrimary : palette.text} />
            <Text style={[styles.chipText, { color: showCompanies ? palette.onPrimary : palette.text }]}>Empresas {filtered.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { stopAutoplay(); setShowPeople((v) => !v); }} style={[styles.chip, glass, showPeople && { backgroundColor: PERSON_COLOR, borderColor: PERSON_COLOR }]} accessibilityRole="switch" accessibilityState={{ checked: showPeople }} accessibilityLabel="Mostrar amigos cercanos">
            <Ionicons name="people" size={13} color={showPeople ? "#fff" : palette.text} />
            <Text style={[styles.chipText, { color: showPeople ? "#fff" : palette.text }]}>Amigos {nearbyPeople.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setRadiusOpen(true)} style={[styles.chip, glass, !!radiusKm && { backgroundColor: palette.primary, borderColor: palette.primary }]} accessibilityRole="button">
            <Ionicons name="radio-button-on" size={13} color={radiusKm ? palette.onPrimary : palette.textMuted} />
            <Text style={[styles.chipText, { color: radiusKm ? palette.onPrimary : palette.text }]}>{radiusKm ? `A ${radiusKm} km` : "Distancia"}</Text>
            <Ionicons name="chevron-down" size={13} color={radiusKm ? palette.onPrimary : palette.textMuted} />
          </TouchableOpacity>
          {showCompanies && TYPES.map((tipo) => {
            const on = activeTypes.size === 0 || activeTypes.has(tipo);
            return (
              <TouchableOpacity key={tipo} onPress={() => toggleType(tipo)} style={[styles.chip, glass, !on && styles.chipOff]} accessibilityRole="button" accessibilityState={{ selected: activeTypes.has(tipo) }} accessibilityLabel={`Filtrar por ${tipo}`}>
                <View style={[styles.legendDot, { backgroundColor: typeColor(tipo) }]}><Ionicons name={TYPE_ICONS[tipo]} size={10} color="#fff" /></View>
                <Text style={[styles.chipText, { color: palette.text }]}>{tipo}</Text>
                <Text style={[styles.chipCount, { color: palette.textMuted }]}>{typeCounts[tipo] ?? 0}</Text>
              </TouchableOpacity>
            );
          })}
          {showCompanies && (Object.keys(FILTER_LABELS) as FilterKey[]).map((key) => {
            const on = filters[key] !== ALL;
            return (
              <TouchableOpacity key={key} onPress={() => openFilter(key)} style={[styles.chip, glass, on && { backgroundColor: palette.primary, borderColor: palette.primary }]} accessibilityRole="button">
                <Text style={[styles.chipText, { color: on ? palette.onPrimary : palette.text }]} numberOfLines={1}>{on ? filters[key] : FILTER_LABELS[key]}</Text>
                <Ionicons name="chevron-down" size={13} color={on ? palette.onPrimary : palette.textMuted} />
              </TouchableOpacity>
            );
          })}
          {activeFilterCount > 0 && (
            <TouchableOpacity onPress={clearFilters} style={[styles.chip, glass]} accessibilityRole="button">
              <Ionicons name="refresh" size={13} color={palette.danger} />
              <Text style={[styles.chipText, { color: palette.danger }]}>Limpiar</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
        {touring && selected && (
          <View style={[styles.tourBadge, glass]}>
            <View style={[styles.liveDot, { backgroundColor: UniLifeTheme.brand.pink }]} />
            <Text style={[styles.tourText, { color: palette.text }]}>Recorrido · {tourIndex} de {filtered.length}</Text>
            <Text style={[styles.tourHint, { color: palette.textMuted }]}>Toca el mapa para detener</Text>
          </View>
        )}
      </View>

      {/* Controles de cámara */}
      <View style={[styles.controls, { top: 132 }]} pointerEvents="box-none">
        {controls.map((control) => (
          <TouchableOpacity
            key={control.key}
            onPress={control.onPress}
            style={[styles.controlButton, glass, control.active && { backgroundColor: palette.primary, borderColor: palette.primary }]}
            accessibilityRole="button"
            accessibilityLabel={control.label}
            accessibilityState={{ selected: !!control.active }}
            {...(Platform.OS === "web" ? { title: control.label } as object : {})}
          >
            {control.busy ? <ActivityIndicator size="small" color={palette.primary} />
              : control.text ? <Text style={[styles.controlText, { color: control.active ? palette.onPrimary : palette.text }]}>{control.text}</Text>
              : <Ionicons name={control.icon} size={19} color={control.active ? palette.onPrimary : palette.text} />}
          </TouchableOpacity>
        ))}
      </View>

      {/* Carrusel de empresas sobre el mapa (móvil) */}
      {!wide && !loading && showCompanies && filtered.length > 0 && (
        <ScrollView
          ref={carouselRef}
          horizontal
          style={styles.carousel}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
          showsHorizontalScrollIndicator={false}
          snapToInterval={cardStep}
          decelerationRate="fast"
          onScroll={(event) => onCarouselScroll(event.nativeEvent.contentOffset.x)}
          scrollEventThrottle={64}
        >
          {filtered.map((company) => {
            const isSelected = company.id === selectedId;
            const distance = distanceTo(company);
            return (
              <TouchableOpacity
                key={company.id}
                activeOpacity={0.9}
                onPress={() => selectCompany(company.id)}
                style={[styles.carouselCard, glass, { width: cardWidth }, isSelected && { borderColor: typeColor(company.tipo), borderWidth: 2 }]}
              >
                <View style={[styles.avatar, { backgroundColor: typeColor(company.tipo) }]}><Text style={styles.avatarText}>{initials(company.empresa)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.cardTitle, { color: palette.text }]} numberOfLines={1}>{company.empresa}</Text>
                  <Text style={[styles.cardSubtitle, { color: palette.textMuted }]} numberOfLines={1}>{company.puesto}</Text>
                  <Text style={[styles.cardMeta, { color: palette.textMuted }]} numberOfLines={1}>
                    {company.tipo} · {company.modalidad}{distance != null ? ` · ${formatDistance(distance)}` : ""}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => openDirections(company)} style={[styles.roundAction, { backgroundColor: palette.primary }]} accessibilityLabel={`Cómo llegar a ${company.empresa}`}>
                  <Ionicons name="navigate" size={16} color={palette.onPrimary} />
                </TouchableOpacity>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {!!notice && (
        <View style={[styles.toast, wide ? { bottom: 20 } : { bottom: 112 }, glass]}>
          <Ionicons name="information-circle" size={16} color={palette.primary} />
          <Text style={[styles.toastText, { color: palette.text }]}>{notice}</Text>
        </View>
      )}
    </View>
  );

  const stats = (
    <View style={styles.statsRow}>
      <StatTile icon="business" value={String(filtered.length)} label="Empresas" palette={palette} />
      {user ? (
        <StatTile icon="people" value={String(nearbyPeople.length)} label={userLocation ? "Amigos cerca" : "Amigos en el mapa"} palette={palette} />
      ) : (
        <StatTile icon="location" value={String(coloniaCount)} label="Colonias" palette={palette} />
      )}
      {nearest ? (
        <StatTile icon="walk" value={formatDistance(distanceTo(nearest) ?? 0)} label="La más cercana" palette={palette} onPress={() => selectCompany(nearest.id, true)} />
      ) : (
        <StatTile icon="laptop-outline" value={String(remoteCount)} label="Remoto o híbrido" palette={palette} />
      )}
    </View>
  );

  const personDetail = selectedPerson ? (
    <View style={[styles.detailCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={[styles.detailAccent, { backgroundColor: PERSON_COLOR }]} />
      <View style={styles.detailHeader}>
        <Image source={{ uri: selectedPerson.avatarUrl }} style={[styles.avatarLarge, { borderWidth: 3, borderColor: PERSON_COLOR }]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.detailTitle, { color: palette.text }]} numberOfLines={1}>{selectedPerson.name}</Text>
          <View style={styles.statusRow}>
            <View style={[styles.statusDot, { backgroundColor: selectedPerson.online ? UniLifeTheme.brand.accent : palette.border }]} />
            <Text style={[styles.detailRole, { color: palette.textMuted, marginTop: 0 }]}>
              {selectedPerson.online ? "En línea" : "Ubicación compartida"}
              {personDistance(selectedPerson) != null ? ` · a ${formatDistance(personDistance(selectedPerson) ?? 0)} de ti` : ""}
            </Text>
          </View>
        </View>
        <TouchableOpacity onPress={() => setSelectedPersonId(undefined)} accessibilityLabel="Cerrar detalle" hitSlop={10}>
          <Ionicons name="close" size={20} color={palette.textMuted} />
        </TouchableOpacity>
      </View>
      <View style={styles.actionsRow}>
        <ActionButton icon="person-circle-outline" label="Ver perfil" primary palette={palette} onPress={() => router.push(`/usuario/${selectedPerson.id}`)} />
        <ActionButton icon="chatbubbles-outline" label="Mis chats" palette={palette} onPress={() => router.push("/chats")} />
      </View>
    </View>
  ) : null;

  const friendsStrip = (
    <View style={{ marginBottom: 16 }}>
      <Text style={[styles.listTitle, { color: palette.text, marginBottom: 10 }]}>Amigos en el mapa <Text style={{ color: palette.textMuted }}>({nearbyPeople.length})</Text></Text>
      {!user ? (
        <View style={[styles.hintCard, { backgroundColor: palette.surfaceMuted, marginBottom: 0 }]}>
          <Ionicons name="people-outline" size={18} color={PERSON_COLOR} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>Inicia sesión para ver en el mapa a tus amigos cercanos.</Text>
        </View>
      ) : nearbyPeople.length === 0 ? (
        <View style={[styles.hintCard, { backgroundColor: palette.surfaceMuted, marginBottom: 0 }]}>
          <Ionicons name="people-outline" size={18} color={PERSON_COLOR} />
          <Text style={[styles.hintText, { color: palette.textMuted }]}>
            {radiusKm ? `Ningún amigo a menos de ${radiusKm} km.` : "Tus amigos aparecen aquí cuando comparten su ubicación en Cercanos."}{" "}
            <Text onPress={() => router.push("/cercanos")} style={{ color: palette.primary, fontWeight: "800" }}>Ir a Cercanos</Text>
          </Text>
        </View>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
          {nearbyPeople.map((person) => {
            const on = person.id === selectedPersonId;
            const distance = personDistance(person);
            return (
              <TouchableOpacity key={person.id} onPress={() => selectPerson(person.id, true)} style={[styles.friend, { backgroundColor: palette.surface, borderColor: on ? PERSON_COLOR : palette.border }]}>
                <View>
                  <Image source={{ uri: person.avatarUrl }} style={styles.friendAvatar} />
                  {person.online && <View style={styles.friendOnline} />}
                </View>
                <Text style={[styles.friendName, { color: palette.text }]} numberOfLines={1}>{person.name.split(" ")[0]}</Text>
                <Text style={[styles.friendMeta, { color: palette.textMuted }]}>{distance != null ? formatDistance(distance) : person.online ? "En línea" : "—"}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );

  const detail = personDetail ?? (selected ? (
    <View style={[styles.detailCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={[styles.detailAccent, { backgroundColor: typeColor(selected.tipo) }]} />
      <View style={styles.detailHeader}>
        <View style={[styles.avatarLarge, { backgroundColor: typeColor(selected.tipo) }]}><Text style={styles.avatarLargeText}>{initials(selected.empresa)}</Text></View>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text style={[styles.detailTitle, { color: palette.text }]} numberOfLines={2}>{selected.empresa}</Text>
            {selected.es_demo && <View style={styles.demoBadge}><Text style={styles.demoText}>Demo</Text></View>}
          </View>
          <Text style={[styles.detailRole, { color: palette.textMuted }]}>{selected.puesto}</Text>
        </View>
        <TouchableOpacity onPress={() => setSelectedId(undefined)} accessibilityLabel="Cerrar detalle" hitSlop={10}>
          <Ionicons name="close" size={20} color={palette.textMuted} />
        </TouchableOpacity>
      </View>
      <View style={styles.tagRow}>
        <Tag text={selected.tipo} color={typeColor(selected.tipo)} />
        <Tag text={selected.modalidad} color={palette.primary} />
        <Tag text={selected.carrera} color={UniLifeTheme.brand.blue} />
        <Tag text={selected.giro} color={UniLifeTheme.brand.pink} />
      </View>
      <View style={styles.addressRow}>
        <Ionicons name="location-outline" size={16} color={palette.textMuted} />
        <Text style={[styles.addressText, { color: palette.textMuted }]}>
          {selected.direccion}, {selected.colonia}, {selected.ciudad}
          {distanceTo(selected) != null ? ` · a ${formatDistance(distanceTo(selected) ?? 0)} de ti` : ""}
        </Text>
      </View>
      <View style={styles.actionsRow}>
        <ActionButton icon="navigate" label="Cómo llegar" primary palette={palette} onPress={() => openDirections(selected)} />
        <ActionButton icon={favorites.has(selected.id) ? "bookmark" : "bookmark-outline"} label={favorites.has(selected.id) ? "Guardada" : "Guardar"} palette={palette} onPress={() => void toggleFavorite(selected)} />
        <ActionButton icon="mic-outline" label="Practicar entrevista" palette={palette} onPress={() => router.push({ pathname: "/empleo-entrevista", params: { empresa: selected.empresa, puesto: selected.puesto } })} />
        <ActionButton icon="share-social-outline" label="Compartir" palette={palette} onPress={() => void shareCompany(selected)} />
      </View>
    </View>
  ) : (
    <View style={[styles.hintCard, { backgroundColor: palette.surfaceMuted }]}>
      <Ionicons name="hand-left-outline" size={18} color={palette.primary} />
      <Text style={[styles.hintText, { color: palette.textMuted }]}>
        Toca una empresa o a un amigo en el mapa para volar hasta ahí. Usa <Text style={{ fontWeight: "800", color: palette.text }}>3D</Text>, el giro 360° o el recorrido automático para explorar.
      </Text>
    </View>
  ));

  const list = (
    <View>
      <View style={styles.listHeader}>
        <Text style={[styles.listTitle, { color: palette.text }]}>Empresas <Text style={{ color: palette.textMuted }}>({filtered.length})</Text></Text>
        <View style={[styles.segment, { backgroundColor: palette.surfaceMuted }]}>
          {(["az", "cerca"] as SortKey[]).map((key) => {
            const on = sortBy === key;
            return (
              <TouchableOpacity
                key={key}
                onPress={() => { if (key === "cerca" && !userLocation) void locateMe(); else setSortBy(key); }}
                style={[styles.segmentItem, on && { backgroundColor: palette.surface }]}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.segmentText, { color: on ? palette.text : palette.textMuted }]}>{key === "az" ? "A–Z" : "Cercanía"}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
      {!loading && filtered.length === 0 && (
        <View style={[styles.empty, { backgroundColor: palette.surfaceMuted }]}>
          <Ionicons name="map-outline" size={26} color={palette.textMuted} />
          <Text style={[styles.emptyTitle, { color: palette.text }]}>No hay empresas con esos filtros</Text>
          <TouchableOpacity onPress={clearFilters}><Text style={[styles.link, { color: palette.primary }]}>Limpiar filtros</Text></TouchableOpacity>
        </View>
      )}
      {filtered.map((company) => {
        const isSelected = company.id === selectedId;
        const distance = distanceTo(company);
        return (
          <TouchableOpacity
            key={company.id}
            onPress={() => selectCompany(company.id, true)}
            style={[styles.row, { backgroundColor: palette.surface, borderColor: isSelected ? typeColor(company.tipo) : palette.border }, isSelected && styles.rowSelected]}
          >
            <View style={[styles.rowIcon, { backgroundColor: typeColor(company.tipo) }]}>
              <Ionicons name={TYPE_ICONS[company.tipo] ?? "business"} size={15} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: palette.text }]} numberOfLines={1}>{company.empresa}{company.es_demo ? " · Demo" : ""}</Text>
              <Text style={[styles.rowSubtitle, { color: palette.textMuted }]} numberOfLines={1}>{company.puesto} · {company.colonia}</Text>
            </View>
            {favorites.has(company.id) && <Ionicons name="bookmark" size={14} color={palette.primary} />}
            {distance != null && <Text style={[styles.rowDistance, { color: palette.textMuted }]}>{formatDistance(distance)}</Text>}
            <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const filterModal = (
    <Modal visible={!!dialog} transparent animationType="fade" onRequestClose={() => setDialog(null)}>
      <Pressable onPress={() => setDialog(null)} style={styles.modalBackdrop}>
        <Pressable onPress={() => undefined} style={[styles.modalCard, { backgroundColor: palette.surface }]}>
          <Text style={[styles.modalTitle, { color: palette.text }]}>Filtrar por {dialog?.title.toLowerCase()}</Text>
          <ScrollView style={{ flexGrow: 0, maxHeight: 360 }}>
            {dialog?.options.map((option) => {
              const on = filters[dialog.key] === option;
              return (
                <TouchableOpacity key={option} style={[styles.option, { borderBottomColor: palette.border }]} onPress={() => { stopAutoplay(); setFilters((current) => ({ ...current, [dialog.key]: option })); setDialog(null); }}>
                  <Text style={[styles.optionText, { color: on ? palette.primary : palette.text, fontWeight: on ? "800" : "500" }]}>{option}</Text>
                  {on && <Ionicons name="checkmark-circle" size={19} color={palette.primary} />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );

  const radiusModal = (
    <Modal visible={radiusOpen} transparent animationType="fade" onRequestClose={() => setRadiusOpen(false)}>
      <Pressable onPress={() => setRadiusOpen(false)} style={styles.modalBackdrop}>
        <Pressable onPress={() => undefined} style={[styles.modalCard, { backgroundColor: palette.surface }]}>
          <Text style={[styles.modalTitle, { color: palette.text }]}>Mostrar a qué distancia</Text>
          {!userLocation && <Text style={[styles.hintText, { color: palette.textMuted, marginBottom: 8 }]}>Usaremos tu ubicación para calcular la distancia.</Text>}
          {RADIOS.map((value) => {
            const on = radiusKm === value;
            return (
              <TouchableOpacity key={String(value)} style={[styles.option, { borderBottomColor: palette.border }]} onPress={() => chooseRadius(value)}>
                <Text style={[styles.optionText, { color: on ? palette.primary : palette.text, fontWeight: on ? "800" : "500" }]}>{value ? `A menos de ${value} km` : "Sin límite"}</Text>
                {on && <Ionicons name="checkmark-circle" size={19} color={palette.primary} />}
              </TouchableOpacity>
            );
          })}
        </Pressable>
      </Pressable>
    </Modal>
  );

  if (wide) {
    return (
      <View style={[styles.screenWide, { backgroundColor: palette.background }]}>
        {mapSection}
        <ScrollView style={styles.sidePanel} contentContainerStyle={styles.sideContent}>
          <Text style={[styles.heading, { color: palette.text }]}>Mapa de UniLife</Text>
          <Text style={[styles.subheading, { color: palette.textMuted }]}>Empresas, tus amigos cercanos y tú, en 3D.</Text>
          {stats}
          {detail}
          {friendsStrip}
          {list}
        </ScrollView>
        {filterModal}
        {radiusModal}
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.background }]}>
      <ScrollView ref={pageRef} contentContainerStyle={{ paddingBottom: 34 }} keyboardShouldPersistTaps="handled">
        {mapSection}
        <View style={styles.content}>
          <Text style={[styles.heading, { color: palette.text }]}>Mapa de UniLife</Text>
          <Text style={[styles.subheading, { color: palette.textMuted }]}>Empresas, tus amigos cercanos y tú, en 3D.</Text>
          {stats}
          {detail}
          {friendsStrip}
          {list}
        </View>
      </ScrollView>
      {filterModal}
      {radiusModal}
    </View>
  );
}

type Palette = typeof UniLifeTheme.light | typeof UniLifeTheme.dark;

function StatTile({ icon, value, label, palette, onPress }: { icon: keyof typeof Ionicons.glyphMap; value: string; label: string; palette: Palette; onPress?: () => void }) {
  return (
    <TouchableOpacity disabled={!onPress} onPress={onPress} style={[styles.stat, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <Ionicons name={icon} size={16} color={palette.primary} />
      <Text style={[styles.statValue, { color: palette.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: palette.textMuted }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

function Tag({ text, color }: { text: string; color: string }) {
  return (
    <View style={[styles.tag, { borderColor: color, backgroundColor: `${color}1F` }]}>
      <Text style={[styles.tagText, { color }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

function ActionButton({ icon, label, palette, onPress, primary }: { icon: keyof typeof Ionicons.glyphMap; label: string; palette: Palette; onPress: () => void; primary?: boolean }) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.actionButton, primary ? { backgroundColor: palette.primary, borderColor: palette.primary } : { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
      accessibilityRole="button"
    >
      <Ionicons name={icon} size={16} color={primary ? palette.onPrimary : palette.text} />
      <Text style={[styles.actionText, { color: primary ? palette.onPrimary : palette.text }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  screenWide: { flex: 1, flexDirection: "row", padding: 16, gap: 16 },
  mapSection: { width: "100%", overflow: "hidden", position: "relative" },
  mapSectionWide: { flex: 1, width: "auto", minHeight: 560, borderRadius: 24 },
  sidePanel: { width: 420, flexGrow: 0 },
  sideContent: { paddingBottom: 30, paddingRight: 4 },
  content: { width: "100%", maxWidth: 760, alignSelf: "center", paddingHorizontal: 16, paddingTop: 18 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  muted: { fontSize: 12 },

  topOverlay: { position: "absolute", top: 12, left: 12, right: 12 },
  searchBar: { minHeight: 48, borderRadius: 16, borderWidth: 1, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", gap: 8, ...UniLifeTheme.shadow.card },
  searchInput: { flex: 1, fontSize: 14, paddingVertical: 10, outlineStyle: "none" as any },
  countPill: { minWidth: 30, height: 26, borderRadius: 13, paddingHorizontal: 8, alignItems: "center", justifyContent: "center" },
  countPillText: { fontSize: 12, fontWeight: "800" },
  chipRow: { gap: 8, paddingVertical: 10, paddingRight: 60 },
  chip: { minHeight: 34, borderRadius: 17, borderWidth: 1, paddingHorizontal: 11, flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 220 },
  chipOff: { opacity: 0.45 },
  chipText: { fontSize: 12, fontWeight: "700" },
  chipCount: { fontSize: 11, fontWeight: "700" },
  legendDot: { width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tourBadge: { alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 7 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  tourText: { fontSize: 12, fontWeight: "800" },
  tourHint: { fontSize: 11 },

  controls: { position: "absolute", right: 12, gap: 8 },
  controlButton: { width: 44, height: 44, borderRadius: 14, borderWidth: 1, alignItems: "center", justifyContent: "center", ...UniLifeTheme.shadow.card },
  controlText: { fontSize: 13, fontWeight: "900", letterSpacing: 0.5 },

  carousel: { position: "absolute", left: 0, right: 0, bottom: 16, flexGrow: 0 },
  carouselCard: { flexDirection: "row", alignItems: "center", gap: 11, borderRadius: 18, borderWidth: 1, padding: 12, ...UniLifeTheme.shadow.card },
  avatar: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#fff", fontWeight: "900", fontSize: 14 },
  cardTitle: { fontSize: 14, fontWeight: "800" },
  cardSubtitle: { fontSize: 12, marginTop: 2 },
  cardMeta: { fontSize: 11, marginTop: 3 },
  roundAction: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },

  toast: { position: "absolute", left: 16, right: 16, alignSelf: "center", maxWidth: 460, flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, borderWidth: 1, paddingHorizontal: 13, paddingVertical: 10 },
  toastText: { flex: 1, fontSize: 12, fontWeight: "600" },

  heading: { fontSize: 24, fontWeight: "900", letterSpacing: -0.4 },
  subheading: { fontSize: 13, marginTop: 4, marginBottom: 14 },
  statsRow: { flexDirection: "row", gap: 10, marginBottom: 14 },
  stat: { flex: 1, borderRadius: 16, borderWidth: 1, padding: 12, gap: 4 },
  statValue: { fontSize: 20, fontWeight: "900" },
  statLabel: { fontSize: 11 },

  detailCard: { borderRadius: 20, borderWidth: 1, padding: 16, paddingTop: 20, marginBottom: 16, overflow: "hidden", ...UniLifeTheme.shadow.card },
  detailAccent: { position: "absolute", top: 0, left: 0, right: 0, height: 5 },
  detailHeader: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  avatarLarge: { width: 54, height: 54, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  avatarLargeText: { color: "#fff", fontWeight: "900", fontSize: 18 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  detailTitle: { fontSize: 18, fontWeight: "900", flexShrink: 1 },
  detailRole: { fontSize: 13, marginTop: 3 },
  demoBadge: { backgroundColor: "#FFF1D6", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  demoText: { color: "#805D20", fontSize: 10, fontWeight: "800" },
  tagRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  tag: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 9, paddingVertical: 4, maxWidth: 220 },
  tagText: { fontSize: 11, fontWeight: "800" },
  addressRow: { flexDirection: "row", gap: 6, marginTop: 12, alignItems: "flex-start" },
  addressText: { flex: 1, fontSize: 12, lineHeight: 18 },
  actionsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  actionButton: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 12, borderWidth: 1, paddingHorizontal: 12, minHeight: 40 },
  actionText: { fontSize: 12, fontWeight: "800" },

  statusRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4 },
  statusDot: { width: 9, height: 9, borderRadius: 5 },
  friend: { width: 92, alignItems: "center", borderRadius: 16, borderWidth: 1.5, paddingVertical: 12, paddingHorizontal: 8 },
  friendAvatar: { width: 46, height: 46, borderRadius: 23, borderWidth: 2.5, borderColor: PERSON_COLOR },
  friendOnline: { position: "absolute", right: 0, bottom: 0, width: 12, height: 12, borderRadius: 6, backgroundColor: "#17B97F", borderWidth: 2, borderColor: "#fff" },
  friendName: { fontSize: 12, fontWeight: "800", marginTop: 7 },
  friendMeta: { fontSize: 10, marginTop: 2 },
  hintCard: { flexDirection: "row", gap: 10, borderRadius: 16, padding: 14, marginBottom: 16, alignItems: "flex-start" },
  hintText: { flex: 1, fontSize: 12, lineHeight: 18 },

  listHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  listTitle: { fontSize: 16, fontWeight: "900" },
  segment: { flexDirection: "row", borderRadius: 12, padding: 3 },
  segmentItem: { borderRadius: 9, paddingHorizontal: 11, paddingVertical: 6 },
  segmentText: { fontSize: 12, fontWeight: "800" },
  row: { flexDirection: "row", alignItems: "center", gap: 10, borderRadius: 14, borderWidth: 1, paddingHorizontal: 12, minHeight: 58, marginBottom: 8 },
  rowSelected: { borderWidth: 2 },
  rowIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 13, fontWeight: "800" },
  rowSubtitle: { fontSize: 11, marginTop: 3 },
  rowDistance: { fontSize: 11, fontWeight: "700" },
  empty: { borderRadius: 16, padding: 24, alignItems: "center", gap: 8 },
  emptyTitle: { fontWeight: "800" },
  link: { fontWeight: "800", fontSize: 13 },

  modalBackdrop: { flex: 1, backgroundColor: "rgba(8,20,14,0.45)", justifyContent: "center", padding: 22 },
  modalCard: { borderRadius: 20, padding: 18, maxHeight: "75%", width: "100%", maxWidth: 440, alignSelf: "center" },
  modalTitle: { fontSize: 18, fontWeight: "900", marginBottom: 10 },
  option: { minHeight: 46, borderBottomWidth: StyleSheet.hairlineWidth, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  optionText: { fontSize: 14 },
});
