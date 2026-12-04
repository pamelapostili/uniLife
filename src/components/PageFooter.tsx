import { Ionicons } from "@expo/vector-icons";
import { useInstallPrompt } from "../lib/pwa";
import { Linking, Platform, StyleSheet, Text, TouchableOpacity, View, Alert } from "react-native";
import { UniLifeTheme } from "../constants/theme";

const PRIVACY_URL = "https://pamelapostili.github.io/uniLifePoliticas/";

function showMessage(message: string) {
  if (Platform.OS === "web" && typeof window !== "undefined") window.alert(message);
  else Alert.alert("UniLife", message);
}

export default function PageFooter({ compact = false }: { compact?: boolean }) {
  const install = useInstallPrompt();

  async function installApp() {
    if (!install) {
      showMessage("En Chrome, abre el menú ⋮ y elige ‘Instalar UniLife’ o ‘Agregar a pantalla principal’.");
      return;
    }
    const accepted = await install();
    if (!accepted) showMessage("Puedes instalar UniLife desde el menú del navegador cuando quieras.");
  }

  return (
    <View style={[styles.footer, compact && styles.footerCompact]}>
      <View style={styles.links}>
        <TouchableOpacity onPress={() => void Linking.openURL(PRIVACY_URL)} accessibilityRole="link" style={styles.linkButton}>
          <Text style={styles.link}>Aviso de privacidad</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => showMessage("UniLife conecta a estudiantes para compartir experiencias, encontrar comunidad y descubrir oportunidades universitarias.")} accessibilityRole="button" style={styles.linkButton}>
          <Text style={styles.link}>Acerca de UniLife</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => void installApp()} accessibilityRole="button" style={styles.installButton}>
          <Ionicons name="download-outline" size={15} color={UniLifeTheme.brand.accent} />
          <Text style={[styles.link, styles.installLink]}>Instalar app</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.copyright}>© 2026 UniLife · Universidad Tecnológica de Puebla</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  footer: { width: "100%", maxWidth: UniLifeTheme.layout.navigationMax, alignSelf: "center", marginTop: 32, paddingHorizontal: UniLifeTheme.space.x6, paddingVertical: UniLifeTheme.space.x6, backgroundColor: UniLifeTheme.light.text, flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 },
  footerCompact: { marginTop: 12, paddingVertical: UniLifeTheme.space.x4 },
  links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: UniLifeTheme.space.x3, flexShrink: 1, minWidth: 0, maxWidth: "100%" },
  linkButton: { minHeight: UniLifeTheme.layout.touchTarget, justifyContent: "center", paddingHorizontal: 4 },
  installButton: { minHeight: UniLifeTheme.layout.touchTarget, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 4 },
  link: { color: UniLifeTheme.brand.onPrimary, fontSize: 12, fontWeight: "600" },
  installLink: { color: UniLifeTheme.brand.accent },
  copyright: { color: UniLifeTheme.brand.onPrimary, fontSize: 12 },
});
