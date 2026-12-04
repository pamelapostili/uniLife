import { Ionicons } from "@expo/vector-icons";
import { Link } from "expo-router";
import { useState } from "react";
import { Image, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from "react-native";
import { UniLifeTheme } from "../constants/theme";
import { useInstallPrompt } from "../lib/pwa";

const GREEN = UniLifeTheme.brand.primary;
const PRIVACY_URL = "https://pamelapostili.github.io/uniLifePoliticas/";

const features = [
  { icon: "people-outline" as const, title: "Conecta con tu comunidad", body: "Encuentra estudiantes con intereses parecidos y conversa con ellos." },
  { icon: "calendar-outline" as const, title: "Organiza tus clases", body: "Consulta tu horario y mantén tus materias en un solo lugar." },
  { icon: "briefcase-outline" as const, title: "Da el siguiente paso", body: "Explora prácticas, estadías y empleos para estudiantes." },
];

export default function LandingScreen() {
  const install = useInstallPrompt();
  const { width } = useWindowDimensions();
  const narrow = width < 640;
  const [installMessage, setInstallMessage] = useState("");

  function scrollToSection(id: string) {
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  async function installApp() {
    if (install) {
      const accepted = await install();
      setInstallMessage(accepted ? "UniLife se está instalando." : "Puedes instalar UniLife desde el menú del navegador.");
    } else {
      setInstallMessage(Platform.OS === "web" ? "En Chrome: menú ⋮ → Instalar UniLife o Agregar a pantalla principal." : "La instalación está disponible desde el navegador.");
    }
  }

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.nav}>
        <View style={styles.brand}>
          <View style={styles.logo}><Ionicons name="school" size={20} color={GREEN} /></View>
          <Text style={styles.brandName}>UniLife</Text>
        </View>
        {!narrow && <View style={styles.navLinks}>
          <TouchableOpacity onPress={() => scrollToSection("landing-features")} accessibilityRole="link"><Text style={styles.navLinkText}>Funciones</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => scrollToSection("landing-how-it-works")} accessibilityRole="link"><Text style={styles.navLinkText}>Cómo funciona</Text></TouchableOpacity>
          <Link href="/login?mode=signup" asChild><TouchableOpacity style={styles.navStart}><Text style={styles.navSignupText}>Comenzar</Text></TouchableOpacity></Link>
        </View>}
        <View style={styles.navActions}>
          <Link href="/login" asChild><TouchableOpacity style={styles.navLogin}><Text style={styles.navLoginText}>Iniciar sesión</Text></TouchableOpacity></Link>
          {!narrow && <Link href="/login?mode=signup" asChild><TouchableOpacity style={styles.navSignup}><Text style={styles.navSignupText}>Crear cuenta</Text></TouchableOpacity></Link>}
        </View>
      </View>

      <View style={styles.hero}>
        <View style={styles.heroCopy}>
          <Text style={styles.eyebrow}>TU VIDA UNIVERSITARIA, EN UN SOLO LUGAR</Text>
          <Text style={[styles.title, narrow && styles.titleNarrow]}>La universidad se vive mejor{`\n`}<Text style={styles.titleAccent}>en comunidad.</Text></Text>
          <Text style={styles.intro}>Conecta con otros estudiantes, organiza tus clases y encuentra oportunidades para empezar tu camino profesional.</Text>
          <View style={styles.heroButtons}>
            <Link href="/login?mode=signup" asChild><TouchableOpacity style={styles.primaryButton}><Text style={styles.primaryText}>Comenzar gratis</Text><Ionicons name="arrow-forward" size={18} color={UniLifeTheme.swatches.hex_fff} /></TouchableOpacity></Link>
            <Link href="/empleo" asChild><TouchableOpacity style={styles.secondaryButton}><Ionicons name="briefcase-outline" size={18} color={GREEN} /><Text style={styles.secondaryText}>Explorar Empleo</Text></TouchableOpacity></Link>
          </View>
          <Text style={styles.demoNote}>El catálogo de Empleo incluye empresas de demostración claramente identificadas.</Text>
        </View>
        <View style={styles.heroCard}>
          <View style={styles.cardTop}><View style={styles.avatar}><Ionicons name="school-outline" size={28} color={GREEN} /></View><View><Text style={styles.cardTitle}>Tu espacio universitario</Text><Text style={styles.cardSub}>Comunidad · Organización · Futuro</Text></View></View>
          <Image source={require("../../docs/capturas/02-inicio-consejo-ia.png")} style={styles.preview} resizeMode="cover" accessibilityLabel="Vista de UniLife" />
          <View style={styles.cardFooter}><Ionicons name="sparkles" size={17} color={UniLifeTheme.swatches.hex_9a6a20} /><Text style={styles.cardFooterText}>Herramientas pensadas para acompañarte en la carrera.</Text></View>
        </View>
      </View>

      <View nativeID="landing-features" style={styles.section}>
        <Text style={styles.sectionEyebrow}>TODO LO QUE NECESITAS</Text>
        <Text style={styles.sectionTitle}>Un apoyo para cada parte de tu vida estudiantil</Text>
        <View style={styles.features}>
          {features.map((feature) => <View key={feature.title} style={styles.feature}>
            <View style={styles.featureIcon}><Ionicons name={feature.icon} size={23} color={GREEN} /></View>
            <Text style={styles.featureTitle}>{feature.title}</Text><Text style={styles.featureBody}>{feature.body}</Text>
          </View>)}
        </View>
      </View>

      <View nativeID="landing-how-it-works" style={styles.howSection}>
        <Text style={styles.sectionEyebrow}>SENCILLO PARA EMPEZAR</Text>
        <Text style={styles.sectionTitle}>¿Cómo funciona UniLife?</Text>
        <View style={styles.steps}>
          {[
            { number: "01", title: "Crea tu cuenta", body: "Regístrate con tu correo o teléfono y completa tu perfil." },
            { number: "02", title: "Explora la comunidad", body: "Encuentra conversaciones, organiza tus clases y conoce oportunidades." },
            { number: "03", title: "Da el siguiente paso", body: "Guarda ofertas, prepara tu CV y practica para tus entrevistas." },
          ].map((step) => (
            <View key={step.number} style={styles.step}>
              <Text style={styles.stepNumber}>{step.number}</Text>
              <Text style={styles.featureTitle}>{step.title}</Text>
              <Text style={styles.featureBody}>{step.body}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.employment}>
        <View style={styles.employmentIcon}><Ionicons name="rocket-outline" size={25} color={UniLifeTheme.swatches.hex_fff} /></View>
        <View style={styles.employmentCopy}><Text style={styles.employmentTitle}>Tu primera oportunidad profesional empieza aquí</Text><Text style={styles.employmentText}>Busca ofertas, prepara tu CV con ayuda de IA y practica entrevistas para llegar con más confianza.</Text></View>
        <Link href="/empleo" asChild><TouchableOpacity style={styles.employmentButton}><Text style={styles.employmentButtonText}>Ver oportunidades</Text></TouchableOpacity></Link>
      </View>

      <View style={styles.installRow}>
        <View style={styles.installCopy}><Text style={styles.installTitle}>Lleva UniLife contigo</Text><Text style={styles.installText}>Instálala como PWA para abrirla desde tu pantalla de inicio.</Text></View>
        <TouchableOpacity style={styles.installButton} onPress={installApp}><Ionicons name="download-outline" size={18} color={GREEN} /><Text style={styles.installButtonText}>Instalar app</Text></TouchableOpacity>
      </View>
      {!!installMessage && <Text style={styles.installMessage}>{installMessage}</Text>}

      <View style={styles.bottom}>
        <Text style={styles.bottomBrand}>UniLife</Text><Text style={styles.bottomText}>Una comunidad para crecer dentro y fuera del aula.</Text>
        <View style={styles.bottomLinks}>
          <TouchableOpacity onPress={() => void Linking.openURL(PRIVACY_URL)} accessibilityRole="link"><Text style={styles.bottomLink}>Aviso de privacidad</Text></TouchableOpacity>
          <Link href="/login" style={styles.bottomLink}>Iniciar sesión</Link>
          <Link href="/login?mode=signup" style={styles.bottomLink}>Crear cuenta</Link>
          <Link href="/empleo" style={styles.bottomLink}>Empleo</Link>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { alignItems: "center", paddingBottom: 32 },
  titleNarrow: { fontSize: 36, lineHeight: 42 },
  nav: { width: "100%", maxWidth: 1120, paddingHorizontal: 24, paddingVertical: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 },
  brand: { flexDirection: "row", alignItems: "center", gap: 9 }, logo: { width: 36, height: 36, borderRadius: 11, backgroundColor: UniLifeTheme.swatches.hex_e1e9df, alignItems: "center", justifyContent: "center" }, brandName: { color: GREEN, fontSize: 20, fontWeight: "800" },
  navLinks: { flexDirection: "row", alignItems: "center", gap: 14, flexWrap: "wrap" }, navLinkText: { color: GREEN, fontWeight: "700", fontSize: 13 }, navStart: { backgroundColor: GREEN, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 13 },
  navActions: { flexDirection: "row", alignItems: "center", gap: 10 }, navLogin: { paddingVertical: 10, paddingHorizontal: 13 }, navLoginText: { color: GREEN, fontWeight: "700" }, navSignup: { backgroundColor: GREEN, borderRadius: 10, paddingVertical: 11, paddingHorizontal: 16 }, navSignupText: { color: UniLifeTheme.brand.onPrimary, fontWeight: "700" },
  hero: { width: "100%", maxWidth: 1120, paddingHorizontal: 24, paddingTop: 38, paddingBottom: 68, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 40, flexWrap: "wrap" },
  heroCopy: { flex: 1, minWidth: 260, maxWidth: 570 }, eyebrow: { color: UniLifeTheme.brand.secondary, fontSize: 12, letterSpacing: 1.5, fontWeight: "800", marginBottom: 17 }, title: { color: UniLifeTheme.light.text, fontSize: 48, lineHeight: 55, fontWeight: "800" }, titleAccent: { color: UniLifeTheme.brand.secondary }, intro: { color: UniLifeTheme.light.textMuted, fontSize: 17, lineHeight: 27, marginTop: 19, maxWidth: 525 },
  heroButtons: { flexDirection: "row", flexWrap: "wrap", gap: 11, marginTop: 26 }, primaryButton: { backgroundColor: GREEN, borderRadius: 11, paddingVertical: 14, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", gap: 10 }, primaryText: { color: UniLifeTheme.brand.onPrimary, fontWeight: "800" }, secondaryButton: { backgroundColor: UniLifeTheme.light.surface, borderColor: UniLifeTheme.swatches.hex_dce4db, borderWidth: 1, borderRadius: 11, paddingVertical: 13, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 8 }, secondaryText: { color: GREEN, fontWeight: "700" }, demoNote: { color: UniLifeTheme.swatches.hex_818b81, fontSize: 12, marginTop: 12 },
  heroCard: { width: 405, maxWidth: "100%", backgroundColor: UniLifeTheme.light.surface, borderRadius: 20, padding: 16, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e8ebe5, shadowColor: UniLifeTheme.swatches.hex_15251a, shadowOpacity: 0.09, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 4 }, cardTop: { flexDirection: "row", alignItems: "center", gap: 11, marginBottom: 14 }, avatar: { width: 48, height: 48, borderRadius: 15, backgroundColor: UniLifeTheme.swatches.hex_e6eee4, alignItems: "center", justifyContent: "center" }, cardTitle: { color: UniLifeTheme.swatches.hex_26382c, fontWeight: "800", fontSize: 15 }, cardSub: { color: UniLifeTheme.swatches.hex_758078, fontSize: 12, marginTop: 4 }, preview: { width: "100%", height: 205, borderRadius: 12, backgroundColor: UniLifeTheme.swatches.hex_edf0e9 }, cardFooter: { flexDirection: "row", gap: 8, alignItems: "center", marginTop: 13 }, cardFooterText: { color: UniLifeTheme.swatches.hex_667267, fontSize: 12, flex: 1 },
  section: { width: "100%", backgroundColor: UniLifeTheme.light.surface, paddingVertical: 56, paddingHorizontal: 24, alignItems: "center" }, sectionEyebrow: { color: UniLifeTheme.swatches.hex_6c826e, fontSize: 12, letterSpacing: 1.3, fontWeight: "800", textAlign: "center" }, sectionTitle: { color: UniLifeTheme.swatches.hex_1d2e23, fontSize: 28, lineHeight: 35, fontWeight: "800", textAlign: "center", maxWidth: 650, marginTop: 10 }, features: { width: "100%", maxWidth: 1050, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16, marginTop: 30 }, feature: { flexGrow: 1, flexBasis: 245, maxWidth: 330, padding: 22, borderRadius: 16, backgroundColor: UniLifeTheme.swatches.hex_f7f8f4, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_edf0e9 }, featureIcon: { width: 44, height: 44, borderRadius: 13, backgroundColor: UniLifeTheme.swatches.hex_e5ede2, alignItems: "center", justifyContent: "center", marginBottom: 15 }, featureTitle: { color: UniLifeTheme.swatches.hex_26382c, fontSize: 16, fontWeight: "800" }, featureBody: { color: UniLifeTheme.swatches.hex_68756b, fontSize: 14, lineHeight: 21, marginTop: 8 },
  howSection: { width: "100%", paddingVertical: 52, paddingHorizontal: 24, alignItems: "center" }, steps: { width: "100%", maxWidth: 1050, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 16, marginTop: 28 }, step: { flexGrow: 1, flexBasis: 245, maxWidth: 330, padding: 22, borderRadius: 16, backgroundColor: UniLifeTheme.light.surface, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_edf0e9 }, stepNumber: { color: UniLifeTheme.brand.secondary, fontWeight: "800", fontSize: 13, marginBottom: 12 },
  employment: { width: "90%", maxWidth: 1070, backgroundColor: GREEN, borderRadius: 18, padding: 24, marginTop: 44, marginBottom: 32, flexDirection: "row", alignItems: "center", gap: 16, flexWrap: "wrap" }, employmentIcon: { width: 48, height: 48, borderRadius: 15, backgroundColor: UniLifeTheme.swatches.hex_ffffff22, alignItems: "center", justifyContent: "center" }, employmentCopy: { flex: 1, minWidth: 230 }, employmentTitle: { color: UniLifeTheme.brand.onPrimary, fontSize: 18, fontWeight: "800" }, employmentText: { color: UniLifeTheme.swatches.hex_dce8de, fontSize: 13, lineHeight: 20, marginTop: 6 }, employmentButton: { backgroundColor: UniLifeTheme.light.surface, borderRadius: 10, paddingHorizontal: 15, paddingVertical: 12 }, employmentButtonText: { color: GREEN, fontWeight: "800", fontSize: 13 },
  installRow: { width: "90%", maxWidth: 1070, flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 16, paddingVertical: 10, flexWrap: "wrap" }, installCopy: { flex: 1, minWidth: 230 }, installTitle: { color: UniLifeTheme.swatches.hex_26382c, fontWeight: "800", fontSize: 16 }, installText: { color: UniLifeTheme.swatches.hex_758078, marginTop: 5, fontSize: 13 }, installButton: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_d8e1d7, backgroundColor: UniLifeTheme.light.surface, paddingVertical: 11, paddingHorizontal: 15 }, installButtonText: { color: GREEN, fontWeight: "700" }, installMessage: { width: "90%", maxWidth: 1070, color: GREEN, fontSize: 13, marginTop: 4 },
  bottom: { width: "100%", marginTop: 42, paddingHorizontal: 24, paddingVertical: 26, backgroundColor: UniLifeTheme.swatches.hex_edf1e9, alignItems: "center" }, bottomBrand: { color: GREEN, fontSize: 18, fontWeight: "800" }, bottomText: { color: UniLifeTheme.swatches.hex_69766b, fontSize: 13, marginTop: 6, textAlign: "center" }, bottomLinks: { flexDirection: "row", gap: 22, flexWrap: "wrap", marginTop: 18 }, bottomLink: { color: GREEN, fontSize: 13, fontWeight: "700" },
});
