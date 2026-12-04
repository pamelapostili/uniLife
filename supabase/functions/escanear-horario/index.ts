// Edge Function: recibe una foto, captura o PDF de un horario escolar y regresa las clases
// en JSON usando Google Gemini (visión + salida estructurada, nivel gratuito).
//
// Requiere el secreto GEMINI_API_KEY en Supabase (Edge Functions → Secrets).
// Clave gratis en https://aistudio.google.com → Get API key
// Opcional: GEMINI_MODEL_IMAGEN para cambiar el modelo principal.

// Si un modelo está saturado (429/5xx) se intenta con el siguiente.
const scanRuntime = (globalThis as typeof globalThis & {
  Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (request: Request) => Response | Promise<Response>): void;
  };
}).Deno;
const MODELOS = [scanRuntime.env.get("GEMINI_MODEL_IMAGEN") ?? "gemini-3.5-flash", "gemini-flash-latest", "gemini-2.5-flash"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MEDIA_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf"];
// Mantiene la carga total bajo el límite del servicio; la app limita los PDF a 4 MB.
const MAX_BASE64 = 5_800_000;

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
          grado: { type: "string", description: "Número que precede la letra en el valor rotulado GRUPO, por ejemplo 10 en 10 D. No lo infieras del cuatrimestre. Vacío si no se distingue." },
          grupo: { type: "string", description: "Letra/sección del valor rotulado GRUPO, por ejemplo D en 10 D; si no se puede separar con certeza, conserva el valor completo, como 10 D." },
          tutor: { type: "string", description: "Nombre que aparece junto al rótulo TUTOR DE GRUPO. No confundir con el profesor de la materia. Vacío si no aparece." },
          profesor: { type: "string", description: "Vacío si no aparece." },
          salon: { type: "string", description: "Salón, aula, edificio o laboratorio. Vacío si no aparece." },
          dia: {
            type: "integer",
            minimum: 1,
            maximum: 7,
            description: "1 = lunes, 2 = martes, ... 6 = sábado, 7 = domingo.",
          },
          hora_inicio: { type: "string", description: "Formato 24 h HH:MM, por ejemplo 07:00 o 14:30." },
          hora_fin: { type: "string", description: "Formato 24 h HH:MM." },
        },
        required: ["materia", "grado", "grupo", "tutor", "profesor", "salon", "dia", "hora_inicio", "hora_fin"],
      },
    },
  },
  required: ["es_horario", "aviso", "clases"],
};

const SYSTEM_PROMPT = `Extraes horarios escolares de imágenes o documentos PDF para una app de estudiantes universitarios en México.
El archivo puede ser una foto de un horario impreso, una captura del portal escolar, un PDF o una tabla escrita a mano.

Reglas:
- Crea una entrada por cada bloque de clase en cada día. Si una materia se repite en varios días, crea una entrada por día.
- Si una clase ocupa varios bloques seguidos el mismo día, júntalos en una sola entrada con la hora de inicio del primero y la de fin del último.
- Usa formato de 24 horas (HH:MM). Si el horario usa a.m./p.m., conviértelo.
- Si solo aparece la hora de inicio, calcula la de fin con la duración de los demás bloques del horario.
- Escribe los nombres de materias como aparecen, corrigiendo solo MAYÚSCULAS sostenidas a formato de título.
- Busca primero los rótulos "GRUPO" y "TUTOR DE GRUPO". El valor del grupo y el tutor aplican a todas las filas de materias; repítelos en cada clase. Si el valor junto a GRUPO combina número y letra, como "10 D", guarda grado "10" y grupo "D". No infieras el grado desde "CUATRIMESTRE" ni "PERIODO". Si no se puede separar con certeza, conserva "10 D" completo en grupo y deja grado vacío. El nombre junto a TUTOR DE GRUPO va en tutor; el profesor de cada fila va en profesor.
- No inventes profesores ni salones: deja el campo vacío si no aparecen.
- Ignora recesos, horas libres y celdas vacías.
- Si la imagen no es un horario, regresa es_horario = false, clases vacío y explica en aviso.`;

scanRuntime.serve(async (req) => {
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
      return json({ error: "Falta el archivo del horario." }, 400);
    }
    if (image.length > MAX_BASE64) {
      return json({ error: "El archivo es demasiado grande. Elige un PDF de menos de 4 MB o una captura más pequeña." }, 400);
    }
    const type = MEDIA_TYPES.includes(mediaType) ? mediaType : "image/jpeg";

    const apiKey = scanRuntime.env.get("GEMINI_API_KEY");
    if (!apiKey) {
      console.error("Falta el secreto GEMINI_API_KEY");
      return json({ error: "El servicio de IA no está configurado." }, 500);
    }

    const peticion = JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: type, data: image } },
                { text: "Extrae todas las clases de este horario." },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema: SCHEMA,
            temperature: 0.1,
          },
        });

    let res!: Response;
    for (const modelo of MODELOS) {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: peticion,
      });
      if (res.ok || !(res.status === 429 || res.status >= 500)) break;
      console.warn(`Gemini ${modelo} respondió ${res.status}; probando el siguiente modelo`);
    }

    if (!res.ok) {
      console.error(`Gemini ${res.status}:`, await res.text());
      if (res.status === 429) return json({ error: "Demasiadas solicitudes. Intenta de nuevo en un momento." }, 429);
      if (res.status === 400) return json({ error: "El archivo no es válido. Intenta con otro PDF o una foto diferente." }, 400);
      if (res.status === 403) return json({ error: "El servicio de IA no está configurado." }, 500);
      return json({ error: "El servicio de IA falló. Intenta de nuevo." }, 502);
    }

    const data = await res.json();
    const texto = (data.candidates?.[0]?.content?.parts ?? [])
      .map((p: { text?: string }) => p.text ?? "")
      .join("");

    if (!texto) {
      const bloqueado = data.promptFeedback?.blockReason || data.candidates?.[0]?.finishReason === "SAFETY";
      return json(
        { error: bloqueado ? "La IA no pudo procesar esta imagen. Intenta con otra foto." : "La IA no regresó un horario. Intenta con una foto más clara." },
        bloqueado ? 422 : 502
      );
    }

    return json(JSON.parse(texto));
  } catch (error) {
    console.error(error);
    return json({ error: "Error inesperado al leer el horario." }, 500);
  }
});
