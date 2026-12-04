import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { Appearance, Platform, type ColorSchemeName } from "react-native";

const STORAGE_KEY = "unilife-theme-preference";
type ThemePreferenceValue = {
  scheme: "light" | "dark";
  setScheme: (scheme: "light" | "dark") => Promise<void>;
};

const ThemePreferenceContext = createContext<ThemePreferenceValue>({
  scheme: "light",
  setScheme: async () => {},
});

function applyNativeColorScheme(scheme: "light" | "dark") {
  // React Native Web no implementa Appearance.setColorScheme. La interfaz web
  // obtiene el tema del contexto, así que esta llamada solo es necesaria en móvil.
  if (Platform.OS !== "web") {
    Appearance.setColorScheme(scheme as ColorSchemeName);
  }
}

export function ThemePreferenceProvider({ children }: { children: React.ReactNode }) {
  const [scheme, setSchemeState] = useState<"light" | "dark">("light");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      const next = saved === "dark" ? "dark" : "light";
      if (active) {
        setSchemeState(next);
        applyNativeColorScheme(next);
      }
    }).catch(() => applyNativeColorScheme("light"));
    return () => { active = false; };
  }, []);

  const setScheme = useCallback(async (next: "light" | "dark") => {
    setSchemeState(next);
    applyNativeColorScheme(next);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, next);
    } catch {
      // El modo elegido se conserva durante esta sesión aunque falle el almacenamiento.
    }
  }, []);

  const value = useMemo(() => ({ scheme, setScheme }), [scheme, setScheme]);
  return <ThemePreferenceContext.Provider value={value}>{children}</ThemePreferenceContext.Provider>;
}

export function useThemePreference() {
  return useContext(ThemePreferenceContext);
}
