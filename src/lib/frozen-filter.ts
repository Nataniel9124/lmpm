/**
 * Filtros de estado con "vista congelada" (punto 2).
 *
 * Al tocar un filtro por primera vez se congela el conjunto de filas que
 * cumplen ese filtro en ese momento (snapshot de claves). Mientras el
 * filtro sigue activo, un pedido que cambia de estado/color NO desaparece:
 * sigue visible reflejando su nuevo estado. Recién al volver a tocar el
 * filtro (o al desactivarlo) se recalcula el snapshot.
 */
export type FilterableRow = {
  key: string;
  color: string | null;
  tagged: boolean;
  units: number;
};

/** ¿La fila cumple el filtro de resumen en el instante actual? */
export function matchesSummaryFilter(row: FilterableRow, filter: string): boolean {
  if (filter === "todos") return true;
  if (filter === "sin") return row.color === null;
  if (filter === "sin-etiquetar") return row.tagged === false;
  if (filter === "etiquetados") return row.tagged === true;
  if (filter === "varios-bultos") return row.units > 1;
  return row.color === filter;
}

/** Snapshot: claves de las filas que cumplían el filtro al congelarlo. */
export function frozenSnapshot(rows: readonly FilterableRow[], filter: string): Set<string> {
  return new Set(rows.filter((row) => matchesSummaryFilter(row, filter)).map((row) => row.key));
}

/** Con la vista congelada, la pertenencia la decide el snapshot, no el estado actual. */
export function matchesFrozenFilter(row: FilterableRow, frozenKeys: Set<string>): boolean {
  return frozenKeys.has(row.key);
}
