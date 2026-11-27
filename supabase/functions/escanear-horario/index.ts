// Edge Function: recibe la foto/captura de un horario escolar y regresa las clases
// en JSON usando la API de Claude (visión + salida estructurada).
//
// Requiere el secreto ANTHROPIC_API_KEY en Supabase:
//   Dashboard → Edge Functions → Secrets → ANTHROPIC_API_KEY
import Anthropic from "npm:@anthropic-ai/sdk@^1.6.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;
type MediaType = (typeof MEDIA_TYPES)[number];

const SCHEMA = {
  type: "object",
  properties: {
    es_horario: {
      type: "boolean",
      description: "true si la imagen realmente muestra un horario de clases legible.",
    },
    aviso: {
      type: "string",
      description:
        "Nota corta en español para el estudiante si algo no se pudo leer bien o la imagen no es un horario. Vacío si todo está bien.",
    },
    clases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          materia: { type: "string" },
          profesor: { type: "string", description: "Vacío si no aparece." },
          salon: { type: "string", description: "Salón, aula, edificio o laboratorio. Vacío si no aparece." },
          dia: {
            type: "integer",
            enum: [1, 2, 3, 4, 5, 6, 7],
            description: "1 = lunes, 2 = martes, ... 6 = sábado, 7 = domingo.",
          },
          hora_inicio: { type: "string", description: "Formato 24 h HH:MM, por ejemplo 07:00 o 14:30." },
          hora_fin: { type: "string", description: "Formato 24 h HH:MM." },
        },
        required: ["materia", "profesor", "salon", "dia", "hora_inicio", "hora_fin"],
        additionalProperties: false,
      },
    },
  },
  required: ["es_horario", "aviso", "clases"],
  additionalProperties: false,
};

const SYSTEM_PROMPT = `Extraes horarios escolares de imágenes para una app de estudiantes universitarios en México.
La imagen puede ser una foto de un horario impreso, una captura del portal escolar o una tabla escrita a mano.

Reglas:
- Crea una entrada por cada bloque de clase en cada día. Si una materia se repite en varios días, crea una entrada por día.
- Si una clase ocupa varios bloques seguidos el mismo día, júntalos en una sola entrada con la hora de inicio del primero y la de fin del último.
- Usa formato de 24 horas (HH:MM). Si el horario usa a.m./p.m., conviértelo.
- Si solo aparece la hora de inicio, calcula la de fin con la duración de los demás bloques del horario.
- Escribe los nombres de materias como aparecen, corrigiendo solo MAYÚSCULAS sostenidas a formato de título.
- No inventes profesores ni salones: deja el campo vacío si no aparecen.
- Ignora recesos, horas libres y celdas vacías.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  try {
    const { image, mediaType } = await req.json();

    if (typeof image !== "string" || !image) {
      return json({ error: "Falta la imagen del horario." }, 400);
    }
    const type: MediaType = MEDIA_TYPES.includes(mediaType) ? mediaType : "image/jpeg";

    const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

    const response = await client.beta.messages.create({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: SYSTEM_PROMPT,
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: type, data: image } },
            { type: "text", text: "Extrae todas las clases de este horario." },
          ],
        },
      ],
    } as any);

    if (response.stop_reason === "refusal") {
      return json({ error: "La IA no pudo procesar esta imagen. Intenta con otra foto." }, 422);
    }

    const textBlock = response.content.find((b: any) => b.type === "text") as any;
    if (!textBlock?.text) {
      return json({ error: "La IA no regresó un horario. Intenta con una foto más clara." }, 502);
    }

    return json(JSON.parse(textBlock.text));
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      console.error("ANTHROPIC_API_KEY inválida o faltante");
      return json({ error: "El servicio de IA no está configurado." }, 500);
    }
    if (error instanceof Anthropic.RateLimitError) {
      return json({ error: "Demasiadas solicitudes. Intenta de nuevo en un momento." }, 429);
    }
    if (error instanceof Anthropic.BadRequestError) {
      console.error("Bad request:", error.message);
      return json({ error: "La imagen no es válida o es demasiado grande." }, 400);
    }
    if (error instanceof Anthropic.APIError) {
      console.error(`API error ${error.status}:`, error.message);
      return json({ error: "El servicio de IA falló. Intenta de nuevo." }, 502);
    }
    console.error(error);
    return json({ error: "Error inesperado al leer el horario." }, 500);
  }
});
