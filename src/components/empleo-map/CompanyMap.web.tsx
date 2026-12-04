import maplibregl, { type GeoJSONSource, type LngLatBoundsLike, type Map as MLMap } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useImperativeHandle, useRef } from "react";
import { View } from "react-native";
import { UniLifeTheme } from "@/constants/theme";
import { DEFAULT_CENTER, initials, PERSON_COLOR, TYPE_COLORS, typeColor, type CompanyMapProps, type MapCompany, type MapPerson } from "./types";

// Mapas vectoriales gratuitos y sin clave (OpenFreeMap, datos de OpenStreetMap).
const STYLE_LIGHT = "https://tiles.openfreemap.org/styles/liberty";
const STYLE_DARK = "https://tiles.openfreemap.org/styles/dark";
const PITCH_3D = 60;
const BEARING_3D = -20;
const PILLAR_RADIUS_M = 16;
const PILLAR_HEIGHT = 70;
const PILLAR_HEIGHT_SELECTED = 190;

type PillarState = { heights: Record<string, number> };

function typeColorExpression(): any {
  const pairs = Object.entries(TYPE_COLORS).flat();
  return ["match", ["get", "tipo"], ...pairs, UniLifeTheme.brand.pink];
}

function pointsCollection(companies: MapCompany[]) {
  return {
    type: "FeatureCollection" as const,
    features: companies.map((company) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [company.lng, company.lat] },
      properties: { id: company.id, empresa: company.empresa, puesto: company.puesto, tipo: company.tipo },
    })),
  };
}

/** Polígono casi circular (columna) alrededor de la empresa, para extruirlo en 3D. */
function pillarRing(lat: number, lng: number) {
  const dLat = PILLAR_RADIUS_M / 111_320;
  const dLng = PILLAR_RADIUS_M / (111_320 * Math.cos((lat * Math.PI) / 180));
  const ring: [number, number][] = [];
  for (let i = 0; i <= 18; i += 1) {
    const angle = (i / 18) * Math.PI * 2;
    ring.push([lng + Math.cos(angle) * dLng, lat + Math.sin(angle) * dLat]);
  }
  return ring;
}

function pillarsCollection(companies: MapCompany[], heights: Record<string, number>, selectedId?: string) {
  return {
    type: "FeatureCollection" as const,
    features: companies.map((company) => ({
      type: "Feature" as const,
      geometry: { type: "Polygon" as const, coordinates: [pillarRing(company.lat, company.lng)] },
      properties: {
        id: company.id,
        color: company.id === selectedId ? UniLifeTheme.brand.pink : typeColor(company.tipo),
        h: heights[company.id] ?? 0,
      },
    })),
  };
}

function boundsOf(companies: { lat: number; lng: number }[]): LngLatBoundsLike | null {
  if (!companies.length) return null;
  let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
  for (const company of companies) {
    minLng = Math.min(minLng, company.lng); maxLng = Math.max(maxLng, company.lng);
    minLat = Math.min(minLat, company.lat); maxLat = Math.max(maxLat, company.lat);
  }
  const pad = 0.004;
  return [[minLng - pad, minLat - pad], [maxLng + pad, maxLat + pad]];
}

