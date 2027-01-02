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
  .validator((input: AuthData<{ fresh?: boolean; day?: string }>) => input)
  .handler(async ({ data }): Promise<{ rows: Envio[]; syncVersion?: string }> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { loadEnvioSnapshot } = await import("./workbook.server.ts");
    return loadEnvioSnapshot(Boolean(data.fresh), typeof data.day === "string" && data.day.trim() ? data.day : undefined);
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
    for (const [index, raw] of input.operations.entries()) {
      const item = (raw ?? {}) as Partial<(typeof input.operations)[number]>;
      const operationId = typeof item.operationId === "string" ? item.operationId : "";
      if (!operationId.trim() || operationId.length > 240 || ids.has(operationId)) throw new Error(`La operación ${index + 1} del lote requiere un operationId único.`);
      const identityField = (["day", "cliente", "mueble"] as const).find((field) => typeof item[field] !== "string" || !(item[field] as string).trim());
      if (identityField) throw new Error(`La operación ${index + 1} del lote no trae ${identityField}.`);
      // La venta puede venir vacía (envíos sin número de venta): debe ser
      // string, pero "" es válido; el script la usa como comodín.
      if (typeof item.venta !== "string") throw new Error(`La operación ${index + 1} del lote no trae venta.`);
      // Defaults seguros: un `tagged`/`expectedTagged` ausente (JSON elimina
      // las claves undefined) se interpreta como false, nunca como error.
      item.tagged = item.tagged === true;
      item.expectedTagged = item.expectedTagged === true;
      item.beforeTagged = item.beforeTagged === true;
      item.color = typeof item.color === "string" && item.color ? item.color : null;
      item.expectedColor = typeof item.expectedColor === "string" && item.expectedColor ? item.expectedColor : null;
      item.beforeColor = typeof item.beforeColor === "string" && item.beforeColor ? item.beforeColor : null;
      item.trans = typeof item.trans === "string" && item.trans.trim() ? item.trans : "SIN TRANSPORTE";
      ids.add(operationId);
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

export const saveEnvioNota = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ row?: number; cliente: string; mueble: string; trans: string; venta: string; nota: string }>) => {
    if (typeof input.nota !== "string" || input.nota.length > 500) throw new Error("La nota supera el máximo permitido.");
    if (typeof input.cliente !== "string" || !input.cliente.trim()) throw new Error("La nota requiere el cliente del pedido.");
    if (typeof input.mueble !== "string" || !input.mueble.trim()) throw new Error("La nota requiere el mueble del pedido.");
    return input;
  })
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...nota } = data;
    const { writeSheetNota } = await import("./script-sync.server.ts");
    return writeSheetNota(nota);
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

export const armarVuelta = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ titulo: string; filas: Array<{ row: number; cliente: string; mueble: string; trans: string; venta: string; tildada: boolean }> }>) => {
    if (typeof input.titulo !== "string" || !input.titulo.trim() || input.titulo.length > 80) throw new Error("El título de la vuelta no es válido.");
    if (!Array.isArray(input.filas) || input.filas.length < 2 || input.filas.length > 500) throw new Error("El grupo a separar no es válido.");
    const seen = new Set<number>();
    for (const raw of input.filas) {
      const fila = (raw ?? {}) as Partial<(typeof input.filas)[number]>;
      if (!Number.isSafeInteger(fila.row) || (fila.row as number) < 1) throw new Error("Una fila del grupo no es válida.");
      if (seen.has(fila.row as number)) throw new Error("El grupo trae una fila repetida.");
      seen.add(fila.row as number);
      if (typeof fila.cliente !== "string" || !fila.cliente.trim()) throw new Error("Una fila del grupo no trae cliente.");
      if (typeof fila.mueble !== "string" || !fila.mueble.trim()) throw new Error("Una fila del grupo no trae mueble.");
      fila.trans = typeof fila.trans === "string" && fila.trans.trim() ? fila.trans : "SIN TRANSPORTE";
      fila.venta = typeof fila.venta === "string" ? fila.venta : "";
      fila.tildada = fila.tildada === true;
    }
    if (!input.filas.some((fila) => fila.tildada) || !input.filas.some((fila) => !fila.tildada)) {
      throw new Error("Necesitás pedidos tildados y no tildados para armar la vuelta.");
    }
    return input;
  })
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, titulo, filas } = data;
    const { armarVueltaEnHoja } = await import("./script-sync.server.ts");
    const { applyVueltaRemap } = await import("./workbook.server.ts");
    const result = await armarVueltaEnHoja(titulo, filas);
    if (result.ok) applyVueltaRemap(result);
    return result;
  });
