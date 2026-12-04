import { UniLifeTheme } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useMemo, useState } from "react";
import { Alert, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useRouter } from "expo-router";
import { supabase } from "../lib/supabase";
import { useUser } from "../lib/user-context";

type Resume = { resumen: string; habilidades: string[]; proyectos: string[] };
const STORAGE_KEY = (id: string) => `unilife:empleo:cv:${id}`;

function cleanLines(value: string) {
  return value.split(/\n|,/).map((item) => item.trim()).filter(Boolean).slice(0, 12);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char] ?? char));
}

export default function CvEmpleoScreen() {
  const { user, profile } = useUser();
  const router = useRouter();
  const storageId = user?.id ?? "presentacion";
  const [name, setName] = useState(profile?.full_name ?? "");
  const [career, setCareer] = useState("");
  const [email, setEmail] = useState(user?.email ?? "");
  const [interests, setInterests] = useState(profile?.interests?.join(", ") ?? "");
  const [projects, setProjects] = useState("");
  const [skills, setSkills] = useState("");
  const [resume, setResume] = useState<Resume | null>(null);
  const [source, setSource] = useState<"ia" | "local" | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY(storageId)).then((saved) => {
      if (!saved) return;
      const draft = JSON.parse(saved);
      setName(draft.name ?? profile?.full_name ?? "");
      setCareer(draft.career ?? "");
      setEmail(draft.email ?? user?.email ?? "");
      setInterests(draft.interests ?? profile?.interests?.join(", ") ?? "");
      setProjects(draft.projects ?? "");
      setSkills(draft.skills ?? "");
    }).catch(() => {});
  }, [storageId, profile?.full_name, profile?.interests, user?.email]);

  const skillList = useMemo(() => cleanLines(skills), [skills]);
  const projectList = useMemo(() => cleanLines(projects), [projects]);

  async function saveDraft() {
    await AsyncStorage.setItem(STORAGE_KEY(storageId), JSON.stringify({ name, career, email, interests, projects, skills }));
  }

  async function generateResume() {
    if (!name.trim() || !career.trim()) {
      setNotice("Escribe tu nombre y carrera para armar tu CV.");
      return;
    }
    setBusy(true);
    setNotice("");
    await saveDraft();
    const body = {
      nombre: name.trim(),
      carrera: career.trim(),
      correo: email.trim(),
      intereses: cleanLines(interests),
      proyectos: projectList,
      habilidades: skillList,
    };

    let data: any = null;
    try {
      const result = await supabase.functions.invoke("cv-empleo", { body });
      if (!result.error) data = result.data;
    } catch {
      // Sin red o sin una Edge Function publicada, se arma una plantilla local.
    }
    if (data?.resumen) {
      setResume({
        resumen: String(data.resumen),
        habilidades: Array.isArray(data.habilidades) ? data.habilidades.map(String) : skillList,
        proyectos: Array.isArray(data.proyectos) ? data.proyectos.map(String) : projectList,
      });
      setSource("ia");
      setNotice("Gemini preparó una propuesta para revisar y corregir.");
    } else {
      const interestText = cleanLines(interests).slice(0, 3).join(", ");
      setResume({
        resumen: `${name.trim()} estudia ${career.trim()} y busca iniciar su trayectoria profesional. ${interestText ? `Sus intereses incluyen ${interestText}.` : "Está listo para aplicar sus conocimientos en un entorno profesional."}`,
        habilidades: skillList,
        proyectos: projectList,
      });
      setSource("local");
      setNotice("CV de demostración creado en el dispositivo. La IA real se activa al configurar y publicar la Edge Function.");
    }
    setBusy(false);
  }

  function exportPdf() {
    if (!resume) return;
    if (Platform.OS !== "web" || typeof window === "undefined") {
      Alert.alert("Exportar CV", "Abre UniLife en un navegador para imprimir o guardar el CV como PDF.");
      return;
    }
    const bullets = (items: string[]) => items.length ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : "<p>Por completar</p>";
    const printable = window.open("", "_blank", "width=850,height=1000");
    if (!printable) {
      setNotice("El navegador bloqueó la ventana. Permite las ventanas emergentes para exportar el CV.");
      return;
    }
    printable.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>CV - ${escapeHtml(name)}</title><style>body{font:15px Arial,sans-serif;color:${UniLifeTheme.light.text};max-width:760px;margin:48px auto;line-height:1.55}h1{margin-bottom:0;color:${UniLifeTheme.brand.primary}}h2{font-size:16px;color:${UniLifeTheme.brand.primary};border-bottom:1px solid ${UniLifeTheme.light.border};padding-bottom:5px;margin-top:28px}.contact{color:${UniLifeTheme.light.textMuted};margin-top:4px}@media print{body{margin:20mm}}</style></head><body><h1>${escapeHtml(name)}</h1><div class="contact">${escapeHtml(career)}${email ? ` · ${escapeHtml(email)}` : ""}</div><h2>Perfil profesional</h2><p>${escapeHtml(resume.resumen)}</p><h2>Habilidades</h2>${bullets(resume.habilidades)}<h2>Proyectos</h2>${bullets(resume.proyectos)}<h2>Intereses profesionales</h2><p>${escapeHtml(interests || "Por completar")}</p><script>window.onload=()=>window.print()</script></body></html>`);
    printable.document.close();
  }

  function field(label: string, value: string, change: (text: string) => void, placeholder: string, multiline = false) {
    return (
      <View style={styles.field}>
        <Text style={styles.label}>{label}</Text>
        <TextInput value={value} onChangeText={change} placeholder={placeholder} placeholderTextColor={UniLifeTheme.swatches.hex_88928c} multiline={multiline} style={[styles.input, multiline && styles.multiline]} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.backLink} onPress={() => router.back()}><Ionicons name="arrow-back" size={18} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.backText}>Empleo</Text></TouchableOpacity>
        <Text style={styles.title}>Mi perfil profesional y CV</Text>
        <Text style={styles.subtitle}>Completa tus datos. Se guardan en este dispositivo y puedes editar el resultado antes de exportarlo.</Text>

        <View style={styles.formCard}>
          {field("Nombre", name, setName, "Tu nombre")}
          {field("Carrera", career, setCareer, "Ej. Desarrollo de Software")}
          {field("Correo de contacto", email, setEmail, "tu-correo@ejemplo.com")}
          {field("Intereses profesionales", interests, setInterests, "Ej. desarrollo web, datos, educación", true)}
          {field("Proyectos (uno por renglón)", projects, setProjects, "App escolar: diseñé una app para…", true)}
          {field("Habilidades (separadas por coma o renglón)", skills, setSkills, "JavaScript, comunicación, trabajo en equipo", true)}
          <TouchableOpacity style={styles.primaryButton} onPress={generateResume} disabled={busy}>
            {busy ? <Text style={styles.primaryText}>Preparando…</Text> : <><Ionicons name="sparkles" size={17} color={UniLifeTheme.swatches.hex_fff} /><Text style={styles.primaryText}>Crear propuesta de CV</Text></>}
          </TouchableOpacity>
          {!!notice && <Text style={styles.notice}>{notice}</Text>}
        </View>

        {resume && (
          <View style={styles.resumeCard}>
            <View style={styles.resumeHeader}>
              <View><Text style={styles.resumeTitle}>{name || "Mi CV"}</Text><Text style={styles.resumeMeta}>{career}{email ? ` · ${email}` : ""}</Text></View>
              <View style={[styles.sourceBadge, source === "ia" ? styles.aiBadge : styles.localBadge]}><Text style={styles.sourceText}>{source === "ia" ? "Gemini IA" : "Demo local"}</Text></View>
            </View>
            <Text style={styles.sectionTitle}>Perfil profesional</Text><Text style={styles.body}>{resume.resumen}</Text>
            <Text style={styles.sectionTitle}>Habilidades</Text>
            {resume.habilidades.length ? <Text style={styles.body}>{resume.habilidades.join(" · ")}</Text> : <Text style={styles.placeholder}>Aún no agregas habilidades.</Text>}
            <Text style={styles.sectionTitle}>Proyectos</Text>
            {resume.proyectos.length ? resume.proyectos.map((project, index) => <Text key={`${project}-${index}`} style={styles.bullet}>• {project}</Text>) : <Text style={styles.placeholder}>Aún no agregas proyectos.</Text>}
            <TouchableOpacity style={styles.exportButton} onPress={exportPdf}><Ionicons name="download-outline" size={18} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.exportText}>Imprimir / guardar como PDF</Text></TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { width: "100%", maxWidth: 820, alignSelf: "center", padding: 18, paddingBottom: 38 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginBottom: 12 },
  backText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "700" },
  title: { fontSize: 24, color: UniLifeTheme.swatches.hex_24372d, fontWeight: "800" },
  subtitle: { color: UniLifeTheme.swatches.hex_637168, fontSize: 13, lineHeight: 19, marginTop: 5, marginBottom: 15 },
  formCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 17, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e4eae5 },
  field: { marginBottom: 13 },
  label: { color: UniLifeTheme.swatches.hex_324f40, fontWeight: "700", fontSize: 12, marginBottom: 6 },
  input: { minHeight: 42, borderRadius: 10, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_dce4de, backgroundColor: UniLifeTheme.swatches.hex_fbfcfa, paddingHorizontal: 11, paddingVertical: 9, color: UniLifeTheme.swatches.hex_26372d, fontSize: 14, outlineStyle: "none" as any },
  multiline: { minHeight: 76, textAlignVertical: "top" },
  primaryButton: { minHeight: 46, borderRadius: 12, backgroundColor: UniLifeTheme.swatches.hex_324f40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 3 },
  primaryText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 14, fontWeight: "800" },
  notice: { color: UniLifeTheme.swatches.hex_58675e, fontSize: 12, marginTop: 10, lineHeight: 17 },
  resumeCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 19, marginTop: 15, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_dce5de },
  resumeHeader: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10, borderBottomWidth: 1, borderColor: UniLifeTheme.swatches.hex_e6ebe7, paddingBottom: 13 },
  resumeTitle: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 21, fontWeight: "800" },
  resumeMeta: { color: UniLifeTheme.swatches.hex_68766d, fontSize: 12, marginTop: 3 },
  sourceBadge: { borderRadius: 10, paddingHorizontal: 9, paddingVertical: 5 },
  aiBadge: { backgroundColor: UniLifeTheme.swatches.hex_e4f1e7 },
  localBadge: { backgroundColor: UniLifeTheme.swatches.hex_fff1d6 },
  sourceText: { color: UniLifeTheme.swatches.hex_435d4b, fontSize: 10, fontWeight: "800" },
  sectionTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "800", marginTop: 16, marginBottom: 5 },
  body: { color: UniLifeTheme.swatches.hex_39483f, fontSize: 13, lineHeight: 20 },
  bullet: { color: UniLifeTheme.swatches.hex_39483f, fontSize: 13, lineHeight: 20, marginTop: 3 },
  placeholder: { color: UniLifeTheme.swatches.hex_87928a, fontSize: 12, fontStyle: "italic" },
  exportButton: { minHeight: 44, backgroundColor: UniLifeTheme.swatches.hex_eaf0eb, borderRadius: 11, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 19 },
  exportText: { color: UniLifeTheme.swatches.hex_324f40, fontWeight: "700", fontSize: 13 },
});
