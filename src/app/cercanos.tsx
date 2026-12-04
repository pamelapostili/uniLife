import { useColorScheme } from "@/hooks/use-color-scheme";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions} from "react-native";
import { UniLifeTheme } from "../constants/theme";
import PageFooter from "../components/PageFooter";
import { pageCardStyle } from "../components/pageCard";
import { distanceKm, formatDistance } from "../lib/geo";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type NearbyUser = {
  id: string;
  name: string;
  avatarUrl: string;
  coordinate: { latitude: number; longitude: number };
  online: boolean;
};

function avatarFor(name: string | null | undefined, url: string | null | undefined, seed: string) {
  return url || `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent(name ?? seed)}`;
}

function isRecentlyActive(updatedAt: string | null | undefined) {
  if (!updatedAt) return false;
  return Date.now() - new Date(updatedAt).getTime() < 3 * 60 * 1000;
}

export default function CercanosScreen() {
  const { user, profile, loading: authLoading } = useUser();
  const dark = useColorScheme() === "dark";
  const palette = dark ? UniLifeTheme.dark : UniLifeTheme.light;
  const desktop = useWindowDimensions().width >= 1100;
  const router = useRouter();
  const [location, setLocation] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [users, setUsers] = useState<NearbyUser[]>([]);
  const [region, setRegion] = useState({
    latitude: 19.0414,
    longitude: -98.2063,
    latitudeDelta: 0.05,
    longitudeDelta: 0.05,
  });
  const [loading, setLoading] = useState(true);
  const [MapView, setMapView] = useState<any>(null);
  const [Marker, setMarker] = useState<any>(null);
  const [fetchingUsers, setFetchingUsers] = useState(true);
  const mapRef = useRef<any>(null);
  const pulseAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (Platform.OS !== "web") {
      const maps = require("react-native-maps");
      setMapView(() => maps.default);
      setMarker(() => maps.Marker);
    }
  }, []);

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(pulseAnim, {
        toValue: 1,
        duration: 1500,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      })
    );
    anim.start();
    return () => anim.stop();
  }, [pulseAnim]);

  async function loadNearby() {
    if (!user) return;

    // Solo se muestran usuarios con los que ya hay una solicitud de mensaje aceptada ("amigos").
    const { data: accepted, error: acceptedError } = await supabase
      .from("message_requests")
      .select("sender_id, receiver_id")
      .eq("status", "accepted")
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);

    if (acceptedError) {
      console.warn("[message_requests.select amigos] ", acceptedError.message);
      setFetchingUsers(false);
      return;
    }

    const friendIds = (accepted ?? []).map((r: any) => (r.sender_id === user.id ? r.receiver_id : r.sender_id));

    if (friendIds.length === 0) {
      setUsers([]);
      setFetchingUsers(false);
      return;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("id, full_name, latitude, longitude, avatar_url, updated_at")
      .in("id", friendIds)
      .not("latitude", "is", null)
      .not("longitude", "is", null)
      .limit(30);

    if (!error && data) {
      setUsers(
        data.map((item: any) => ({
          id: item.id,
          name: item.full_name ?? "Usuario",
          avatarUrl: avatarFor(item.full_name, item.avatar_url, item.id),
          coordinate: { latitude: item.latitude, longitude: item.longitude },
          online: isRecentlyActive(item.updated_at),
        }))
      );
    }
    setFetchingUsers(false);
  }

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace("/login");
      return;
    }

    if (user) {
      loadNearby();
    } else if (!authLoading) {
      setFetchingUsers(false);
    }
  }, [authLoading, user]);

  // Guarda la ubicación del usuario logueado en su fila de "profiles" para que
  // otros usuarios puedan verlo como "cercano" de verdad (antes nunca se sincronizaba).
  async function saveMyLocation(latitude: number, longitude: number) {
    if (!user) return;
    const { error } = await supabase
      .from("profiles")
      .update({ latitude, longitude, updated_at: new Date().toISOString() })
      .eq("id", user.id);

    if (error) {
      console.warn("[profiles.update location] ", error.message);
    }
  }

  useEffect(() => {
    let locationSubscription: any;

    (async () => {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        setErrorMsg("Permiso de ubicación denegado. Activa el GPS para ver el mapa.");
        setLoading(false);
        return;
      }

      const currentLocation = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = currentLocation.coords;

      setLocation(currentLocation.coords);
      setRegion((current) => ({
        ...current,
        latitude,
        longitude,
      }));
      setLoading(false);
      saveMyLocation(latitude, longitude);

      locationSubscription = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          distanceInterval: 10,
          timeInterval: 5000,
        },
        (loc) => {
          setLocation(loc.coords);
          saveMyLocation(loc.coords.latitude, loc.coords.longitude);
        }
      );
    })();

    return () => {
      if (locationSubscription?.remove) {
        locationSubscription.remove();
      }
    };
  }, [user]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (user) loadNearby();
    }, 5000);

    return () => clearInterval(interval);
  }, [user]);

  function goToRegion(latitude: number, longitude: number) {
    const target = { latitude, longitude, latitudeDelta: 0.01, longitudeDelta: 0.01 };
    setRegion(target);
    mapRef.current?.animateToRegion?.(target, 600);
  }

  function centerOnMe() {
    if (!location) return;
    goToRegion(location.latitude, location.longitude);
  }

  const nearbySorted = [...users]
    .map((u) => ({
      ...u,
      distanceKm: location ? distanceKm(location, u.coordinate) : null,
    }))
    .sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));

  const myAvatarUrl = avatarFor(profile?.full_name, profile?.avatar_url, user?.id ?? "yo");

  const pulseScale = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 2] });
  const pulseOpacity = pulseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] });

  return (
    <View style={[styles.container, pageCardStyle(palette)]}>
      <View style={styles.topBar}>
        <View style={styles.headingCopy}><Text style={[styles.title, { color: palette.text }]}>Cercanos</Text><Text style={[styles.subtitle, { color: palette.textMuted }]}>Tu círculo de confianza en el campus</Text></View>
        <TouchableOpacity style={styles.button} onPress={centerOnMe} accessibilityRole="button" accessibilityLabel="Centrar mapa en mi ubicación">
          <Ionicons name="locate" size={16} color={UniLifeTheme.swatches.hex_fff} />
          <Text style={styles.buttonText}>Mi ubicación</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.mapAndPeople, desktop && styles.mapAndPeopleWide]}>
      {loading || fetchingUsers ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={UniLifeTheme.brand.primary} />
          <Text style={styles.loadingText}>Cargando ubicación...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : Platform.OS === "web" ? (
        <View style={[styles.webMapContainer, desktop && styles.webMapContainerDesktop]}>
          <Text style={[styles.webMapInfo, { color: palette.textMuted }]}>
            Mapa web de personas con una conexión aceptada. Selecciona una tarjeta para centrar el mapa.
          </Text>
          <iframe
            title="Mapa de usuarios cercanos"
            style={styles.webMap}
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${region.longitude - 0.03}%2C${region.latitude - 0.02}%2C${region.longitude + 0.03}%2C${region.latitude + 0.02}&layer=mapnik&marker=${region.latitude}%2C${region.longitude}`}
          />
        </View>
      ) : MapView && Marker ? (
        <MapView ref={mapRef} style={styles.map} provider={MapView.PROVIDER_GOOGLE} initialRegion={region}>
          {location && (
            <Marker coordinate={location} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges>
              <View style={styles.myMarkerWrap}>
                <Animated.View
                  style={[
                    styles.pulse,
                    { transform: [{ scale: pulseScale }], opacity: pulseOpacity },
                  ]}
                />
                <View style={styles.myMarkerRing}>
                  <Image source={{ uri: myAvatarUrl }} style={styles.myMarkerAvatar} />
                </View>
              </View>
            </Marker>
          )}

          {nearbySorted.map((u) => (
            <Marker
              key={u.id}
              coordinate={u.coordinate}
              anchor={{ x: 0.5, y: 0.5 }}
              tracksViewChanges={false}
              onPress={() => router.push(`/usuario/${u.id}`)}
            >
              <View style={styles.markerRing}>
                <Image source={{ uri: u.avatarUrl }} style={styles.markerAvatar} />
                {u.online && <View style={styles.onlineDot} />}
              </View>
            </Marker>
          ))}
        </MapView>
      ) : (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={UniLifeTheme.brand.primary} />
          <Text style={styles.loadingText}>Preparando el mapa...</Text>
        </View>
      )}

      <View style={[styles.carousel, desktop && styles.carouselWide, { backgroundColor: palette.surface, borderTopColor: palette.border, borderLeftColor: palette.border }]}>
        {nearbySorted.length === 0 ? (
          <Text style={[styles.carouselEmpty, { color: palette.textMuted }]}>
            Solo ves en el mapa a las personas con las que ya tienes un chat aceptado. Busca gente en &quot;Nuevo chat&quot; y
            envía una solicitud para empezar.
          </Text>
        ) : (
          <ScrollView horizontal={!desktop} showsHorizontalScrollIndicator={false} contentContainerStyle={desktop ? styles.carouselStack : styles.carouselContent}>
            {nearbySorted.map((u) => (
              <TouchableOpacity
                key={u.id}
                style={[styles.card, desktop && styles.cardWide, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}
                activeOpacity={0.85}
                onPress={() => goToRegion(u.coordinate.latitude, u.coordinate.longitude)}
              >
                <View style={styles.cardAvatarWrap}>
                  <Image source={{ uri: u.avatarUrl }} style={styles.cardAvatar} />
                  {u.online && <View style={styles.cardOnlineDot} />}
                </View>
                <Text style={[styles.cardName, { color: palette.text }]} numberOfLines={1}>
                  {u.name}
                </Text>
                <Text style={[styles.cardDistance, { color: palette.textMuted }]}>
                  {u.distanceKm != null ? formatDistance(u.distanceKm) : "—"}
                </Text>
                <TouchableOpacity style={styles.cardButton} onPress={() => router.push(`/usuario/${u.id}`)}>
                  <Text style={styles.cardButtonText}>Ver perfil</Text>
                </TouchableOpacity>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
      </View>
      </View>
      <PageFooter compact />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: UniLifeTheme.light.background,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: UniLifeTheme.space.x4,
    paddingTop: 12,
    paddingBottom: 10,
    gap: UniLifeTheme.space.x3,
  },
  headingCopy: { flex: 1, minWidth: 0 },
  title: {
    fontSize: 23,
    fontWeight: "800",
    color: UniLifeTheme.light.text,
    flex: 1,
  },
  subtitle: { fontSize: 12, marginTop: 3 },
  button: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: UniLifeTheme.brand.primary,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: UniLifeTheme.radius.pill,
  },
  buttonText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontWeight: "600",
    marginLeft: 6,
  },
  map: {
    flex: 1,
  },
  mapAndPeople: { flex: 1, minHeight: 0 },
  mapAndPeopleWide: { flexDirection: "row", minHeight: 440 },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
    color: UniLifeTheme.light.textMuted,
  },
  errorContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 30,
  },
  errorText: {
    color: UniLifeTheme.swatches.hex_ef3340,
    textAlign: "center",
  },
  webMapContainer: {
    flex: 1,
    paddingHorizontal: 16,
    minHeight: 220,
  },
  webMapContainerDesktop: { minHeight: 300 },
  webMapInfo: {
    marginBottom: 10,
    color: UniLifeTheme.light.textMuted,
  },
  webMap: {
    width: "100%",
    height: "100%",
    borderWidth: 0,
    borderRadius: UniLifeTheme.radius.large,
    overflow: "hidden",
  },
  myMarkerWrap: {
    width: 60,
    height: 60,
    justifyContent: "center",
    alignItems: "center",
  },
  pulse: {
    position: "absolute",
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: UniLifeTheme.swatches.hex_3b82f6,
  },
  myMarkerRing: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderWidth: 3,
    borderColor: UniLifeTheme.swatches.hex_3b82f6,
    justifyContent: "center",
    alignItems: "center",
  },
  myMarkerAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
  },
  markerRing: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: UniLifeTheme.swatches.hex_fff,
    borderWidth: 2,
    borderColor: UniLifeTheme.brand.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  markerAvatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
  },
  onlineDot: {
    position: "absolute",
    bottom: -2,
    right: -2,
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: UniLifeTheme.swatches.hex_22c55e,
    borderWidth: 2,
    borderColor: UniLifeTheme.swatches.hex_fff,
  },
  carousel: {
    backgroundColor: UniLifeTheme.light.surface,
    borderTopWidth: 1,
    borderTopColor: UniLifeTheme.light.border,
    paddingVertical: UniLifeTheme.space.x3,
  },
  carouselWide: { width: 205, borderTopWidth: 0, borderLeftWidth: 1, paddingVertical: 10 },
  carouselEmpty: {
    textAlign: "center",
    color: UniLifeTheme.light.textMuted,
    paddingHorizontal: 16,
  },
  carouselContent: {
    paddingHorizontal: 12,
  },
  carouselStack: { paddingHorizontal: 10, paddingVertical: 2 },
  card: {
    width: 140,
    backgroundColor: UniLifeTheme.light.surfaceMuted,
    borderRadius: UniLifeTheme.radius.medium,
    padding: 13,
    marginHorizontal: 6,
    alignItems: "center",
    borderWidth: 1,
    borderColor: UniLifeTheme.light.border,
  },
  cardWide: { width: 175, marginHorizontal: 0, marginBottom: 9 },
  cardAvatarWrap: {
    position: "relative",
    marginBottom: 8,
  },
  cardAvatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  cardOnlineDot: {
    position: "absolute",
    bottom: 0,
    right: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: UniLifeTheme.swatches.hex_22c55e,
    borderWidth: 2,
    borderColor: UniLifeTheme.light.surfaceMuted,
  },
  cardName: {
    fontSize: 13,
    fontWeight: "700",
    color: UniLifeTheme.light.text,
  },
  cardDistance: {
    fontSize: 12,
    color: UniLifeTheme.light.textMuted,
    marginTop: 2,
    marginBottom: 8,
  },
  cardButton: {
    backgroundColor: UniLifeTheme.brand.primary,
    borderRadius: UniLifeTheme.radius.pill,
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  cardButtonText: {
    color: UniLifeTheme.swatches.hex_fff,
    fontSize: 11,
    fontWeight: "700",
  },
});
