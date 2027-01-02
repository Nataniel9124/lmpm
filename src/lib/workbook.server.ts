import { parseExport, todayArmadoDay, todaySheetDay } from "./parse-workbook.ts";
import { onNetlify } from "./env.server.ts";
import { querySheet, summarize } from "./query-workbook.ts";
import { readScriptDays, readScriptSheet, readScriptText, resetScriptCache, getScriptUrl, pollScriptVersion, type IncrementalEvent } from "./script-sync.server.ts";
import type { Envio, SheetId, SheetResult, SummaryResult, Workbook } from "./workbook-types.ts";

const FILE_ID = "1TPVXZE6Q7GqOoXARpoX5h8OhkHND1R1WeFsKp2f9i70";
const TTL_MS = 25_000;

let snapshotBook: Workbook | null = null;

async function getSnapshot(): Promise<Workbook> {
  if (snapshotBook) return snapshotBook;
  const file = await import("../data/snapshot-export.txt?raw");
  const book = parseExport(file.default);
  book.note = "Copia de la hoja con los envíos cargados hasta hoy. Si Google Sheets responde, se reemplaza por la planilla en vivo.";
  snapshotBook = book;
  return book;
}

let liveCache: { at: number; book: Workbook } | null = null;
let parsedScript: { text: string; book: Workbook } | null = null;

function metaOf(
  book: Workbook,
  flags: { pending: boolean; live: boolean; loginUrl?: string; script?: boolean; scriptError?: string; syncVersion?: string },
) {
  return {
    source: book.source,
    note: book.note,
    updatedAt: book.updatedAt,
    fileUrl: book.fileUrl,
    pending: flags.pending,
    live: flags.live,
    script: flags.script === true,
    ...(flags.syncVersion ? { syncVersion: flags.syncVersion } : {}),
    ...(flags.scriptError ? { scriptError: flags.scriptError } : {}),
    ...(flags.loginUrl ? { loginUrl: flags.loginUrl } : {}),
  };
}

function contentOf(data: unknown): { text: string; totalLines?: number } {
  if (typeof data === "string") return { text: data };
  if (!data || typeof data !== "object") return { text: "" };
  const record = data as { content?: unknown; total_lines?: unknown };
  return {
    text: typeof record.content === "string" ? record.content : "",
    totalLines: typeof record.total_lines === "number" ? record.total_lines : undefined,
  };
}

async function readLive(): Promise<
  { ok: true; book: Workbook } | { ok: false; pending: boolean; loginUrl?: string }
> {
  const { callTool, ConnectorType } = await import("./app-data/client.server.ts");
  const chunks: string[] = [];
  let start = 1;
  const page = 800;
  let totalLines: number | undefined;
  for (let attempt = 0; attempt < 40; attempt++) {
    const result = await callTool(
      "google_drive_read_file",
      { file_id: FILE_ID, start_line: start, end_line: start + page - 1 },
      { connectorType: ConnectorType.GoogleDrive },
    );
    if (!result.ok) {
      if (attempt === 0) {
        return {
          ok: false,
          pending: result.pending === true,
          loginUrl: result.loginUrl,
        };
      }
      break;
    }
    const unpacked = contentOf(result.data);
    if (!unpacked.text.trim()) break;
    chunks.push(unpacked.text);
    totalLines = unpacked.totalLines ?? totalLines;
    const got = unpacked.text.split("\n").length;
    start += Math.max(got, 1);
    if (totalLines && start > totalLines) break;
    if (got < 2) break;
  }
  const text = chunks.join("\n");
  if (!text.includes("--- Sheet:")) return { ok: false, pending: false };
  const book = parseExport(text);
  book.source = "live";
  book.note = "Enlazada a la hoja Precios y Stock. Lo que ves sale de Google Sheets.";
  book.updatedAt = new Date().toISOString();
  return { ok: true, book };
}

function pickNewer(fallback: Workbook, liveBook: Workbook): Workbook {
  if (liveBook.envioDays.length > fallback.envioDays.length) return liveBook;
  if (liveBook.envioDays.length === fallback.envioDays.length && liveBook.envios.length >= fallback.envios.length) {
    return liveBook;
  }
  return fallback;
}

