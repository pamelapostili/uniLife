// Simulador de entrevista de UniLife Empleo.
// Requiere GEMINI_API_KEY como secreto de Supabase Edge Functions.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const interviewRuntime = (globalThis as typeof globalThis & {
  Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (request: Request) => Response | Promise<Response>): void;
  };
}).Deno;
const MODELOS = [interviewRuntime.env.get("GEMINI_MODEL_TEXTO") ?? "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];

function safeText(value: unknown, max = 500) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max) : "";
}

async function askGemini(prompt: string, schema: Record<string, unknown>) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: "Eres entrevistador y orientador profesional para estudiantes en México. Sé respetuoso, constructivo y realista. No juzgues a la persona ni afirmes si merece ser contratada. Evalúa solo las respuestas entregadas." }] },
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema, temperature: 0.5 },
  });
  let response!: Response;
  for (const model of MODELOS) {
    response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": interviewRuntime.env.get("GEMINI_API_KEY") ?? "" },
      body,
    });
    if (response.ok || !(response.status === 429 || response.status >= 500)) break;
  }
  if (!response.ok) throw new Error(`Gemini respondió ${response.status}`);
  const data = await response.json();
  const text = (data.candidates?.[0]?.content?.parts ?? []).map((part: { text?: string }) => part.text ?? "").join("");
  if (!text) throw new Error("Gemini no devolvió texto.");
  return JSON.parse(text);
}

interviewRuntime.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
  if (req.method !== "POST") return json({ error: "Usa una petición POST." }, 405);
  if (!interviewRuntime.env.get("GEMINI_API_KEY")) return json({ error: "Falta configurar la clave de Gemini en el servidor." }, 503);

  try {
    const body = await req.json();
    const action = safeText(body.accion, 20);
    const company = safeText(body.empresa, 120);
    const position = safeText(body.puesto, 120);
    if (!company || !position) return json({ error: "Se requiere empresa y puesto." }, 400);

    if (action === "iniciar") {
      const result = await askGemini(
        `Escribe exactamente cinco preguntas distintas para una entrevista de prácticas, estadía o primer empleo. Empresa: ${company}. Puesto: ${position}. Considera que la persona puede ser estudiante sin experiencia laboral formal; pregunta por proyectos escolares, solución de problemas, colaboración y motivación. No agregues respuestas ni introducción.`,
        { type: "object", properties: { preguntas: { type: "array", items: { type: "string" } } }, required: ["preguntas"] },
      );
      const preguntas = Array.isArray(result.preguntas) ? result.preguntas.slice(0, 5).map((item: unknown) => safeText(item, 400)).filter(Boolean) : [];
      if (preguntas.length !== 5) return json({ error: "La IA no generó cinco preguntas." }, 502);
      return json({ preguntas });
    }

    if (action === "evaluar") {
      const preguntas = Array.isArray(body.preguntas) ? body.preguntas.slice(0, 5).map((item: unknown) => safeText(item, 400)) : [];
      const respuestas = Array.isArray(body.respuestas) ? body.respuestas.slice(0, 5).map((item: unknown) => safeText(item, 1000)) : [];
      if (preguntas.length !== 5 || respuestas.length !== 5 || respuestas.some((item: string) => !item)) {
        return json({ error: "Se necesitan las cinco preguntas y respuestas." }, 400);
      }
      const dialog = preguntas.map((question: string, index: number) => `Pregunta ${index + 1}: ${question}\nRespuesta: ${respuestas[index]}`).join("\n\n");
      const result = await askGemini(
        `Evalúa esta práctica para el puesto ${position} en ${company}. Califica claridad, ejemplos concretos, relación con el puesto y reflexión. La puntuación es solo educativa, no una predicción de contratación. Da de 2 a 3 fortalezas, de 3 a 4 consejos concretos y un resumen de una oración.\n\n${dialog}`,
        {
          type: "object",
          properties: {
            calificacion: { type: "integer", minimum: 0, maximum: 100 },
            fortalezas: { type: "array", items: { type: "string" } },
            consejos: { type: "array", items: { type: "string" } },
            resumen: { type: "string" },
          },
          required: ["calificacion", "fortalezas", "consejos", "resumen"],
        },
      );
      return json({
        calificacion: Math.min(100, Math.max(0, Number(result.calificacion) || 0)),
        fortalezas: Array.isArray(result.fortalezas) ? result.fortalezas.slice(0, 3).map((item: unknown) => safeText(item, 240)) : [],
        consejos: Array.isArray(result.consejos) ? result.consejos.slice(0, 4).map((item: unknown) => safeText(item, 240)) : [],
        resumen: safeText(result.resumen, 500),
      });
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (error) {
    console.error("Error en entrevista-empleo:", error);
    return json({ error: "No se pudo completar la entrevista con IA." }, 502);
  }
});
