import assert from "node:assert/strict";
import test from "node:test";
import { batchResultSummary, planPendingPaints, type PendingPaintState, type SheetPaintSnapshot } from "./paint-sync.ts";
import { envioIdentityKey } from "./marks.ts";

function pending(overrides: Partial<PendingPaintState> = {}): PendingPaintState {
  const base: PendingPaintState = {
    stateId: "state-a",
    rowKey: "logical-row-a",
    day: "LUNES 2 DE ENERO",
    cliente: "Ana Pérez",
    mueble: "CAMA 80 X 190",
    trans: "Flete Norte",
    venta: "V-100",
    revision: 1,
    color: "separado",
    tagged: true,
    baseColor: null,
    baseTagged: false,
  };
  return { ...base, ...overrides };
}

function sheet(overrides: Partial<SheetPaintSnapshot> = {}): SheetPaintSnapshot {
  return {
    day: "LUNES 2 DE ENERO",
    cliente: "Ana Perez",
    mueble: "CAMA 80 X 190",
    trans: "Flete Norte",
    venta: "V-100",
    sheetRow: 12,
    color: null,
    tagged: false,
    sheetRevision: 7,
    ...overrides,
  };
}

test("la planificación compacta estados por identidad y conserva la revisión más nueva", () => {
  const old = pending({ revision: 2, color: "incompleto" });
  const latest = pending({ revision: 3, color: "separado" });
  const plan = planPendingPaints([old, latest], [sheet()]);
  assert.equal(plan.length, 1);
  assert.equal(plan[0]?.kind, "apply");
  if (plan[0]?.kind === "apply") assert.equal(plan[0].state.revision, 3);
});

test("una revisión inválida se ignora; identidad de Envío no depende de la fila", () => {
  const logical = { day: "Lunes", cliente: "Ana", mueble: "Cama", trans: "Norte", venta: "V-9" };
  assert.equal(envioIdentityKey({ ...logical, sheetRow: 4 } as typeof logical & { sheetRow: number }), envioIdentityKey({ ...logical, sheetRow: 100 } as typeof logical & { sheetRow: number }));
  const invalid = pending({ revision: 0 });
  const good = pending({ revision: 1 });
  const plan = planPendingPaints([invalid, good], [sheet()]);
  assert.equal(plan.length, 1);
  assert.equal(plan[0]?.kind, "apply");
});

test("la identidad normalizada encuentra una fila movida sin usar el número de fila", () => {
  const plan = planPendingPaints([pending()], [sheet({ sheetRow: 99 })]);
  assert.equal(plan[0]?.kind, "apply");
  if (plan[0]?.kind === "apply") assert.equal(plan[0].row.sheetRow, 99);
});

test("no se reescribe un cambio manual distinto de la base: genera conflicto", () => {
  const plan = planPendingPaints([pending()], [sheet({ color: "completo", tagged: false })]);
  assert.equal(plan[0]?.kind, "conflict");
});

test("un estado que ya coincide se marca como ya aplicado", () => {
  const plan = planPendingPaints([pending()], [sheet({ color: "separado", tagged: true })]);
  assert.equal(plan[0]?.kind, "alreadyApplied");
});

test("pedido faltante y pedido duplicado quedan diferenciados y no se aplican", () => {
  const missing = planPendingPaints([pending()], []);
  assert.equal(missing[0]?.kind, "missing");
  const ambiguous = planPendingPaints([pending()], [sheet(), sheet({ sheetRow: 13 })]);
  assert.equal(ambiguous[0]?.kind, "ambiguous");
});

test("el resumen contabiliza resultados parciales, conflictos e idempotencia aplicada", () => {
  assert.deepEqual(batchResultSummary([
    { status: "applied" },
    { status: "alreadyApplied" },
    { status: "conflict" },
    { status: "notFound" },
    { status: "failed" },
  ]), { applied: 2, conflict: 2, failed: 1 });
});

test("una venta vacía igual se planifica para pintar por el resto de la identidad", () => {
  const plan = planPendingPaints(
    [pending({ venta: "", color: "control1", baseColor: "completo", baseTagged: true })],
    [sheet({ venta: "", color: "completo", tagged: true })],
  );
  assert.equal(plan.length, 1);
  assert.equal(plan[0]?.kind, "apply");
});