async function resolveBook(fresh = false, wait = false): Promise<{
  book: Workbook;
  pending: boolean;
  live: boolean;
  loginUrl?: string;
  script: boolean;
  scriptError?: string;
  syncVersion?: string;
}> {
  const scriptSaved = Boolean(await getScriptUrl());
  if (onNetlify() && !scriptSaved) {
    return {
      book: await getSnapshot(),
      pending: false,
      live: false,
      script: false,
      scriptError: "En Netlify falta APPS_SCRIPT_URL. Pegá ahí la URL de la aplicación web, la que termina en /exec, y volvé a publicar el sitio.",
    };
  }
  if (wait) {
    const script = await readScriptText(fresh);
    if (script?.ok) {
      const book = parsedScript?.text === script.text ? parsedScript.book : parseExport(script.text);
      if (parsedScript?.text !== script.text) parsedScript = { text: script.text, book };
      book.source = "live";
      book.note = "Enlazada con Apps Script. Un cambio en la hoja entra solo.";
      book.updatedAt = new Date().toISOString();
      const syncVersion = script.text.match(/^--- Fingerprint: (.+) ---$/m)?.[1]?.trim();
      return { book, pending: false, live: true, script: true, syncVersion };
    }
    if (script && !script.ok) {
      return { book: await getSnapshot(), pending: false, live: false, script: true, scriptError: script.error };
    }
  }
  if (!wait) {
    return { book: await getSnapshot(), pending: false, live: false, script: scriptSaved };
  }
  if (scriptSaved) {
    return {
      book: await getSnapshot(),
      pending: false,
      live: false,
      script: true,
      scriptError: "La hoja no contestó a tiempo. Tocá Actualizar.",
    };
  }

  if (liveCache && Date.now() - liveCache.at < TTL_MS) {
    return { book: liveCache.book, pending: false, live: liveCache.book.source === "live", script: false };
  }
  const live = await readLive();
  if (live.ok) {
    const book = pickNewer(await getSnapshot(), live.book);
    if (book === live.book) {
      book.source = "live";
      book.note = "Enlazada a la hoja Precios y Stock. Lo que ves sale de Google Sheets.";
      book.updatedAt = new Date().toISOString();
    }
    liveCache = { at: Date.now(), book };
    return { book, pending: false, live: book.source === "live", script: false };
  }
  return {
    book: await getSnapshot(),
    pending: live.pending,
    live: false,
    script: false,
    loginUrl: live.loginUrl,
  };
}

export async function catchUp(since?: string): Promise<{ changed: boolean; version?: string; events?: IncrementalEvent[] }> {
  return pollScriptVersion(since);
}

export function shiftEnvioRows(from: number, to: number): void {
  if (!parsedScript || !from || !to || from === to) return;
  for (const row of parsedScript.book.envios) {
    const rowNo = row.sheetRow;
    if (!rowNo) continue;
    if (rowNo === from) row.sheetRow = to;
    else if (from < to && rowNo > from && rowNo <= to) row.sheetRow = rowNo - 1;
    else if (to < from && rowNo >= to && rowNo < from) row.sheetRow = rowNo + 1;
  }
  parsedScript.book.envios.sort((a, b) => (a.sheetRow || 0) - (b.sheetRow || 0));
  const moved = parsedScript.book.envios.find((row) => row.sheetRow === to);
  if (moved) {
    const index = parsedScript.book.envios.indexOf(moved);
    const neighbor = parsedScript.book.envios[index + 1]?.day === moved.day
      ? parsedScript.book.envios[index + 1]
      : parsedScript.book.envios[index - 1];
    if (neighbor && neighbor.day === moved.day) {
      moved.day = neighbor.day;
      moved.grupo = neighbor.grupo;
      moved.vuelta = neighbor.vuelta;
    }
  }
  parsedScript.book.updatedAt = new Date().toISOString();
}

export function forgetLiveCache(): void {
  liveCache = null;
  resetScriptCache();
}

/**
 * Aplica el nuevo mapa de filas tras armar una vuelta (punto 7): cada
 * pedido del grupo recibe su fila nueva, las filas posteriores a la
 * inserción del separador se corren +1, y las no tildadas quedan bajo
 * la vuelta nueva. Sin caché en memoria no hay nada que remapear: la
 * próxima lectura ya trae el mapa actualizado.
 */
export function applyVueltaRemap(result: {
  titulo: string;
  separadorRow: number;
  mapa: Record<string, { cliente: string; mueble: string; trans: string; venta: string }>;
}): void {
  if (!parsedScript || !result.separadorRow) return;
  const norm = (value: string) => value.replace(/\s+/g, " ").trim().toUpperCase();
  const newRowOf = new Map<string, number>();
  for (const [rowText, datos] of Object.entries(result.mapa ?? {})) {
    const rowNo = Number(rowText);
    if (!Number.isSafeInteger(rowNo) || rowNo < 1) continue;
    newRowOf.set(
      [norm(datos.cliente ?? ""), norm(datos.mueble ?? ""), norm(datos.trans ?? ""), norm(datos.venta ?? "")].join("|"),
      rowNo,
    );
  }
  for (const envio of parsedScript.book.envios) {
    const key = [norm(envio.cliente), norm(envio.mueble), norm(envio.trans), norm(envio.venta)].join("|");
    const newRow = newRowOf.get(key);
    if (newRow !== undefined) {
      envio.sheetRow = newRow;
      if (result.titulo && newRow > result.separadorRow) envio.vuelta = result.titulo;
    } else if (envio.sheetRow >= result.separadorRow) {
      // Filas ajenas al grupo que estaban en/después del separador
      // insertado: bajaron una posición por la inserción.
      envio.sheetRow += 1;
    }
  }
  parsedScript.book.envios.sort((a, b) => (a.sheetRow || 0) - (b.sheetRow || 0));
  parsedScript.book.updatedAt = new Date().toISOString();
}

