import type { Ref } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { UniLifeTheme } from "@/constants/theme";

export type MapCompany = {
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
  es_demo: boolean;
};

export type LatLng = { latitude: number; longitude: number };

/** Amigo (solicitud aceptada) que compartió su ubicación en Cercanos. */
export type MapPerson = {
  id: string;
  name: string;
  avatarUrl: string;
  lat: number;
  lng: number;
  online: boolean;
};

/** Acciones que la pantalla puede pedirle al mapa (cámara). */
export type CompanyMapHandle = {
  fitAll: () => void;
  flyToUser: (location: LatLng) => void;
};

export type CompanyMapProps = {
  companies: MapCompany[];
  selectedId?: string;
  onSelect: (id: string) => void;
  people?: MapPerson[];
  selectedPersonId?: string;
  onSelectPerson?: (id: string) => void;
  /** Vista inclinada con edificios y columnas en 3D. */
  mode3D: boolean;
  /** Giro continuo de la cámara alrededor de la empresa seleccionada. */
  orbiting: boolean;
  /** Se llama cuando la persona toca o arrastra el mapa (para detener giro y recorrido). */
  onUserGesture?: () => void;
  dark: boolean;
  userLocation?: LatLng | null;
  reduceMotion?: boolean;
  style?: StyleProp<ViewStyle>;
  ref?: Ref<CompanyMapHandle>;
};

export const TYPE_COLORS: Record<string, string> = {
  "Prácticas": UniLifeTheme.brand.accent,
  "Estadía": UniLifeTheme.brand.blue,
  "Empleo": UniLifeTheme.brand.amber,
};

export const TYPE_ICONS: Record<string, "school" | "briefcase" | "rocket"> = {
  "Prácticas": "school",
  "Estadía": "rocket",
  "Empleo": "briefcase",
};

export function typeColor(tipo: string) {
  return TYPE_COLORS[tipo] ?? UniLifeTheme.brand.pink;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("");
}

export const PERSON_COLOR = "#2F80ED";

/** Centro de Puebla, por si no hay empresas. */
export const DEFAULT_CENTER: LatLng = { latitude: 19.0414, longitude: -98.2063 };