const CSS_ID = "unilife-map-css";
function ensureCss() {
  if (typeof document === "undefined" || document.getElementById(CSS_ID)) return;
  const style = document.createElement("style");
  style.id = CSS_ID;
  style.textContent = `
  .ul-pin{position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;animation:ul-drop .55s cubic-bezier(.2,1.4,.4,1)}
  .ul-pin__bubble{width:46px;height:46px;border-radius:50% 50% 50% 6px;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;
    box-shadow:0 10px 24px rgba(8,20,14,.35);border:3px solid #fff}
  .ul-pin__text{transform:rotate(45deg);color:#fff;font:800 15px/1 system-ui,-apple-system,Segoe UI,sans-serif;letter-spacing:.5px}
  .ul-pin__pulse{position:absolute;bottom:-9px;width:22px;height:22px;border-radius:50%;opacity:.55;animation:ul-pulse 1.8s ease-out infinite}
  .ul-me{width:18px;height:18px;border-radius:50%;background:#2F80ED;border:3px solid #fff;box-shadow:0 0 0 0 rgba(47,128,237,.55);animation:ul-me 2s infinite}
  @keyframes ul-drop{0%{transform:translateY(-38px) scale(.6);opacity:0}100%{transform:none;opacity:1}}
  @keyframes ul-pulse{0%{transform:scale(.4);opacity:.7}100%{transform:scale(2.8);opacity:0}}
  @keyframes ul-me{0%{box-shadow:0 0 0 0 rgba(47,128,237,.55)}70%{box-shadow:0 0 0 16px rgba(47,128,237,0)}100%{box-shadow:0 0 0 0 rgba(47,128,237,0)}}
  .ul-popup .maplibregl-popup-content{border-radius:12px;padding:8px 11px;font:600 12px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 8px 22px rgba(8,20,14,.22)}
  .ul-popup--dark .maplibregl-popup-content{background:#1B2B22;color:#F2F5F0}
  .ul-popup--dark .maplibregl-popup-tip{border-top-color:#1B2B22!important;border-bottom-color:#1B2B22!important}
  .ul-person{position:relative;width:40px;height:40px;border-radius:50%;border:3px solid ${PERSON_COLOR};background:#fff;cursor:pointer;box-shadow:0 8px 18px rgba(8,20,14,.3);transition:transform .25s ease}
  .ul-person img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}
  .ul-person--on{transform:scale(1.28);z-index:5}
  .ul-person__dot{position:absolute;right:-2px;bottom:-2px;width:12px;height:12px;border-radius:50%;background:#17B97F;border:2px solid #fff}
  .maplibregl-ctrl-attrib{font-size:10px}
  @media (prefers-reduced-motion: reduce){.ul-pin,.ul-pin__pulse,.ul-me{animation:none}}
  `;
  document.head.appendChild(style);
}