export async function loadSummary(fresh = false, wait = false): Promise<SummaryResult> {
  const resolved = await resolveBook(fresh, wait);
  return { ...metaOf(resolved.book, resolved), summary: summarize(resolved.book) };
}

export async function loadEnvioSnapshot(fresh = false, day?: string): Promise<{ rows: Envio[]; syncVersion?: string }> {
  // Con día pedido se lee SOLO ese día (?sheet=...&day=...): descargar el
  // libro completo antes de pintar hacía cortar a Google por inactividad
  // (exportBook_ lee todo). Sin día se mantiene la lectura completa.
  if (day?.trim() && (await getScriptUrl())) {
    const targeted = await readScriptSheet("envios", day, fresh);
    if (targeted?.ok) {
      const book = parseExport(targeted.text);
      return { rows: book.envios, ...(targeted.version ? { syncVersion: targeted.version } : {}) };
    }
    if (targeted && !targeted.ok && !targeted.error.includes("aún no ofrece lectura por pestaña")) {
      // Falla transitoria de la lectura dirigida: no caer al libro
      // completo (lento) sin avisar; el caller muestra reintentar.
      throw new Error(targeted.error);
    }
  }
  const resolved = await resolveBook(fresh, true);
  const syncVersion = resolved.syncVersion;
  return { rows: resolved.book.envios, ...(syncVersion ? { syncVersion } : {}) };
}

export async function loadSheet(sheet: SheetId, day?: string, fresh = false): Promise<SheetResult> {
  const scriptSaved = Boolean(await getScriptUrl());
  let targetedSyncWarning: string | undefined;
  let requestedDay = day;
  if (scriptSaved && (sheet === "envios" || sheet === "armados") && !requestedDay) {
    const index = await readScriptDays(fresh, sheet);
    if (index?.ok && index.days.length) {
      requestedDay = sheet === "envios"
        ? todaySheetDay(index.days.map((item) => item.id))
        : todayArmadoDay(index.days.map((item) => item.id));
    }
  }
  if (scriptSaved) {
    const sheetText = await readScriptSheet(sheet, requestedDay, fresh);
    if (sheetText?.ok) {
      const book = parseExport(sheetText.text);
      book.source = "live";
      book.note = "Pestaña sincronizada desde Apps Script.";
      book.updatedAt = new Date().toISOString();
      const page = querySheet(book, sheet, requestedDay);
      if (sheet === "envios") {
        const index = await readScriptDays(fresh, "envios");
        if (index?.ok) page.days = index.days.map((item) => ({ id: item.id, label: item.label, count: item.count }));
      }
      if (sheet === "armados") {
        const index = await readScriptDays(fresh, "armados");
        if (index?.ok) {
          page.days = index.days.map((item) => ({ id: item.id, label: item.label, count: item.count, dispatchCount: item.dispatchCount, unassembledCount: item.unassembledCount }));
          page.armadosSummary = { desarmadosSinEntregar: index.desarmadosSinEntregar ?? 0 };
        }
      }
      return {
        ...metaOf(book, { pending: false, live: true, script: true, syncVersion: sheetText.version }),
        page,
      };
    }
    if (sheetText?.error.includes("aún no ofrece lectura por pestaña")) {
      targetedSyncWarning = "Apps Script sigue exportando el libro completo. Publicá la versión nueva de Codigo.gs para acelerar la sincronización por pestaña.";
    }
    if (sheet === "armados") {
      const fallback = await getSnapshot();
      const page = querySheet(fallback, sheet, requestedDay);
      return {
        ...metaOf(fallback, {
          pending: false,
          live: false,
          script: true,
          scriptError: targetedSyncWarning ?? "Para leer Armados por fecha sin descargar toda la pestaña, publicá la actualización de Apps Script de Codigo.gs.",
        }),
        page,
      };
    }
  }
  const resolved = await resolveBook(false, true);
  return {
    ...metaOf(resolved.book, { ...resolved, ...(targetedSyncWarning ? { scriptError: targetedSyncWarning } : {}) }),
    page: querySheet(resolved.book, sheet, day),
  };
}
