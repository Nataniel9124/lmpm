import { createServerFn } from "@tanstack/react-start";
import type { Envio, SheetId, SheetResult, SummaryResult } from "./workbook-types.ts";

export const catchUpSheet = createServerFn({ method: "POST" })
  .validator((input: { since?: string } | undefined) => input ?? {})
  .handler(async ({ data }) => {
  const { catchUp } = await import("./workbook.server.ts");
    return catchUp(data.since);
  });

export const fetchSummary = createServerFn({ method: "POST" })
  .validator((input: { fresh?: boolean; wait?: boolean } | undefined) => input ?? {})
  .handler(async ({ data }): Promise<SummaryResult> => {
    const { loadSummary } = await import("./workbook.server.ts");
    return loadSummary(Boolean(data.fresh), Boolean(data.wait));
  });

export const fetchSheet = createServerFn({ method: "POST" })
  .validator((input: { sheet: SheetId; day?: string; fresh?: boolean }) => input)
  .handler(async ({ data }): Promise<SheetResult> => {
    const { loadSheet } = await import("./workbook.server.ts");
    return loadSheet(data.sheet, data.day, Boolean(data.fresh));
  });

export const fetchEnvioSnapshot = createServerFn({ method: "POST" })
  .validator((input: { fresh?: boolean } | undefined) => input ?? {})
  .handler(async ({ data }): Promise<{ rows: Envio[]; syncVersion?: string }> => {
    const { loadEnvioSnapshot } = await import("./workbook.server.ts");
    return loadEnvioSnapshot(Boolean(data.fresh));
  });

export const fetchPresence = createServerFn({ method: "POST" })
  .validator(() => ({}))
  .handler(async () => {
    const { readPresence } = await import("./script-sync.server.ts");
    return readPresence();
  });

export const checkSyncOperation = createServerFn({ method: "POST" })
  .validator((input: { operationId: string }) => {
    if (!input.operationId.trim()) throw new Error("operationId es obligatorio");
    return input;
  })
  .handler(async ({ data }) => {
    const { readOperationAudit } = await import("./script-sync.server.ts");
    return readOperationAudit(data.operationId);
  });

export const sendPresence = createServerFn({ method: "POST" })
  .validator((input: { sessionId: string; name: string; action: string }) => input)
  .handler(async ({ data }) => {
    const { updatePresence } = await import("./script-sync.server.ts");
    return { ok: await updatePresence(data) };
  });

export const releaseEnvio = createServerFn({ method: "POST" })
  .validator((input: { rowKey: string }) => input)
  .handler(async ({ data }) => {
    const { clearOverride } = await import("./overrides.server.ts");
    const { resetScriptCache } = await import("./script-sync.server.ts");
    await clearOverride(data.rowKey);
    resetScriptCache();
    return { ok: true as const };
  });

export const moveEnvio = createServerFn({ method: "POST" })
  .validator((input: { from: number; to: number }) => input)
  .handler(async ({ data }) => {
    const { moveSheetRow } = await import("./script-sync.server.ts");
    const { shiftEnvioRows } = await import("./workbook.server.ts");
    const moved = await moveSheetRow(data.from, data.to);
    if (moved.ok) shiftEnvioRows(data.from, data.to);
    return moved;
  });

export const paintEnvio = createServerFn({ method: "POST" })
  .validator((input: {
    row?: number;
    cliente: string;
    mueble: string;
    trans: string;
    venta: string;
    color: string | null;
    tagged: boolean;
    expectedColor?: string | null;
    expectedTagged?: boolean;
  }) => input)
  .handler(async ({ data }) => {
    const { paintSheetRow } = await import("./script-sync.server.ts");
    return paintSheetRow(data);
  });

export const processSyncOperation = createServerFn({ method: "POST" })
  .validator((input: {
    operationId: string;
    row?: number;
    cliente: string;
    mueble: string;
    trans: string;
    venta: string;
    color: string | null;
    tagged: boolean;
    expectedColor?: string | null;
    expectedTagged?: boolean;
    actor: string;
    beforeColor: string | null;
    beforeTagged: boolean;
  }) => {
    if (!input.operationId.trim()) throw new Error("operationId es obligatorio");
    if (!input.actor.trim()) throw new Error("actor es obligatorio");
    return input;
  })
  .handler(async ({ data }) => {
    const { paintSheetRow } = await import("./script-sync.server.ts");
    const result = await paintSheetRow(data);
    return { ...result, operationId: data.operationId };
  });

export const updateArmado = createServerFn({ method: "POST" })
  .validator((input: { row: number; venta: string; sku: string; mueble: string; separado: string; estado: string }) => input)
  .handler(async ({ data }) => {
    const { updateArmadoRow } = await import("./script-sync.server.ts");
    return updateArmadoRow(data);
  });

export const saveScriptUrl = createServerFn({ method: "POST" })
  .validator((input: { url: string }) => input)
  .handler(async ({ data }) => {
    const { storeScriptUrl } = await import("./script-sync.server.ts");
    const { forgetLiveCache } = await import("./workbook.server.ts");
    const saved = await storeScriptUrl(data.url);
    forgetLiveCache();
    return saved;
  });
