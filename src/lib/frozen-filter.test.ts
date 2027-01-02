import assert from "node:assert/strict";
import test from "node:test";
import { frozenSnapshot, matchesFrozenFilter, matchesSummaryFilter } from "./frozen-filter.ts";

const rows = [
  { key: "a", color: "separado" as string | null, tagged: false, units: 1 },
  { key: "b", color: null as string | null, tagged: false, units: 3 },
  { key: "c", color: "completo" as string | null, tagged: true, units: 1 },
];

test("el snapshot congela las filas que cumplen el filtro al tocarlo", () => {
  const frozen = frozenSnapshot(rows, "separado");
  assert.deepEqual([...frozen], ["a"]);
  assert.equal(matchesFrozenFilter(rows[0], frozen), true);
  assert.equal(matchesFrozenFilter(rows[1], frozen), false);
});

test("una fila que cambia de estado no desaparece de la vista congelada", () => {
  const frozen = frozenSnapshot(rows, "separado");
  const changed = { ...rows[0], color: "completo" as string | null };
  assert.equal(matchesSummaryFilter(changed, "separado"), false);
  assert.equal(matchesFrozenFilter(changed, frozen), true);
});

test("al re-tocar el filtro se recalcula con los estados actuales", () => {
  const changed = [{ ...rows[0], color: "completo" as string | null }, ...rows.slice(1)];
  const refreshed = frozenSnapshot(changed, "separado");
  assert.deepEqual([...refreshed], []);
  const completo = frozenSnapshot(changed, "completo");
  assert.deepEqual([...completo].sort(), ["a", "c"]);
});

test("filtros sin, etiquetados y varios-bultos respetan su criterio", () => {
  assert.equal(matchesSummaryFilter(rows[1], "sin"), true);
  assert.equal(matchesSummaryFilter(rows[0], "sin"), false);
  assert.equal(matchesSummaryFilter(rows[2], "etiquetados"), true);
  assert.equal(matchesSummaryFilter(rows[1], "varios-bultos"), true);
  assert.equal(matchesSummaryFilter(rows[0], "varios-bultos"), false);
  assert.equal(matchesSummaryFilter(rows[0], "todos"), true);
});
