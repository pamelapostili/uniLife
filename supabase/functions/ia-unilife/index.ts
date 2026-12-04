// Edge Function: funciones de IA de la pantalla de Inicio, con Google Gemini (nivel gratuito).
//   - "tip":          consejo del día según tus intereses
//   - "conexiones":   por qué conectar con cada persona sugerida
//   - "rompehielos":  primeros mensajes para hablarle a alguien
//
// Requiere el secreto GEMINI_API_KEY en Supabase (Edge Functions → Secrets).
// Clave gratis en https://aistudio.google.com → Get API key

// Si un modelo está saturado (429/5xx) se intenta con el siguiente.
const aiRuntime = (globalThis as typeof globalThis & {
  Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (request: Request) => Response | Promise<Response>): void;
  };
}).Deno;
const MODELOS = [aiRuntime.env.get("GEMINI_MODEL_TEXTO") ?? "gemini-3.5-flash-lite", "gemini-flash-lite-latest", "gemini-2.5-flash-lite"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ESTILO = `Eres la IA de UniLife, una app para estudiantes universitarios en México.
Escribe en español de México, cercano y juvenil pero respetuoso. Puedes usar 1 emoji como máximo.
Nunca inventes datos sobre las personas: usa solo lo que se te da (nombre, intereses, bio).`;

type Persona = { id?: string; nombre: string; intereses: string[]; bio?: string | null };

async function gemini(prompt: string, schema: Record<string, unknown>) {
  const peticion = JSON.stringify({
        systemInstruction: { parts: [{ text: ESTILO }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          responseJsonSchema: schema,
          temperature: 0.9,
        },
      });

  let res!: Response;
  for (const modelo of MODELOS) {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": aiRuntime.env.get("GEMINI_API_KEY") ?? "" },
      body: peticion,
    });
    if (res.ok || !(res.status === 429 || res.status >= 500)) break;
    console.warn(`Gemini ${modelo} respondió ${res.status}; probando el siguiente modelo`);
  }

  if (!res.ok) {
    const detalle = await res.text();
    console.error(`Gemini ${res.status}:`, detalle);
    if (res.status === 429) throw new HttpError(429, "La IA está ocupada. Intenta en un minuto.");
    if (res.status === 400 || res.status === 403) throw new HttpError(500, "El servicio de IA no está configurado.");
    throw new HttpError(502, "La IA no respondió. Intenta de nuevo.");
  }

  const data = await res.json();
  const texto = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("");
  if (!texto) throw new HttpError(502, "La IA no regresó respuesta.");
  return JSON.parse(texto);
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

function describir(p: Persona) {
  return `${p.nombre} — intereses: ${p.intereses?.join(", ") || "sin especificar"}${p.bio ? ` — bio: "${p.bio}"` : ""}`;
}

aiRuntime.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const body = await req.json();

    if (body.accion === "tip") {
      const intereses: string[] = body.intereses ?? [];
      const res = await gemini(
        `Dale al estudiante un consejo breve y útil para hoy (máximo 25 palabras), sobre estudio, bienestar, ` +
          `organización o vida universitaria. Que se relacione con alguno de sus intereses si es posible.\n` +
          `Intereses: ${intereses.join(", ") || "sin especificar"}.\n` +
          `Toma esta semilla para variar el tema: ${body.semilla ?? ""}.`,
        {
          type: "object",
          properties: {
            emoji: { type: "string", description: "Un solo emoji que represente el consejo." },
            titulo: { type: "string", description: "Título de 2 a 5 palabras." },
            tip: { type: "string" },
          },
          required: ["emoji", "titulo", "tip"],
        }
      );
      return json(res);
    }

    if (body.accion === "conexiones") {
      const yo: Persona = body.yo;
      const personas: Persona[] = (body.personas ?? []).slice(0, 10);
      if (!personas.length) return json({ conexiones: [] });

      const res = await gemini(
        `Yo soy: ${describir(yo)}.\n\n` +
          `Para cada persona, escribe UNA frase corta (máximo 18 palabras) dirigida a mí que diga por qué ` +
          `podríamos conectar o de qué podríamos platicar. Si no tenemos nada en común, sugiere algo que ` +
          `podría aprender de esa persona.\n\nPersonas:\n` +
          personas.map((p) => `- id ${p.id}: ${describir(p)}`).join("\n"),
        {
          type: "object",
          properties: {
            conexiones: {
              type: "array",
              items: {
                type: "object",
                properties: { id: { type: "string" }, razon: { type: "string" } },
                required: ["id", "razon"],
              },
            },
          },
          required: ["conexiones"],
        }
      );
      return json(res);
    }

    if (body.accion === "rompehielos") {
      const yo: Persona = body.yo;
      const persona: Persona = body.persona;
      const res = await gemini(
        `Yo soy: ${describir(yo)}.\nQuiero escribirle por primera vez a: ${describir(persona)}.\n\n` +
          `Propón 3 primeros mensajes distintos (máximo 30 palabras cada uno) para mandarle por chat. ` +
          `Deben sonar naturales, no forzados, mencionar algo de sus intereses o bio y terminar con una pregunta ` +
          `para que sea fácil responder. Uno casual, uno divertido y uno sobre la escuela.`,
        {
          type: "object",
          properties: { mensajes: { type: "array", items: { type: "string" } } },
          required: ["mensajes"],
        }
      );
      return json(res);
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error);
    return json({ error: "Error inesperado de la IA." }, 500);
  }
});
