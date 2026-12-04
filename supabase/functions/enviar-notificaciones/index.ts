// Envía notificaciones push reales (Web Push para la PWA y Expo Push para el
// celular). La llaman los triggers de la base de datos (sql/notificaciones_push.sql)
// con el encabezado x-webhook-secret; nadie más puede usarla.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const env = (globalThis as typeof globalThis & {
  Deno: {
    env: { get(name: string): string | undefined };
    serve(handler: (request: Request) => Response | Promise<Response>): void;
  };
}).Deno;

type Categoria = "mensajes" | "solicitudes" | "foros" | "seguidores" | "empleo" | "noticias";
type Aviso = { userIds: string[]; tipo: Categoria; titulo: string; cuerpo: string; url: string; tag: string };
type Evento = { table: string; type: "INSERT" | "UPDATE"; record: Record<string, any>; old_record?: Record<string, any> | null };

const SUPABASE_URL = env.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = env.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const WEBHOOK_SECRET = env.env.get("WEBHOOK_SECRET") ?? "";
const VAPID_PUBLIC = env.env.get("VAPID_PUBLIC_KEY") ?? "";
const VAPID_PRIVATE = env.env.get("VAPID_PRIVATE_KEY") ?? "";
const VAPID_SUBJECT = env.env.get("VAPID_SUBJECT") ?? "https://github.com/pamelapostili/uniLife";

const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
if (VAPID_PUBLIC && VAPID_PRIVATE) webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE);

