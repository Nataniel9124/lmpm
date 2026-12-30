import { createServerFn } from "@tanstack/react-start";
import type { Envio, SheetId, SheetResult, SummaryResult } from "./workbook-types.ts";
import { requireAuthorizedGoogleToken } from "./google-access.server.ts";

type AuthData<T extends object = Record<string, never>> = T & { authToken: string };

export const catchUpSheet = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ since?: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { catchUp } = await import("./workbook.server.ts");
    return catchUp(data.since);
  });

export const fetchSummary = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ fresh?: boolean; wait?: boolean }>) => input)
  .handler(async ({ data }): Promise<SummaryResult> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { loadSummary } = await import("./workbook.server.ts");
    return loadSummary(Boolean(data.fresh), Boolean(data.wait));
  });

export const fetchSheet = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ sheet: SheetId; day?: string; fresh?: boolean }>) => input)
  .handler(async ({ data }): Promise<SheetResult> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { loadSheet } = await import("./workbook.server.ts");
    return loadSheet(data.sheet, data.day, Boolean(data.fresh));
  });

export const fetchEnvioSnapshot = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ fresh?: boolean }>) => input)
  .handler(async ({ data }): Promise<{ rows: Envio[]; syncVersion?: string }> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { loadEnvioSnapshot } = await import("./workbook.server.ts");
    return loadEnvioSnapshot(Boolean(data.fresh));
  });

export const fetchPresence = createServerFn({ method: "POST" })
  .validator((input: { authToken: string }) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { readPresence } = await import("./script-sync.server.ts");
    return readPresence();
  });

export const checkSyncOperation = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ operationId: string }>) => {
    if (!input.operationId.trim()) throw new Error("operationId es obligatorio");
    return input;
  })
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { readOperationAudit } = await import("./script-sync.server.ts");
    return readOperationAudit(data.operationId);
  });

export const sendPresence = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ sessionId: string; name: string; action: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...presence } = data;
    const { updatePresence } = await import("./script-sync.server.ts");
    return { ok: await updatePresence(presence) };
  });

export const releaseEnvio = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ rowKey: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { clearOverride } = await import("./overrides.server.ts");
    const { resetScriptCache } = await import("./script-sync.server.ts");
    await clearOverride(data.rowKey);
    resetScriptCache();
    return { ok: true as const };
  });

export const moveEnvio = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ from: number; to: number }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { moveSheetRow } = await import("./script-sync.server.ts");
    const { shiftEnvioRows } = await import("./workbook.server.ts");
    const moved = await moveSheetRow(data.from, data.to);
    if (moved.ok) shiftEnvioRows(data.from, data.to);
    return moved;
  });

export const paintEnvio = createServerFn({ method: "POST" })
  .validator((input: AuthData<{
    row?: number;
    cliente: string;
    mueble: string;
    trans: string;
    venta: string;
    color: string | null;
    tagged: boolean;
    expectedColor?: string | null;
    expectedTagged?: boolean;
  }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...paint } = data;
    const { paintSheetRow } = await import("./script-sync.server.ts");
    return paintSheetRow(paint);
  });

export const processSyncOperation = createServerFn({ method: "POST" })
  .validator((input: AuthData<{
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
  }>) => {
    if (!input.operationId.trim()) throw new Error("operationId es obligatorio");
    if (!input.actor.trim()) throw new Error("actor es obligatorio");
    return input;
  })
  .handler(async ({ data }) => {
    const identity = await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...operation } = data;
    const { paintSheetRow } = await import("./script-sync.server.ts");
    const result = await paintSheetRow({ ...operation, actor: identity.email });
    return { ...result, operationId: data.operationId };
  });

export const paintEnvioBatch = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ operations: Array<{
    operationId: string;
    row?: number;
    day: string;
    cliente: string;
    mueble: string;
    trans: string;
    venta: string;
    color: string | null;
    tagged: boolean;
    expectedColor: string | null;
    expectedTagged: boolean;
    beforeColor?: string | null;
    beforeTagged?: boolean;
  }> }>) => {
    if (!Array.isArray(input.operations) || input.operations.length < 1 || input.operations.length > 50) throw new Error("El lote debe incluir entre 1 y 50 pedidos.");
    const ids = new Set<string>();
    for (const item of input.operations) {
      if (!item.operationId.trim() || item.operationId.length > 240 || ids.has(item.operationId)) throw new Error("Cada operación del lote requiere un operationId único.");
      if (!item.day.trim() || !item.cliente.trim() || !item.mueble.trim() || !item.venta.trim() || typeof item.tagged !== "boolean" || typeof item.expectedTagged !== "boolean") throw new Error("El lote contiene una identidad o un estado inválido.");
      if (!(item.color === null || typeof item.color === "string") || !(item.expectedColor === null || typeof item.expectedColor === "string")) throw new Error("El lote contiene un color inválido.");
      ids.add(item.operationId);
    }
    return input;
  })
  .handler(async ({ data }) => {
    const identity = await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...request } = data;
    const { paintSheetBatch } = await import("./script-sync.server.ts");
    return paintSheetBatch(request.operations.map((operation) => ({ ...operation, actor: identity.email })));
  });

export const updateArmado = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ row: number; venta: string; sku: string; mueble: string; separado: string; estado: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...update } = data;
    const { updateArmadoRow } = await import("./script-sync.server.ts");
    return updateArmadoRow(update);
  });

export const saveScriptUrl = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ url: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { storeScriptUrl } = await import("./script-sync.server.ts");
    const { forgetLiveCache } = await import("./workbook.server.ts");
    const saved = await storeScriptUrl(data.url);
    forgetLiveCache();
    return saved;
  });
