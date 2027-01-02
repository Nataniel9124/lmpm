/**
 * Nombre de la próxima vuelta para el botón "Armar … vuelta" (punto 7).
 *
 * Si el filtro activo es un transporte base ("ME"), la próxima es la
 * segunda: "2da vuelta" / botón "Armar segunda vuelta". Si ya se está
 * dentro de "ME · 2da vuelta", la próxima es la tercera, y así sigue
 * (3ra, 4ta, 5ta…). El título que va en la fila azul de Sheets es solo
 * la vuelta ("2da vuelta"); el filtro derivado lo arma la app como
 * "<Transporte> · <título>" heredando el color del transporte base.
 */

const ORDINAL_WORDS: Record<number, string> = {
  2: "segunda",
  3: "tercera",
  4: "cuarta",
  5: "quinta",
  6: "sexta",
  7: "séptima",
  8: "octava",
  9: "novena",
  10: "décima",
};

/** Sufijo ordinal según la convención de la hoja (3ra, 4ta, 5ta, resto da). */
export function vueltaSuffix(n: number): string {
  if (n === 3) return "ra";
  if (n === 4 || n === 5) return "ta";
  return "da";
}

/** Título de la fila separadora: "2da vuelta", "3ra vuelta", … */
export function vueltaTitle(n: number): string {
  return `${n}${vueltaSuffix(n)} vuelta`;
}

/** Texto del botón dinámico: "Armar segunda vuelta", "Armar tercera vuelta", … */
export function armarVueltaButtonLabel(n: number): string {
  const word = ORDINAL_WORDS[n] ?? `${n}°`;
  return `Armar ${word} vuelta`;
}

/**
 * Detecta el número de vuelta de un título de sección ya normalizado
 * por el parser ("2da vuelta", "3ra vuelta", "SEGUNDA VUELTA"…).
 * Devuelve 0 si no es una vuelta.
 */
export function vueltaNumberFromTitle(title: string): number {
  const text = (title || "").replace(/\s+/g, " ").trim().toUpperCase();
  const match = /\b(\d+)\s*(?:DA|RA|ER|TA|MA)\s+VUELTA\b/.exec(text);
  if (match) return Number(match[1]) || 0;
  const words: Record<string, number> = {
    SEGUNDA: 2,
    TERCERA: 3,
    CUARTA: 4,
    QUINTA: 5,
    SEXTA: 6,
  };
  const wordMatch = /\b(SEGUNDA|TERCERA|CUARTA|QUINTA|SEXTA)\s+VUELTA\b/.exec(text);
  return wordMatch ? words[wordMatch[1]] ?? 0 : 0;
}

/**
 * Número de la próxima vuelta a armar según el `vuelta` del filtro
 * activo: sin vuelta (base) → 2; dentro de "2da vuelta" → 3, etc.
 */
export function nextVueltaNumber(currentVuelta: string): number {
  const current = vueltaNumberFromTitle(currentVuelta);
  return current >= 2 ? current + 1 : 2;
}

/** Nombre del filtro derivado: "<Transporte> · <n>da vuelta". */
export function derivedTransportLabel(baseTransport: string, n: number): string {
  const base = (baseTransport || "").replace(/\s+/g, " ").trim();
  return base ? `${base} · ${vueltaTitle(n)}` : vueltaTitle(n);
}
