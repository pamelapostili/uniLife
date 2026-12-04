import { Ionicons } from "@expo/vector-icons";
import { useEffect, useImperativeHandle, useRef } from "react";
import { Image, Platform, StyleSheet, Text, View } from "react-native";
import MapView, { Marker, PROVIDER_DEFAULT } from "react-native-maps";
import { DEFAULT_CENTER, initials, PERSON_COLOR, TYPE_ICONS, typeColor, type CompanyMapProps, type MapCompany } from "./types";

const PITCH_3D = 60;
const HEADING_3D = -20;

// Estilo oscuro para Google Maps (Android). En iOS se usa userInterfaceStyle.
const DARK_STYLE = [
  { elementType: "geometry", stylers: [{ color: "#16241c" }] },
  { elementType: "labels.text.fill", stylers: [{ color: "#a9b8ae" }] },
  { elementType: "labels.text.stroke", stylers: [{ color: "#0f1a14" }] },
  { featureType: "road", elementType: "geometry", stylers: [{ color: "#243529" }] },
  { featureType: "road.highway", elementType: "geometry", stylers: [{ color: "#34493c" }] },
  { featureType: "water", elementType: "geometry", stylers: [{ color: "#0b1d2a" }] },
  { featureType: "poi", elementType: "geometry", stylers: [{ color: "#1b2b22" }] },
  { featureType: "poi.park", elementType: "geometry", stylers: [{ color: "#1d3326" }] },
];

function regionFor(companies: MapCompany[]) {
  return companies.map((company) => ({ latitude: company.lat, longitude: company.lng }));
}

function CompanyPin({ company, selected }: { company: MapCompany; selected: boolean }) {
  const color = typeColor(company.tipo);
  if (!selected) {
    return (
      <View style={[styles.dot, { backgroundColor: color }]}>
        <Ionicons name={TYPE_ICONS[company.tipo] ?? "business"} size={11} color="#fff" />
      </View>
    );
  }
  return (
    <View style={styles.pinWrap}>
      <View style={[styles.pin, { backgroundColor: color }]}>
        <Text style={styles.pinText}>{initials(company.empresa)}</Text>
      </View>
      <View style={[styles.pinTip, { borderTopColor: color }]} />
    </View>
  );
}

