// CV profesional con Gemini. La clave GEMINI_API_KEY vive solo en secretos
// de Edge Functions y nunca se descarga al navegador.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const cvRuntime = (globalThis as typeof globalThis & {
  Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (request: Request) => Response | Promise<Response>): void;
  };
}).Deno;
const MODELOS = [cvRuntime.env.get("GEMINI_MODEL_TEXTO") ?? "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];

function texto(value: unknown, max: number) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max) : "";
}

function lista(value: unknown, maxItems = 10) {
  return Array.isArray(value)
    ? value.slice(0, maxItems).map((item) => texto(item, 240)).filter(Boolean)
    : [];
}

cvRuntime.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });

  if (req.method !== "POST") return json({ error: "Usa una petición POST." }, 405);
  const apiKey = cvRuntime.env.get("GEMINI_API_KEY");
  if (!apiKey) return json({ error: "Falta configurar GEMINI_API_KEY en los secretos del servidor." }, 503);

  try {
    const body = await req.json();
    const perfil = {
      nombre: texto(body.nombre, 100),
      carrera: texto(body.carrera, 120),
      correo: texto(body.correo, 160),
      intereses: lista(body.intereses, 8),
      proyectos: lista(body.proyectos, 8),
      habilidades: lista(body.habilidades, 12),
    };
    if (!perfil.nombre || !perfil.carrera) return json({ error: "El nombre y la carrera son obligatorios." }, 400);

    const prompt = `Redacta una propuesta breve de CV para una persona estudiante de México, en español profesional y claro. Usa únicamente la información entregada; no inventes experiencia, estudios, logros, certificaciones ni datos de contacto. Si falta información, no la agregues. El resumen debe ocupar 2 o 3 oraciones y hablar de potencial y objetivos. Conserva los nombres de proyectos y habilidades como los escribió la persona.\n\nDatos: ${JSON.stringify(perfil)}`;
    const requestBody = JSON.stringify({
      systemInstruction: { parts: [{ text: "Eres una asistente de orientación profesional para estudiantes. Evita exageraciones y afirmaciones no respaldadas por los datos." }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: {
            resumen: { type: "string" },
            habilidades: { type: "array", items: { type: "string" } },
            proyectos: { type: "array", items: { type: "string" } },
          },
          required: ["resumen", "habilidades", "proyectos"],
        },
        temperature: 0.45,
      },
    });

    let response!: Response;
    for (const model of MODELOS) {
      response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: requestBody,
      });
      if (response.ok || !(response.status === 429 || response.status >= 500)) break;
    }
    if (!response.ok) {
      console.error("Gemini CV respondió", response.status);
      return json({ error: response.status === 429 ? "La IA está ocupada. Intenta en un minuto." : "No se pudo generar el CV con IA." }, 502);
    }
    const data = await response.json();
    const generated = (data.candidates?.[0]?.content?.parts ?? []).map((part: { text?: string }) => part.text ?? "").join("");
    if (!generated) return json({ error: "La IA no devolvió una propuesta." }, 502);
    const result = JSON.parse(generated);
    return json({
      resumen: texto(result.resumen, 700),
      habilidades: lista(result.habilidades, 12),
      proyectos: lista(result.proyectos, 8),
    });
  } catch (error) {
    console.error("Error en cv-empleo:", error);
    return json({ error: "No se pudo procesar la información del CV." }, 500);
  }
});
