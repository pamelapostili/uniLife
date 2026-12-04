/** Separa identificadores como "10 D" en grado 10 y grupo D. */
export function normalizarGrupoHorario(grado?: string | null, grupo?: string | null) {
  let gradoLimpio = grado?.trim() ?? "";
  let grupoLimpio = grupo?.trim() ?? "";

  const gradoSimple = gradoLimpio.match(/^(\d{1,2})(?:[°º]|o|mo)?$/i);
  if (gradoSimple) gradoLimpio = gradoSimple[1];

  if (!gradoLimpio) {
    const grupoCompuesto = grupoLimpio.match(/^(\d{1,2})\s*[- ]?\s*([a-z][a-z0-9]*)$/i);
    if (grupoCompuesto) {
      gradoLimpio = grupoCompuesto[1];
      grupoLimpio = grupoCompuesto[2];
    }
  } else {
    const prefijoGrado = new RegExp(`^${gradoLimpio}\\s*[- ]?\\s*([a-z][a-z0-9]*)$`, "i");
    const grupoDuplicado = grupoLimpio.match(prefijoGrado);
    if (grupoDuplicado) grupoLimpio = grupoDuplicado[1];
  }

  return { grado: gradoLimpio || null, grupo: grupoLimpio || null };
}