export default function CompanyMap({
  companies, selectedId, onSelect, people = [], selectedPersonId, onSelectPerson,
  mode3D, orbiting, onUserGesture, dark, userLocation, reduceMotion, style, ref,
}: CompanyMapProps) {
  const mapRef = useRef<MapView | null>(null);
  const readyRef = useRef(false);
  const introDoneRef = useRef(false);
  const duration = (ms: number) => (reduceMotion ? 1 : ms);

  function fitAll() {
    const points = [...regionFor(companies), ...people.map((p) => ({ latitude: p.lat, longitude: p.lng }))];
    if (!points.length) return;
    mapRef.current?.fitToCoordinates(points, {
      edgePadding: { top: 140, bottom: 90, left: 50, right: 70 },
      animated: !reduceMotion,
    });
    if (mode3D) {
      setTimeout(() => mapRef.current?.animateCamera({ pitch: 45, heading: HEADING_3D }, { duration: duration(900) }), reduceMotion ? 0 : 700);
    }
  }

  useImperativeHandle(ref, () => ({
    fitAll,
    flyToUser: (location) => {
      mapRef.current?.animateCamera(
        { center: location, zoom: 14, pitch: mode3D ? PITCH_3D : 0, altitude: 2500 },
        { duration: duration(1500) },
      );
    },
  }));

  // Entrada: ver todas las empresas en cuanto haya datos.
  useEffect(() => {
    if (readyRef.current && !introDoneRef.current && companies.length) {
      introDoneRef.current = true;
      fitAll();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies]);

  // Vuelo hacia la empresa seleccionada.
  useEffect(() => {
    const company = companies.find((item) => item.id === selectedId);
    if (!company) return;
    void (async () => {
      const camera = await mapRef.current?.getCamera();
      const heading = mode3D ? ((camera?.heading ?? 0) + 35) % 360 : 0;
      mapRef.current?.animateCamera(
        { center: { latitude: company.lat, longitude: company.lng }, zoom: 17, altitude: 700, pitch: mode3D ? PITCH_3D + 5 : 0, heading },
        { duration: duration(1600) },
      );
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Vuelo hacia el amigo seleccionado.
  useEffect(() => {
    const person = people.find((item) => item.id === selectedPersonId);
    if (!person) return;
    mapRef.current?.animateCamera(
      { center: { latitude: person.lat, longitude: person.lng }, zoom: 16.5, altitude: 900, pitch: mode3D ? PITCH_3D : 0 },
      { duration: duration(1500) },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPersonId]);

  // Cambio 2D ↔ 3D.
  const firstMode = useRef(mode3D);
  useEffect(() => {
    if (firstMode.current === mode3D) return;
    firstMode.current = mode3D;
    mapRef.current?.animateCamera(
      { pitch: mode3D ? PITCH_3D : 0, heading: mode3D ? HEADING_3D : 0 },
      { duration: duration(1100) },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode3D]);

  // Giro 360°.
  useEffect(() => {
    if (!orbiting) return;
    let heading = 0;
    let cancelled = false;
    void mapRef.current?.getCamera().then((camera) => { heading = camera.heading ?? 0; });
    const timer = setInterval(() => {
      if (cancelled) return;
      heading = (heading + 2) % 360;
      mapRef.current?.animateCamera({ heading }, { duration: 240 });
    }, 220);
    return () => { cancelled = true; clearInterval(timer); };
  }, [orbiting]);

  const first = companies[0];
  return (
    <View style={[{ overflow: "hidden" }, style]}>
      <MapView
        ref={mapRef}
        provider={PROVIDER_DEFAULT}
        style={StyleSheet.absoluteFill}
        initialCamera={{
          center: first ? { latitude: first.lat, longitude: first.lng } : DEFAULT_CENTER,
          zoom: 11,
          altitude: 18000,
          pitch: 0,
          heading: 0,
        }}
        onMapReady={() => {
          readyRef.current = true;
          if (!introDoneRef.current && companies.length) {
            introDoneRef.current = true;
            fitAll();
          }
        }}
        onPanDrag={() => onUserGesture?.()}
        showsBuildings
        pitchEnabled
        rotateEnabled
        showsCompass
        showsUserLocation={!!userLocation}
        showsMyLocationButton={false}
        userInterfaceStyle={dark ? "dark" : "light"}
        customMapStyle={dark ? DARK_STYLE : []}
        toolbarEnabled={false}
      >
        {companies.map((company) => {
          const selected = company.id === selectedId;
          return (
            <Marker
              key={`${company.id}-${selected ? "on" : "off"}`}
              coordinate={{ latitude: company.lat, longitude: company.lng }}
              onPress={() => onSelect(company.id)}
              anchor={selected ? { x: 0.5, y: 1 } : { x: 0.5, y: 0.5 }}
              zIndex={selected ? 10 : 1}
              tracksViewChanges={Platform.OS === "android"}
              accessibilityLabel={`${company.empresa}, ${company.puesto}`}
            >
              <CompanyPin company={company} selected={selected} />
            </Marker>
          );
        })}
        {people.map((person) => {
          const selected = person.id === selectedPersonId;
          return (
            <Marker
              key={`p-${person.id}-${selected ? "on" : "off"}`}
              coordinate={{ latitude: person.lat, longitude: person.lng }}
              onPress={() => onSelectPerson?.(person.id)}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={selected ? 12 : 5}
              tracksViewChanges={Platform.OS === "android"}
              accessibilityLabel={`${person.name}${person.online ? ", en línea" : ""}`}
            >
              <View style={[styles.person, selected && styles.personSelected]}>
                <Image source={{ uri: person.avatarUrl }} style={styles.personImage} />
                {person.online && <View style={styles.onlineDot} />}
              </View>
            </Marker>
          );
        })}
      </MapView>
    </View>
  );
}

const styles = StyleSheet.create({
  dot: {
    width: 24, height: 24, borderRadius: 12, borderWidth: 2.5, borderColor: "#fff",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#08140E", shadowOpacity: 0.3, shadowRadius: 4, shadowOffset: { width: 0, height: 2 }, elevation: 4,
  },
  pinWrap: { alignItems: "center" },
  person: {
    width: 40, height: 40, borderRadius: 20, borderWidth: 3, borderColor: PERSON_COLOR, backgroundColor: "#fff",
    shadowColor: "#08140E", shadowOpacity: 0.3, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6,
  },
  personSelected: { transform: [{ scale: 1.25 }] },
  personImage: { width: "100%", height: "100%", borderRadius: 17 },
  onlineDot: { position: "absolute", right: -2, bottom: -2, width: 12, height: 12, borderRadius: 6, backgroundColor: "#17B97F", borderWidth: 2, borderColor: "#fff" },
  pin: {
    width: 46, height: 46, borderRadius: 23, borderWidth: 3, borderColor: "#fff",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#08140E", shadowOpacity: 0.35, shadowRadius: 8, shadowOffset: { width: 0, height: 5 }, elevation: 8,
  },
  pinText: { color: "#fff", fontWeight: "800", fontSize: 15 },
  pinTip: {
    width: 0, height: 0, borderLeftWidth: 8, borderRightWidth: 8, borderTopWidth: 11,
    borderLeftColor: "transparent", borderRightColor: "transparent", marginTop: -2,
  },
});