export default function CompanyMap({
  companies, selectedId, onSelect, people = [], selectedPersonId, onSelectPerson,
  mode3D, orbiting, onUserGesture, dark, userLocation, reduceMotion, style, ref,
}: CompanyMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const introDoneRef = useRef(false);
  const pinRef = useRef<maplibregl.Marker | null>(null);
  const meRef = useRef<maplibregl.Marker | null>(null);
  const pillarRef = useRef<PillarState>({ heights: {} });
  const animRef = useRef<number | null>(null);
  const peopleRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const latest = useRef({ companies, selectedId, mode3D, onSelect, onUserGesture, dark, reduceMotion, people, onSelectPerson });
  latest.current = { companies, selectedId, mode3D, onSelect, onUserGesture, dark, reduceMotion, people, onSelectPerson };

  function pushData() {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const { companies: list, selectedId: sel } = latest.current;
    (map.getSource("companies") as GeoJSONSource | undefined)?.setData(pointsCollection(list));
    (map.getSource("pillars") as GeoJSONSource | undefined)?.setData(pillarsCollection(list, pillarRef.current.heights, sel));
  }

  /** Hace crecer (o bajar) las columnas 3D con una animación suave. */
  function animatePillars(show: boolean) {
    const { companies: list, selectedId: sel, reduceMotion: rm } = latest.current;
    const from = { ...pillarRef.current.heights };
    const to: Record<string, number> = {};
    list.forEach((company) => { to[company.id] = show ? (company.id === sel ? PILLAR_HEIGHT_SELECTED : PILLAR_HEIGHT) : 0; });
    if (animRef.current) cancelAnimationFrame(animRef.current);
    const duration = rm ? 0 : 950;
    const start = performance.now();
    const step = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      const ease = 1 - Math.pow(1 - t, 3);
      const heights: Record<string, number> = {};
      list.forEach((company, index) => {
        // Pequeño desfase por empresa: efecto de "ola" al aparecer.
        const delayed = Math.max(0, Math.min(1, ease * 1.25 - (index % 12) * 0.02));
        const a = from[company.id] ?? 0;
        heights[company.id] = a + (to[company.id] - a) * (show ? delayed : ease);
      });
      pillarRef.current.heights = heights;
      pushData();
      if (t < 1) animRef.current = requestAnimationFrame(step);
      else animRef.current = null;
    };
    animRef.current = requestAnimationFrame(step);
  }

  function installLayers(map: MLMap) {
    const isDark = latest.current.dark;
    const layers = map.getStyle().layers ?? [];
    const firstSymbol = layers.find((layer) => layer.type === "symbol")?.id;
    const hasExtrusion = layers.some((layer) => layer.type === "fill-extrusion");

    if (!hasExtrusion && map.getSource("openmaptiles")) {
      map.addLayer({
        id: "ul-buildings-3d", type: "fill-extrusion", source: "openmaptiles", "source-layer": "building", minzoom: 14,
        paint: {
          "fill-extrusion-color": isDark ? "#26382D" : "#E4E1D8",
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 8],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 0.85,
        },
      }, firstSymbol);
    }

    map.addSource("pillars", { type: "geojson", data: pillarsCollection([], {}) });
    map.addLayer({
      id: "ul-pillars", type: "fill-extrusion", source: "pillars",
      paint: {
        "fill-extrusion-color": ["get", "color"],
        "fill-extrusion-height": ["get", "h"],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.88,
      },
    });

    map.addSource("companies", {
      type: "geojson", data: pointsCollection([]), cluster: true, clusterMaxZoom: 13, clusterRadius: 46,
    });
    map.addLayer({
      id: "ul-cluster-halo", type: "circle", source: "companies", filter: ["has", "point_count"],
      paint: {
        "circle-color": UniLifeTheme.brand.accent,
        "circle-opacity": 0.22,
        "circle-radius": ["step", ["get", "point_count"], 30, 8, 38, 20, 46],
      },
    });
    map.addLayer({
      id: "ul-clusters", type: "circle", source: "companies", filter: ["has", "point_count"],
      paint: {
        "circle-color": isDark ? UniLifeTheme.dark.primary : UniLifeTheme.brand.primary,
        "circle-radius": ["step", ["get", "point_count"], 19, 8, 25, 20, 31],
        "circle-stroke-width": 3,
        "circle-stroke-color": "#FFFFFF",
      },
    });
    map.addLayer({
      id: "ul-cluster-count", type: "symbol", source: "companies", filter: ["has", "point_count"],
      layout: { "text-field": ["get", "point_count_abbreviated"], "text-font": ["Noto Sans Bold"], "text-size": 14 },
      paint: { "text-color": isDark ? UniLifeTheme.dark.onPrimary : "#FFFFFF" },
    });
    map.addLayer({
      id: "ul-company-halo", type: "circle", source: "companies", filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": typeColorExpression(),
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 10, 16, 20],
        "circle-opacity": 0.25,
        "circle-blur": 0.5,
      },
    });
    map.addLayer({
      id: "ul-company-dot", type: "circle", source: "companies", filter: ["!", ["has", "point_count"]],
      paint: {
        "circle-color": typeColorExpression(),
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 5.5, 16, 10],
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#FFFFFF",
      },
    });
    map.addLayer({
      id: "ul-company-label", type: "symbol", source: "companies", filter: ["!", ["has", "point_count"]], minzoom: 14.3,
      layout: {
        "text-field": ["get", "empresa"], "text-font": ["Noto Sans Bold"], "text-size": 12,
        "text-offset": [0, 1.5], "text-anchor": "top", "text-max-width": 9,
      },
      paint: {
        "text-color": isDark ? "#F2F5F0" : "#13261C",
        "text-halo-color": isDark ? "#0F1A14" : "#FFFFFF",
        "text-halo-width": 1.6,
      },
    });

    try {
      map.setSky({
        "sky-color": isDark ? "#0B1510" : "#BFE3F5",
        "horizon-color": isDark ? "#1E3227" : "#EAF6EF",
        "fog-color": isDark ? "#0F1A14" : "#F6F5EF",
        "sky-horizon-blend": 0.6,
        "horizon-fog-blend": 0.6,
        "fog-ground-blend": 0.7,
        "atmosphere-blend": 0,
      });
      map.setLight({ anchor: "viewport", color: "#FFFFFF", intensity: isDark ? 0.25 : 0.4, position: [1.4, 210, 35] });
    } catch {
      // El cielo es decorativo: si el navegador no lo soporta, el mapa sigue funcionando.
    }
  }

  // Crear el mapa una sola vez.
  useEffect(() => {
    if (!containerRef.current) return;
    ensureCss();
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: latest.current.dark ? STYLE_DARK : STYLE_LIGHT,
      center: [DEFAULT_CENTER.longitude, DEFAULT_CENTER.latitude],
      zoom: 9.6,
      pitch: 0,
      bearing: 0,
      maxPitch: 78,
      attributionControl: { compact: true },
      cooperativeGestures: false,
    });
    mapRef.current = map;

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: "ul-popup" });

    map.on("style.load", () => {
      installLayers(map);
      readyRef.current = true;
      popup.addClassName(latest.current.dark ? "ul-popup--dark" : "ul-popup--light");
      pushData();
      map.setLayoutProperty("ul-pillars", "visibility", latest.current.mode3D ? "visible" : "none");
      if (latest.current.mode3D) animatePillars(true);
      runIntro();
    });

    map.on("click", "ul-company-dot", (event) => {
      const id = event.features?.[0]?.properties?.id;
      if (id) latest.current.onSelect(String(id));
    });
    map.on("click", "ul-pillars", (event) => {
      const id = event.features?.[0]?.properties?.id;
      if (id) latest.current.onSelect(String(id));
    });
    map.on("click", "ul-clusters", async (event) => {
      const feature = event.features?.[0];
      const source = map.getSource("companies") as GeoJSONSource | undefined;
      if (!feature || !source) return;
      const zoom = await source.getClusterExpansionZoom(feature.properties?.cluster_id);
      map.easeTo({ center: (feature.geometry as any).coordinates, zoom: zoom + 0.4, duration: latest.current.reduceMotion ? 0 : 900 });
    });
    for (const layer of ["ul-company-dot", "ul-clusters", "ul-pillars"]) {
      map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    }
    map.on("mousemove", "ul-company-dot", (event) => {
      const props = event.features?.[0]?.properties;
      if (!props) return;
      popup.setLngLat(event.lngLat).setHTML(`<strong>${escapeHtml(props.empresa)}</strong><br/>${escapeHtml(props.puesto)} · ${escapeHtml(props.tipo)}`).addTo(map);
    });

    const gesture = (event: { originalEvent?: unknown }) => { if (event.originalEvent) latest.current.onUserGesture?.(); };
    map.on("dragstart", gesture);
    map.on("rotatestart", gesture);
    map.on("pitchstart", gesture);
    map.on("wheel", () => latest.current.onUserGesture?.());

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);

    const personMarkers = peopleRef.current;
    return () => {
      personMarkers.forEach((marker) => marker.remove());
      observer.disconnect();
      if (animRef.current) cancelAnimationFrame(animRef.current);
      popup.remove();
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Animación de entrada: de la vista de la ciudad a todas las empresas, inclinando la cámara. */
  function runIntro() {
    const map = mapRef.current;
    if (!map || introDoneRef.current || !(latest.current.companies.length + latest.current.people.length)) return;
    introDoneRef.current = true;
    fitAll(latest.current.reduceMotion ? 0 : 2600);
  }

  function fitAll(duration = 1400) {
    const map = mapRef.current;
    const bounds = boundsOf([...latest.current.companies, ...latest.current.people]);
    if (!map || !bounds) return;
    map.fitBounds(bounds, {
      padding: { top: 120, bottom: 70, left: 40, right: 70 },
      pitch: latest.current.mode3D ? 50 : 0,
      bearing: latest.current.mode3D ? BEARING_3D : 0,
      duration: latest.current.reduceMotion ? 0 : duration,
      essential: true,
    });
  }

  useImperativeHandle(ref, () => ({
    fitAll: () => fitAll(),
    flyToUser: (location) => {
      mapRef.current?.flyTo({
        center: [location.longitude, location.latitude], zoom: 14.2,
        pitch: latest.current.mode3D ? PITCH_3D : 0, duration: latest.current.reduceMotion ? 0 : 1800, essential: true,
      });
    },
  }));

  // Tema claro / oscuro: cambia el estilo base y vuelve a poner las capas.
  const firstDark = useRef(dark);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || firstDark.current === dark) return;
    firstDark.current = dark;
    readyRef.current = false;
    map.setStyle(dark ? STYLE_DARK : STYLE_LIGHT, { diff: false });
  }, [dark]);

  // Datos y columnas cuando cambian las empresas filtradas.
  useEffect(() => {
    pushData();
    if (readyRef.current && latest.current.mode3D) animatePillars(true);
    if (!introDoneRef.current) runIntro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companies]);

  // Empresa seleccionada: pin animado y vuelo de cámara.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const company = companies.find((item) => item.id === selectedId);
    pinRef.current?.remove();
    pinRef.current = null;
    if (readyRef.current && mode3D) animatePillars(true);
    else pushData();
    if (!company) return;

    const element = document.createElement("div");
    element.className = "ul-pin";
    const color = typeColor(company.tipo);
    element.innerHTML = `<div class="ul-pin__bubble" style="background:${color}"><span class="ul-pin__text">${escapeHtml(initials(company.empresa))}</span></div><div class="ul-pin__pulse" style="background:${color}"></div>`;
    pinRef.current = new maplibregl.Marker({ element, anchor: "bottom", offset: [0, -6] })
      .setLngLat([company.lng, company.lat])
      .addTo(map);

    const bearing = mode3D ? ((map.getBearing() + 35 + 180) % 360) - 180 : 0;
    map.flyTo({
      center: [company.lng, company.lat],
      zoom: 16.3,
      pitch: mode3D ? PITCH_3D + 4 : 0,
      bearing,
      speed: 0.9,
      curve: 1.5,
      duration: reduceMotion ? 0 : undefined,
      essential: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Cambio 2D ↔ 3D.
  const firstMode = useRef(mode3D);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || firstMode.current === mode3D) return;
    firstMode.current = mode3D;
    if (readyRef.current) {
      map.setLayoutProperty("ul-pillars", "visibility", "visible");
      animatePillars(mode3D);
      if (!mode3D) setTimeout(() => { if (mapRef.current && readyRef.current && !latest.current.mode3D) mapRef.current.setLayoutProperty("ul-pillars", "visibility", "none"); }, 1000);
    }
    map.easeTo({
      pitch: mode3D ? PITCH_3D : 0,
      bearing: mode3D ? BEARING_3D : 0,
      zoom: mode3D ? Math.max(map.getZoom(), 13.2) : map.getZoom(),
      duration: reduceMotion ? 0 : 1300,
      essential: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode3D]);

  // Giro 360° continuo.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !orbiting) return;
    let frame = 0;
    let last = performance.now();
    const spin = (now: number) => {
      const delta = now - last;
      last = now;
      map.setBearing((map.getBearing() + delta * 0.008) % 360);
      frame = requestAnimationFrame(spin);
    };
    frame = requestAnimationFrame(spin);
    return () => cancelAnimationFrame(frame);
  }, [orbiting]);

  // Amigos cercanos: foto con borde azul y punto verde si están en línea.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = peopleRef.current;
    markers.forEach((marker) => marker.remove());
    markers.clear();
    people.forEach((person: MapPerson) => {
      const element = document.createElement("div");
      element.className = `ul-person${person.id === selectedPersonId ? " ul-person--on" : ""}`;
      element.title = person.name;
      element.setAttribute("role", "button");
      element.setAttribute("aria-label", `${person.name}${person.online ? ", en línea" : ""}`);
      const img = document.createElement("img");
      img.src = person.avatarUrl;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      element.appendChild(img);
      if (person.online) {
        const dot = document.createElement("span");
        dot.className = "ul-person__dot";
        element.appendChild(dot);
      }
      element.addEventListener("click", (event) => {
        event.stopPropagation();
        latest.current.onSelectPerson?.(person.id);
      });
      markers.set(person.id, new maplibregl.Marker({ element }).setLngLat([person.lng, person.lat]).addTo(map));
    });
    if (!introDoneRef.current) runIntro();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, selectedPersonId]);

  // Volar hacia el amigo seleccionado.
  useEffect(() => {
    const map = mapRef.current;
    const person = people.find((item) => item.id === selectedPersonId);
    if (!map || !person) return;
    map.flyTo({
      center: [person.lng, person.lat], zoom: 16, pitch: mode3D ? PITCH_3D : 0,
      speed: 0.9, curve: 1.5, duration: reduceMotion ? 0 : undefined, essential: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPersonId]);

  // Mi ubicación.
  useEffect(() => {
    const map = mapRef.current;
    meRef.current?.remove();
    meRef.current = null;
    if (!map || !userLocation) return;
    const element = document.createElement("div");
    element.className = "ul-me";
    element.title = "Tu ubicación";
    meRef.current = new maplibregl.Marker({ element }).setLngLat([userLocation.longitude, userLocation.latitude]).addTo(map);
  }, [userLocation]);

  return (
    <View style={[{ overflow: "hidden" }, style]}>
      <div ref={containerRef} style={{ position: "absolute", inset: 0 }} aria-label="Mapa interactivo de empresas" role="application" />
    </View>
  );
}

function escapeHtml(value: unknown) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] as string));
}
