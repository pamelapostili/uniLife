import { UniLifeTheme } from "@/constants/theme";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { supabase } from "../lib/supabase";

type Message = { speaker: "entrevistador" | "tú"; text: string };
type Evaluation = { calificacion: number; fortalezas: string[]; consejos: string[]; resumen: string };

function localQuestions(company: string, job: string) {
  return [
    `Cuéntame brevemente quién eres y por qué te interesa el puesto de ${job} en ${company}.`,
    `Háblame de un proyecto escolar donde hayas usado conocimientos relacionados con ${job}. ¿Qué hiciste tú?`,
    `Si te asignaran una tarea nueva de ${job} y no supieras cómo empezar, ¿qué pasos seguirías?`,
    `Cuéntame de una ocasión en que colaboraste con otras personas para terminar un trabajo o proyecto.`,
    `¿Qué te gustaría aprender en ${company} y qué aportarías durante tus primeros meses?`,
  ];
}

function localEvaluation(answers: string[]): Evaluation {
  const wordCounts = answers.map((answer) => answer.trim().split(/\s+/).filter(Boolean).length);
  const average = wordCounts.reduce((sum, count) => sum + count, 0) / Math.max(wordCounts.length, 1);
  const score = Math.min(95, Math.max(35, Math.round(35 + average * 1.4)));
  const consejos = average < 18
    ? ["Agrega un ejemplo concreto de tus proyectos o clases.", "Explica qué hiciste tú y cuál fue el resultado.", "Practica respuestas de 3 a 5 oraciones."]
    : ["Incluye resultados concretos cuando hables de tus proyectos.", "Conecta tus habilidades con las tareas del puesto.", "Cierra tus respuestas con lo que aprendiste."];
  return {
    calificacion: score,
    fortalezas: ["Completaste las cinco preguntas.", average >= 18 ? "Tus respuestas incluyen contexto para conversar." : "Diste el primer paso para practicar."],
    consejos,
    resumen: "Esta calificación es una guía automática de práctica basada en la extensión de tus respuestas; no evalúa tu capacidad profesional.",
  };
}

