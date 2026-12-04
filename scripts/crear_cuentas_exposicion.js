// Crea de forma repetible una cuenta demo con contenido y una cuenta vacía.
// Requiere claves administrativas sólo en .env; nunca pongas la service role en la app.
require("dotenv").config();
const { createClient } = require("@supabase/supabase-js");
const { createHash } = require("node:crypto");

const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY;
const required = ["DEMO_EMAIL", "DEMO_PASSWORD", "EMPTY_EMAIL", "EMPTY_PASSWORD"];
const missing = required.filter((key) => !process.env[key]);
if (!url || !serviceKey || missing.length) {
  console.error("Faltan variables para crear las cuentas. Revisa .env:");
  if (!url) console.error("- SUPABASE_URL (o EXPO_PUBLIC_SUPABASE_URL)");
  if (!serviceKey) console.error("- SUPABASE_SERVICE_ROLE_KEY (o SUPABASE_SECRET_KEY)");
  missing.forEach((key) => console.error(`- ${key}`));
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const demoClasses = [
  { materia: "Programación web", profesor: "Mtra. Laura Méndez", salon: "A-204", dia: 1, hora_inicio: "09:00", hora_fin: "11:00", color: "#dcebdd" },
  { materia: "Bases de datos", profesor: "Mtro. Carlos Ruiz", salon: "B-101", dia: 2, hora_inicio: "11:00", hora_fin: "13:00", color: "#e4e1f5" },
  { materia: "Aplicaciones móviles", profesor: "Dra. Elena Soto", salon: "Lab. 3", dia: 3, hora_inicio: "08:00", hora_fin: "10:00", color: "#f7e8c9" },
  { materia: "Experiencia de usuario", profesor: "Mtra. Ana León", salon: "C-102", dia: 4, hora_inicio: "12:00", hora_fin: "14:00", color: "#dceaf0" },
];

async function findUserByEmail(email) {
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found) return found;
    if (data.users.length < 1000) return null;
  }
  throw new Error("Se alcanzó el límite de búsqueda de usuarios (20,000).");
}

async function ensureUser({ email, password, fullName }) {
  let user = await findUserByEmail(email);
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: fullName },
    });
    if (error) throw error;
    user = data.user;
  }
  return user;
}

function stableId(userId, label) {
  const hex = createHash("sha256").update(`${userId}:${label}`).digest("hex").slice(0, 32).split("");
  hex[12] = "5";
  hex[16] = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  const value = hex.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
}

async function seedDemo(user) {
  const profile = await supabase.from("profiles").upsert({
    id: user.id,
    full_name: "Daniela Vega · Cuenta demo",
    avatar_url: `https://api.dicebear.com/6.x/initials/svg?seed=${encodeURIComponent("Daniela Vega")}`,
    bio: "Estudiante de Desarrollo de Software. Me interesan el desarrollo web, la tecnología educativa y el diseño de productos útiles. Busco prácticas para aprender en equipo.",
    interests: ["Tecnología", "Diseño", "Música", "Café", "Lectura"],
  }, { onConflict: "id" });
  if (profile.error) throw profile.error;

  const classes = demoClasses.map((item) => ({ id: stableId(user.id, `clase:${item.materia}`), user_id: user.id, ...item }));
  const schedule = await supabase.from("horario_clases").upsert(classes, { onConflict: "id" });
  if (schedule.error) throw new Error(`Perfil listo; no se pudo llenar horario_clases: ${schedule.error.message}`);

  const { data: offers, error: offersError } = await supabase.from("convenios")
    .select("id,empresa,carrera,es_demo").eq("activo", true).eq("es_demo", true)
    .in("carrera", ["Desarrollo de Software", "Ciencia de Datos", "Diseño Gráfico"]).limit(3);
  if (offersError) {
    console.warn(`Perfil y horario listos. Se omiten favoritos/postulaciones (convenios aún no disponibles): ${offersError.message}`);
    return;
  }
  if (!offers?.length) {
    console.warn("Perfil y horario listos. Importa los convenios demo para que aparezcan favoritos y postulaciones.");
    return;
  }
  const favoriteOffers = offers.slice(0, 2);
  const interestedOffer = offers[0];
  const favorites = await supabase.from("favoritos").upsert(
    favoriteOffers.map((offer) => ({ user_id: user.id, convenio_id: offer.id })),
    { onConflict: "user_id,convenio_id", ignoreDuplicates: true }
  );
  if (favorites.error) throw new Error(`Perfil y horario listos; error al guardar favoritos: ${favorites.error.message}`);
  const application = await supabase.from("postulaciones").upsert(
    { user_id: user.id, convenio_id: interestedOffer.id, estado: "interesado" },
    { onConflict: "user_id,convenio_id", ignoreDuplicates: true }
  );
  if (application.error) throw new Error(`Perfil y horario listos; error al guardar interés: ${application.error.message}`);
  console.log(`Perfil, ${classes.length} clases, ${favoriteOffers.length} favoritos y 1 interés preparados.`);
}

async function seedEmpty(user) {
  const { error } = await supabase.from("profiles").upsert({
    id: user.id,
    full_name: "",
    bio: "",
    interests: [],
  }, { onConflict: "id" });
  if (error) throw error;
}

(async () => {
  try {
    const demo = await ensureUser({ email: process.env.DEMO_EMAIL, password: process.env.DEMO_PASSWORD, fullName: "Daniela Vega · Cuenta demo" });
    await seedDemo(demo);
    const empty = await ensureUser({ email: process.env.EMPTY_EMAIL, password: process.env.EMPTY_PASSWORD, fullName: "" });
    await seedEmpty(empty);
    console.log("Cuentas listas (el script no muestra contraseñas):");
    console.log(`Demo: ${process.env.DEMO_EMAIL}`);
    console.log(`Vacía: ${process.env.EMPTY_EMAIL}`);
    console.log("Las contraseñas configuradas en .env se usan al crear una cuenta; si ya existía, conserva su contraseña actual.");
  } catch (error) {
    console.error(`No se pudieron preparar las cuentas: ${error.message}`);
    process.exitCode = 1;
  }
})();