function corto(value: unknown, max = 140) {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

async function nombreDe(userId: string | null | undefined) {
  if (!userId) return "Alguien";
  const { data } = await db.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return corto(data?.full_name, 40) || "Alguien";
}

function igualTexto(a?: string | null, b?: string | null) {
  const norm = (v?: string | null) => (v ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
  return !!a && !!b && norm(a) === norm(b);
}

/** Traduce el cambio en la base de datos a un aviso para ciertas personas. */
async function construirAviso({ table, type, record: r, old_record: old }: Evento): Promise<Aviso | null> {
  switch (table) {
    case "messages": {
      if (type !== "INSERT") return null;
      const { data } = await db.from("chat_participants").select("user_id").eq("chat_id", r.chat_id);
      const userIds = (data ?? []).map((p) => p.user_id).filter((id) => id !== r.sender_id);
      const quien = await nombreDe(r.sender_id);
      const adjunto = r.attachment_type === "image" ? "📷 Foto" : r.attachment_type === "video" ? "🎬 Video" : r.attachment_path ? "📎 Archivo" : "";
      return { userIds, tipo: "mensajes", titulo: quien, cuerpo: corto(r.message) || adjunto || "Te envió un mensaje", url: `/chat/${r.chat_id}`, tag: `chat-${r.chat_id}` };
    }
    case "message_requests": {
      if (type === "INSERT" && r.status === "pending") {
        const quien = await nombreDe(r.sender_id);
        return { userIds: [r.receiver_id], tipo: "solicitudes", titulo: "Nueva solicitud de mensaje", cuerpo: `${quien} quiere conversar contigo.`, url: "/notificaciones", tag: `solicitud-${r.id}` };
      }
      if (type === "UPDATE" && r.status === "accepted" && old?.status !== "accepted") {
        const quien = await nombreDe(r.receiver_id);
        return { userIds: [r.sender_id], tipo: "solicitudes", titulo: "Solicitud aceptada", cuerpo: `${quien} aceptó tu solicitud. ¡Ya pueden chatear!`, url: r.chat_id ? `/chat/${r.chat_id}` : "/chats", tag: `solicitud-${r.id}` };
      }
      return null;
    }
    case "respuestas": {
      const { data: foro } = await db.from("foros").select("user_id, titulo").eq("id", r.foro_id).maybeSingle();
      if (!foro?.user_id || foro.user_id === r.user_id) return null;
      const quien = corto(r.autor, 40) || await nombreDe(r.user_id);
      return { userIds: [foro.user_id], tipo: "foros", titulo: `Nueva respuesta en «${corto(foro.titulo, 50)}»`, cuerpo: `${quien}: ${corto(r.mensaje, 110)}`, url: "/foros", tag: `foro-${r.foro_id}` };
    }
    case "likes_foros": {
      const { data: foro } = await db.from("foros").select("user_id, titulo").eq("id", r.foro_id).maybeSingle();
      if (!foro?.user_id || foro.user_id === r.user_id) return null;
      const quien = await nombreDe(r.user_id);
      return { userIds: [foro.user_id], tipo: "foros", titulo: "A alguien le gustó tu publicación", cuerpo: `${quien} reaccionó a «${corto(foro.titulo, 60)}».`, url: "/foros", tag: `like-${r.foro_id}` };
    }
    case "follows": {
      const quien = await nombreDe(r.follower_id);
      return { userIds: [r.followed_id], tipo: "seguidores", titulo: "Nuevo seguidor", cuerpo: `${quien} empezó a seguirte.`, url: `/usuario/${r.follower_id}`, tag: `follow-${r.follower_id}` };
    }
    case "convenios": {
      if (!r.activo) return null;
      const { data } = await db.from("preferencias_notificaciones").select("user_id, carrera_empleo").not("carrera_empleo", "is", null);
      const userIds = (data ?? []).filter((p) => igualTexto(p.carrera_empleo, r.carrera)).map((p) => p.user_id);
      return { userIds, tipo: "empleo", titulo: `Nuevo convenio para ${corto(r.carrera, 40)}`, cuerpo: `${corto(r.empresa, 50)}: ${corto(r.puesto, 60)} (${r.tipo}, ${r.modalidad}).`, url: "/empleo", tag: `empleo-${corto(r.carrera, 30)}` };
    }
    case "avisos": {
      // Noticias para toda la comunidad: todas las personas registradas.
      const userIds: string[] = [];
      for (let page = 1; page <= 50; page += 1) {
        const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) break;
        userIds.push(...data.users.map((u) => u.id));
        if (data.users.length < 1000) break;
      }
      const etiqueta = r.tipo === "evento" ? "📅 Evento" : r.tipo === "novedad" ? "✨ Novedad" : "📰 Noticia";
      return { userIds: userIds.filter((id) => id !== r.autor), tipo: "noticias", titulo: `${etiqueta}: ${corto(r.titulo, 80)}`, cuerpo: corto(r.cuerpo, 160), url: r.url || "/notificaciones-ajustes", tag: `aviso-${r.id}` };
    }
    default:
      return null;
  }
}

/** Quita a quien desactivó ese tipo de aviso (sin fila = todo activado). */
async function filtrarPorPreferencias(userIds: string[], tipo: Categoria) {
  if (!userIds.length) return [];
  const apagados = new Set<string>();
  for (let i = 0; i < userIds.length; i += 500) {
    const { data } = await db.from("preferencias_notificaciones").select("user_id").in("user_id", userIds.slice(i, i + 500)).eq(tipo, false);
    (data ?? []).forEach((row) => apagados.add(row.user_id));
  }
  return userIds.filter((id) => !apagados.has(id));
}

async function enviar(aviso: Aviso) {
  const destinatarios = await filtrarPorPreferencias([...new Set(aviso.userIds)], aviso.tipo);
  if (!destinatarios.length) return { destinatarios: 0, web: 0, expo: 0 };

  // Historial dentro de la app.
  for (let i = 0; i < destinatarios.length; i += 500) {
    await db.from("notificaciones").insert(destinatarios.slice(i, i + 500).map((user_id) => ({
      user_id, tipo: aviso.tipo, titulo: aviso.titulo, cuerpo: aviso.cuerpo, url: aviso.url,
    })));
  }

  const dispositivos: { id: string; plataforma: string; token: string; suscripcion: any }[] = [];
  for (let i = 0; i < destinatarios.length; i += 500) {
    const { data } = await db.from("push_dispositivos").select("id, plataforma, token, suscripcion").in("user_id", destinatarios.slice(i, i + 500));
    dispositivos.push(...(data ?? []));
  }

  const caducados: string[] = [];
  let web = 0;
  let expo = 0;
  const payload = JSON.stringify({ title: aviso.titulo, body: aviso.cuerpo, url: aviso.url, tag: aviso.tag });

  // Web Push (navegador / PWA instalada).
  if (VAPID_PUBLIC && VAPID_PRIVATE) {
    await Promise.all(dispositivos.filter((d) => d.plataforma === "web" && d.suscripcion).map(async (d) => {
      try {
        await webpush.sendNotification(d.suscripcion, payload, { TTL: 60 * 60 * 24, urgency: aviso.tipo === "mensajes" ? "high" : "normal", topic: aviso.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || undefined });
        web += 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) caducados.push(d.id);
        else console.warn("web push", status, (error as Error).message);
      }
    }));
  }

  // Expo Push (app de celular).
  const expoDevices = dispositivos.filter((d) => d.plataforma === "expo");
  for (let i = 0; i < expoDevices.length; i += 100) {
    const lote = expoDevices.slice(i, i + 100);
    try {
      const res = await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(lote.map((d) => ({
          to: d.token, title: aviso.titulo, body: aviso.cuerpo, sound: "default", priority: "high",
          channelId: "default", data: { url: aviso.url, tipo: aviso.tipo },
        }))),
      });
      const json = await res.json().catch(() => ({}));
      (json.data ?? []).forEach((ticket: { status: string; details?: { error?: string } }, index: number) => {
        if (ticket.status === "ok") expo += 1;
        else if (ticket.details?.error === "DeviceNotRegistered") caducados.push(lote[index].id);
      });
    } catch (error) {
      console.warn("expo push", (error as Error).message);
    }
  }

  if (caducados.length) await db.from("push_dispositivos").delete().in("id", caducados);
  return { destinatarios: destinatarios.length, web, expo };
}

env.serve(async (req) => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) return json({ error: "No autorizado" }, 401);

  try {
    const evento = await req.json() as Evento;
    const aviso = await construirAviso(evento);
    if (!aviso || !aviso.userIds.length) return json({ ok: true, enviado: false });
    const resultado = await enviar(aviso);
    return json({ ok: true, ...resultado });
  } catch (error) {
    console.error("enviar-notificaciones", (error as Error).message);
    return json({ error: "No se pudo enviar la notificación." }, 500);
  }
});
