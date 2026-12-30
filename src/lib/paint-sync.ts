import { envioIdentityKey } from "./marks.ts";

export type PaintIdentity = {
  day: string;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
};

export type PendingPaintState = PaintIdentity & {
  stateId: string;
  rowKey: string;
  revision: number;
  color: string | null;
  tagged: boolean;
  baseColor: string | null;
  baseTagged: boolean;
  baseSheetRevision?: number;
};

export type SheetPaintSnapshot = PaintIdentity & {
  sheetRow: number;
  color: string | null;
  tagged: boolean;
  sheetRevision?: number;
};

export type PaintPlanItem =
  | { kind: "apply"; state: PendingPaintState; row: SheetPaintSnapshot }
  | { kind: "alreadyApplied"; state: PendingPaintState; row: SheetPaintSnapshot }
  | { kind: "conflict"; state: PendingPaintState; row: SheetPaintSnapshot; message: string }
  | { kind: "missing"; state: PendingPaintState; message: string }
  | { kind: "ambiguous"; state: PendingPaintState; rows: SheetPaintSnapshot[]; message: string };

function normalize(value: string | null | undefined): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("es-AR");
}

function identity(row: PaintIdentity): string {
  return [row.day, row.venta, row.cliente, row.mueble, row.trans || "SIN TRANSPORTE"]
    .map(normalize)
    .join("|");
}

export function planPendingPaints(states: PendingPaintState[], sheetRows: SheetPaintSnapshot[]): PaintPlanItem[] {
  const newest = new Map<string, PendingPaintState>();
  for (const state of states) {
    if (!Number.isSafeInteger(state.revision) || state.revision < 1) continue;
    const key = state.rowKey || envioIdentityKey(state);
    const previous = newest.get(key);
    if (!previous || state.revision > previous.revision) newest.set(key, state);
  }
  const indexed = new Map<string, SheetPaintSnapshot[]>();
  for (const row of sheetRows) {
    const key = identity(row);
    indexed.set(key, [...(indexed.get(key) ?? []), row]);
  }
  return [...newest.values()].map((state): PaintPlanItem => {
    const rows = indexed.get(identity(state)) ?? [];
    if (rows.length === 0) return { kind: "missing", state, message: "El pedido ya no aparece en la lectura completa de Sheets." };
    if (rows.length > 1) return { kind: "ambiguous", state, rows, message: "Hay más de una fila con la identidad de este pedido; no se pintó ninguna." };
    const row = rows[0]!;
    if (row.color === state.color && row.tagged === state.tagged) return { kind: "alreadyApplied", state, row };
    if (row.color !== state.baseColor || row.tagged !== state.baseTagged) {
      return { kind: "conflict", state, row, message: "Sheets cambió manualmente mientras el estado seguía pendiente." };
    }
    return { kind: "apply", state, row };
  });
}

export function isCapturedRevisionCurrent(currentRevision: number | undefined, capturedRevision: number): boolean {
  return Number.isSafeInteger(currentRevision) && currentRevision === capturedRevision;
}

export function batchResultSummary(results: Array<{ status: string }>): { applied: number; conflict: number; failed: number } {
  return results.reduce((summary, result) => {
    if (result.status === "applied" || result.status === "alreadyApplied") summary.applied += 1;
    else if (result.status === "conflict" || result.status === "notFound" || result.status === "ambiguous" || result.status === "superseded") summary.conflict += 1;
    else summary.failed += 1;
    return summary;
  }, { applied: 0, conflict: 0, failed: 0 });
}
