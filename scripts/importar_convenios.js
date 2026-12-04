const fs = require("node:fs");
const path = require("node:path");
const XLSX = require("xlsx");
const { createClient } = require("@supabase/supabase-js");
require("dotenv").config();

const REQUIRED = [
  "empresa", "giro", "carrera", "tipo", "puesto", "modalidad", "direccion",
  "colonia", "ciudad", "lat", "lng", "contacto", "correo", "telefono",
];
const TYPES = new Set(["Prácticas", "Estadía", "Empleo"]);
const MODALITIES = new Set(["Presencial", "Híbrido", "Remoto"]);

function usage() {
  console.error(
    "Uso: node scripts/importar_convenios.js <archivo.csv|archivo.xlsx> (--demo|--oficial)\n" +
      "Ejemplo: node scripts/importar_convenios.js data/convenios_demo.csv --demo"
  );
  process.exit(1);
}

function clean(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHeader(value) {
  return clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function readRows(filePath) {
  // Leer CSV como UTF-8 preserva acentos; los XLSX se procesan como libro binario.
  const workbook = path.extname(filePath).toLowerCase() === ".csv"
    ? XLSX.read(fs.readFileSync(filePath, "utf8"), { type: "string", cellDates: false, raw: false })
    : XLSX.readFile(filePath, { cellDates: false, raw: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!sheet) throw new Error("El archivo no contiene hojas con datos.");
  return XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
}

function normalizeRow(raw, rowNumber, isDemo) {
  const byHeader = new Map(
    Object.entries(raw).map(([key, value]) => [normalizeHeader(key), value])
  );
  const missingHeaders = REQUIRED.filter((header) => !byHeader.has(header));
  if (missingHeaders.length) {
    return { error: `Faltan columnas: ${missingHeaders.join(", ")}` };
  }

  const row = Object.fromEntries(REQUIRED.map((header) => [header, clean(byHeader.get(header))]));
  if (Object.values(row).every((value) => !value)) return { empty: true };

  const missing = REQUIRED.filter((header) => !row[header]);
  if (missing.length) return { error: `Campos vacíos: ${missing.join(", ")}` };
  if (!TYPES.has(row.tipo)) return { error: `tipo no válido: ${row.tipo}` };
  if (!MODALITIES.has(row.modalidad)) return { error: `modalidad no válida: ${row.modalidad}` };

  row.correo = row.correo.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.correo)) {
    return { error: "correo no válido" };
  }
  if (!/^[0-9+().\s-]{7,24}$/.test(row.telefono)) {
    return { error: "teléfono no válido" };
  }

  const lat = Number(row.lat);
  const lng = Number(row.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) return { error: "latitud no válida" };
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) return { error: "longitud no válida" };

  return {
    value: {
      empresa: row.empresa,
      giro: row.giro,
      carrera: row.carrera,
      tipo: row.tipo,
      puesto: row.puesto,
      modalidad: row.modalidad,
      direccion: row.direccion,
      colonia: row.colonia,
      ciudad: row.ciudad,
      lat,
      lng,
      contacto: row.contacto,
      correo: row.correo,
      telefono: row.telefono,
      es_demo: isDemo,
      activo: true,
      updated_at: new Date().toISOString(),
    },
    rowNumber,
  };
}

async function main() {
  const [, , input, mode] = process.argv;
  if (!input || !["--demo", "--oficial"].includes(mode)) usage();

  const filePath = path.resolve(process.cwd(), input);
  if (!fs.existsSync(filePath)) throw new Error(`No existe el archivo: ${filePath}`);
  if (!/\.(csv|xlsx)$/i.test(filePath)) throw new Error("El archivo debe terminar en .csv o .xlsx.");

  const url = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Configura SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env (la service_role solo se usa aquí, nunca en la app).");
  }

  const rows = readRows(filePath);
  const isDemo = mode === "--demo";
  const valid = [];
  const errors = [];
  let emptyRows = 0;

  rows.forEach((raw, index) => {
    const result = normalizeRow(raw, index + 2, isDemo);
    if (result.empty) {
      emptyRows += 1;
    } else if (result.error) {
      errors.push(`Fila ${index + 2}: ${result.error}`);
    } else {
      valid.push(result.value);
    }
  });

  if (errors.length) {
    console.error("Se encontraron filas inválidas; no se importó ningún dato:");
    for (const error of errors) console.error(`- ${error}`);
    process.exitCode = 1;
    return;
  }
  if (!valid.length) throw new Error("El archivo no contiene filas válidas para importar.");

  // La empresa y el puesto forman la llave estable del catálogo.
  const uniqueRows = new Map();
  for (const row of valid) {
    const key = [row.empresa, row.puesto]
      .map((part) => part.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim())
      .join("|");
    uniqueRows.set(key, row);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const records = [...uniqueRows.values()];
  const { error } = await supabase
    .from("convenios")
    .upsert(records, { onConflict: "clave_empresa_puesto", ignoreDuplicates: true });
  if (error) throw new Error(`Supabase rechazó la importación: ${error.message}`);

  // Al cambiar del catálogo ficticio al oficial, oculta demos no reemplazados.
  if (!isDemo) {
    const { error: deactivateError } = await supabase
      .from("convenios")
      .update({ activo: false, updated_at: new Date().toISOString() })
      .eq("es_demo", true);
    if (deactivateError) {
      throw new Error(`Se importó el catálogo, pero no se pudieron ocultar los demos: ${deactivateError.message}`);
    }
  }

  console.log(`Importación completada: ${records.length} convenio(s) procesado(s).`);
  console.log(`Modo: ${isDemo ? "DEMO (etiqueta Demo)" : "OFICIAL"}. Filas vacías ignoradas: ${emptyRows}.`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