export default function EmpleoEntrevistaScreen() {
  const params = useLocalSearchParams<{ empresa?: string; puesto?: string }>();
  const router = useRouter();
  const company = Array.isArray(params.empresa) ? params.empresa[0] : params.empresa || "Empresa seleccionada";
  const job = Array.isArray(params.puesto) ? params.puesto[0] : params.puesto || "Puesto de prácticas";
  const [phase, setPhase] = useState<"inicio" | "preguntas" | "evaluando" | "final">("inicio");
  const [questions, setQuestions] = useState<string[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [answer, setAnswer] = useState("");
  const [index, setIndex] = useState(0);
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [isLocal, setIsLocal] = useState(false);
  const [notice, setNotice] = useState("");

  const progress = useMemo(() => `${Math.min(index + 1, 5)} de 5 preguntas`, [index]);

  async function startInterview() {
    setNotice("");
    setPhase("evaluando");
    let questionsForInterview: string[] = [];
    try {
      const { data, error } = await supabase.functions.invoke("entrevista-empleo", {
        body: { accion: "iniciar", empresa: company, puesto: job },
      });
      if (!error && Array.isArray(data?.preguntas) && data.preguntas.length === 5) {
        questionsForInterview = data.preguntas.map(String);
      }
    } catch {
      // Si no hay proyecto backend o conexión, se usan preguntas locales.
    }
    const local = questionsForInterview.length === 0;
    if (local) questionsForInterview = localQuestions(company, job);
    setIsLocal(local);
    setQuestions(questionsForInterview);
    setAnswers([]);
    setIndex(0);
    setEvaluation(null);
    setMessages([{ speaker: "entrevistador", text: questionsForInterview[0] }]);
    setPhase("preguntas");
  }

  async function submitAnswer() {
    const clean = answer.trim();
    if (!clean || phase !== "preguntas") return;
    const updatedAnswers = [...answers, clean];
    const updatedMessages: Message[] = [...messages, { speaker: "tú", text: clean }];
    setAnswers(updatedAnswers);
    setAnswer("");

    if (index < 4) {
      const nextIndex = index + 1;
      updatedMessages.push({ speaker: "entrevistador", text: questions[nextIndex] });
      setMessages(updatedMessages);
      setIndex(nextIndex);
      return;
    }

    setMessages(updatedMessages);
    setPhase("evaluando");
    let result: Evaluation | null = null;
    try {
      const { data, error } = await supabase.functions.invoke("entrevista-empleo", {
        body: { accion: "evaluar", empresa: company, puesto: job, preguntas: questions, respuestas: updatedAnswers },
      });
      if (!error && data && Number.isFinite(Number(data.calificacion))) {
        result = {
          calificacion: Math.min(100, Math.max(0, Math.round(Number(data.calificacion)))),
          fortalezas: Array.isArray(data.fortalezas) ? data.fortalezas.map(String) : [],
          consejos: Array.isArray(data.consejos) ? data.consejos.map(String) : [],
          resumen: String(data.resumen ?? "Revisa tus respuestas y sigue practicando."),
        };
      }
    } catch {
      // Fallback de práctica local cuando Gemini no está disponible.
    }
    if (!result) {
      result = localEvaluation(updatedAnswers);
      setIsLocal(true);
    }
    setEvaluation(result);
    setPhase("final");
  }

  function restart() {
    setPhase("inicio");
    setMessages([]);
    setQuestions([]);
    setAnswers([]);
    setEvaluation(null);
    setAnswer("");
    setIndex(0);
    setNotice("");
  }

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <TouchableOpacity style={styles.back} onPress={() => router.back()}><Ionicons name="arrow-back" size={18} color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.backText}>Regresar a ofertas</Text></TouchableOpacity>
        <View style={styles.headingRow}>
          <View style={styles.icon}><Ionicons name="chatbubbles-outline" size={22} color={UniLifeTheme.swatches.hex_324f40} /></View>
          <View style={{ flex: 1 }}><Text style={styles.title}>Simulador de entrevista</Text><Text style={styles.subtitle}>{company} · {job}</Text></View>
        </View>

        {phase === "inicio" && (
          <View style={styles.introCard}>
            <Text style={styles.introTitle}>Practica antes de postularte</Text>
            <Text style={styles.body}>El entrevistador hará cinco preguntas relacionadas con esta empresa y el puesto. Al final recibirás una guía para mejorar.</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={startInterview}><Ionicons name="play" size={17} color={UniLifeTheme.swatches.hex_fff} /><Text style={styles.primaryText}>Comenzar entrevista</Text></TouchableOpacity>
          </View>
        )}

        {(phase === "preguntas" || phase === "evaluando" || phase === "final") && (
          <View style={styles.chatCard}>
            <View style={styles.chatHeader}>
              <View><Text style={styles.chatTitle}>Entrevista para {job}</Text><Text style={styles.chatSubtitle}>{phase !== "final" ? progress : "Entrevista terminada"}</Text></View>
              {isLocal && <View style={styles.demoBadge}><Text style={styles.demoText}>Demo local</Text></View>}
            </View>
            {messages.map((message, messageIndex) => (
              <View key={`${message.speaker}-${messageIndex}`} style={[styles.message, message.speaker === "tú" ? styles.myMessage : styles.interviewerMessage]}>
                <Text style={styles.speaker}>{message.speaker === "tú" ? "Tú" : "Entrevistador"}</Text>
                <Text style={styles.messageText}>{message.text}</Text>
              </View>
            ))}
            {phase === "preguntas" && (
              <View style={styles.answerBox}>
                <TextInput value={answer} onChangeText={setAnswer} placeholder="Escribe tu respuesta…" placeholderTextColor={UniLifeTheme.swatches.hex_89938c} style={styles.input} multiline />
                <TouchableOpacity style={[styles.sendButton, !answer.trim() && styles.disabled]} disabled={!answer.trim()} onPress={submitAnswer}>
                  <Ionicons name="send" size={17} color={UniLifeTheme.swatches.hex_fff} />
                </TouchableOpacity>
              </View>
            )}
            {phase === "evaluando" && <View style={styles.loading}><ActivityIndicator color={UniLifeTheme.swatches.hex_324f40} /><Text style={styles.body}>Preparando la siguiente pregunta o tu evaluación…</Text></View>}
          </View>
        )}

        {phase === "final" && evaluation && (
          <View style={styles.resultCard}>
            <Text style={styles.resultTitle}>Tu evaluación</Text>
            <View style={styles.scoreCircle}><Text style={styles.score}>{evaluation.calificacion}</Text><Text style={styles.scoreOutOf}>/ 100</Text></View>
            <Text style={styles.disclaimer}>{evaluation.resumen}</Text>
            <Text style={styles.sectionTitle}>Fortalezas</Text>
            {evaluation.fortalezas.map((item, i) => <Text key={`f-${i}`} style={styles.tip}>• {item}</Text>)}
            <Text style={styles.sectionTitle}>Consejos para mejorar</Text>
            {evaluation.consejos.map((item, i) => <Text key={`c-${i}`} style={styles.tip}>• {item}</Text>)}
            {isLocal && <Text style={styles.localNote}>Esta evaluación de demostración se calculó en el dispositivo; no fue generada por Gemini.</Text>}
            <TouchableOpacity style={styles.primaryButton} onPress={restart}><Ionicons name="refresh" size={17} color={UniLifeTheme.swatches.hex_fff} /><Text style={styles.primaryText}>Practicar otra vez</Text></TouchableOpacity>
          </View>
        )}
        {!!notice && <Text style={styles.notice}>{notice}</Text>}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: UniLifeTheme.light.background },
  content: { width: "100%", maxWidth: 780, alignSelf: "center", padding: 17, paddingBottom: 35 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", marginBottom: 13 },
  backText: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "700" },
  headingRow: { flexDirection: "row", alignItems: "center", marginBottom: 16 },
  icon: { width: 44, height: 44, borderRadius: 14, backgroundColor: UniLifeTheme.swatches.hex_dce7e1, alignItems: "center", justifyContent: "center", marginRight: 12 },
  title: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 22, fontWeight: "800" },
  subtitle: { color: UniLifeTheme.swatches.hex_68766d, fontSize: 12, marginTop: 3 },
  introCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 19, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e1e8e2 },
  introTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 17, fontWeight: "800", marginBottom: 8 },
  body: { color: UniLifeTheme.swatches.hex_536158, fontSize: 13, lineHeight: 20 },
  primaryButton: { minHeight: 45, borderRadius: 12, backgroundColor: UniLifeTheme.swatches.hex_324f40, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 16 },
  primaryText: { color: UniLifeTheme.swatches.hex_fff, fontSize: 13, fontWeight: "800" },
  chatCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 15, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_e1e8e2 },
  chatHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: UniLifeTheme.swatches.hex_e8ece8, paddingBottom: 12, marginBottom: 13 },
  chatTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 15, fontWeight: "800" },
  chatSubtitle: { color: UniLifeTheme.swatches.hex_78847c, fontSize: 11, marginTop: 3 },
  demoBadge: { backgroundColor: UniLifeTheme.swatches.hex_fff1d6, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 5 },
  demoText: { color: UniLifeTheme.swatches.hex_805d20, fontSize: 10, fontWeight: "800" },
  message: { borderRadius: 13, padding: 11, marginBottom: 9, maxWidth: "88%" },
  interviewerMessage: { alignSelf: "flex-start", backgroundColor: UniLifeTheme.swatches.hex_edf2ee },
  myMessage: { alignSelf: "flex-end", backgroundColor: UniLifeTheme.swatches.hex_dde9e0 },
  speaker: { color: UniLifeTheme.swatches.hex_627168, fontSize: 10, fontWeight: "800", marginBottom: 4 },
  messageText: { color: UniLifeTheme.swatches.hex_27392e, fontSize: 13, lineHeight: 19 },
  answerBox: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 7 },
  input: { flex: 1, minHeight: 45, maxHeight: 130, borderRadius: 12, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_d8e1da, backgroundColor: UniLifeTheme.swatches.hex_fbfcfa, paddingHorizontal: 11, paddingVertical: 10, color: UniLifeTheme.swatches.hex_27392e, fontSize: 13, textAlignVertical: "top", outlineStyle: "none" as any },
  sendButton: { width: 43, height: 43, borderRadius: 13, backgroundColor: UniLifeTheme.swatches.hex_324f40, alignItems: "center", justifyContent: "center" },
  disabled: { opacity: 0.4 },
  loading: { padding: 18, alignItems: "center", gap: 9 },
  resultCard: { backgroundColor: UniLifeTheme.swatches.hex_fff, borderRadius: 17, padding: 18, marginTop: 14, borderWidth: 1, borderColor: UniLifeTheme.swatches.hex_dde6df },
  resultTitle: { color: UniLifeTheme.swatches.hex_24372d, fontSize: 18, fontWeight: "800", textAlign: "center" },
  scoreCircle: { width: 100, height: 100, borderRadius: 50, backgroundColor: UniLifeTheme.swatches.hex_e8f0ea, alignSelf: "center", alignItems: "center", justifyContent: "center", marginTop: 13, marginBottom: 10 },
  score: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 34, fontWeight: "900" },
  scoreOutOf: { color: UniLifeTheme.swatches.hex_68766d, fontSize: 11, marginTop: -3 },
  disclaimer: { color: UniLifeTheme.swatches.hex_68766d, textAlign: "center", fontSize: 11, lineHeight: 16 },
  sectionTitle: { color: UniLifeTheme.swatches.hex_324f40, fontSize: 13, fontWeight: "800", marginTop: 15, marginBottom: 5 },
  tip: { color: UniLifeTheme.swatches.hex_46564b, fontSize: 13, lineHeight: 20, marginTop: 4 },
  localNote: { color: UniLifeTheme.swatches.hex_805d20, backgroundColor: UniLifeTheme.swatches.hex_fff5e2, padding: 9, borderRadius: 9, fontSize: 11, lineHeight: 16, marginTop: 13 },
  notice: { color: UniLifeTheme.swatches.hex_805d20, marginTop: 10, fontSize: 12 },
});
