import { readFile, writeFile, mkdir } from "node:fs/promises";
import { getSql } from "./db.ts";
import { onNetlify } from "./env.server.ts";
import { markById } from "./marks.ts";
import type { SheetId } from "./workbook-types.ts";

const KEY = "apps_script_url";
const CACHE_KEY = "apps_script_export";
// Sin URL por defecto en el código: la URL de la implementación vive solo en
// la env APPS_SCRIPT_URL de Netlify (y en el fallback local de preview).
const FILE = "/tmp/precios-apps-script-url.txt";
const CACHE_FILE = "/tmp/precios-live-export.txt";

let fingerprint = "";
let textCache = "";
let cachedAt = 0;
let checkedAt = 0;
let readGen = 0;
let readingGen = 0;
let reading: Promise<{ ok: true; text: string } | { ok: false; error: string } | null> | null = null;
let checking = false;
let lastPollAt = 0;
let supportsMove = false;
let supportsSheetExport: boolean | null = null;
let supportsLastWriteWins = false;
let supportsPaintBatch = false;
let lastError = "";
let lastErrorAt = 0;
let hydrating: Promise<void> | null = null;
const TARGETED_CACHE_TTL = 5_000;
const targetedCache = new Map<string, { at: number; result: { ok: true; text: string; version?: string } }>();
const targetedReads = new Map<string, Promise<{ ok: true; text: string; version?: string } | { ok: false; error: string } | null>>();

export function resetScriptCache(): void {
  readGen += 1;
  fingerprint = "";
  textCache = "";
  cachedAt = 0;
  checkedAt = 0;
  reading = null;
  checking = false;
  supportsMove = false;
  supportsSheetExport = null;
  supportsLastWriteWins = false;
  supportsPaintBatch = false;
  lastError = "";
  lastErrorAt = 0;
  targetedCache.clear();
  targetedReads.clear();
  dayIndexCache.clear();
  dayIndexReads.clear();
}

export async function getScriptUrl(): Promise<string | null> {
  const fromEnv = scriptUrl(process.env.APPS_SCRIPT_URL ?? "");
  if (fromEnv) return fromEnv;
  if (onNetlify()) return null;
  try {
    const sql = await getSql();
    const rows = await sql<{ value: string }>`select value from app_config where key = ${KEY}`;
    if (rows[0]?.value) return rows[0].value;
  } catch {
    // The preview database is memory-only. The file below survives a restart.
  }
  try {
    return scriptUrl(await readFile(FILE, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Token compartido con el Apps Script (propiedad LMPM_SCRIPT_TOKEN en el
 * editor, env APPS_SCRIPT_TOKEN en Netlify). El script es fail-closed: sin
 * token válido rechaza todo. Acá nunca se escribe sin token.
 */
export function scriptToken(): string | null {
  const token = (process.env.APPS_SCRIPT_TOKEN ?? "").trim();
  return token.length >= 32 ? token : null;
}

export function missingScriptTokenError(): string {
  return "Falta APPS_SCRIPT_TOKEN en el servidor (mínimo 32 caracteres). Cargalo en Netlify con el mismo token que guardaste en el Apps Script con instalarToken() y volvé a publicar.";
}

/** Agrega el token como parámetro a una URL de GET del script. */
export function withScriptToken(url: string): string | null {
  const token = scriptToken();
  if (!token) return null;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}


export type ScriptDay = { id: string; label: string; count: number; dispatchCount?: number; unassembledCount?: number; startRow?: number; endRow?: number };
export type ScriptDayIndex = { days: ScriptDay[]; version?: string; desarmadosSinEntregar?: number };
const dayIndexCache = new Map<"envios" | "armados", { at: number } & ScriptDayIndex>();
const dayIndexReads = new Map<"envios" | "armados", Promise<{ ok: true } & ScriptDayIndex | { ok: false; error: string } | null>>();

export async function readScriptDays(
  fresh = false,
  sheet: "envios" | "armados" = "envios",
): Promise<{ ok: true } & ScriptDayIndex | { ok: false; error: string } | null> {
  const cached = dayIndexCache.get(sheet);
  if (!fresh && cached && Date.now() - cached.at < 8_000) return { ok: true, days: cached.days, version: cached.version, desarmadosSinEntregar: cached.desarmadosSinEntregar };
  const inFlight = dayIndexReads.get(sheet);
  if (inFlight) return inFlight;
  const pending = (async () => {
    const url = await getScriptUrl();
    if (!url) return null;
    const sheetName = sheet === "armados" ? "MUEBLES ARMADOS" : "ENVÍOS INTERIOR DIC";
    const result = await pull(`${url}?days=1&sheet=${encodeURIComponent(sheetName)}`);
    if (!result.ok) return result;
    try {
      const parsed = JSON.parse(result.text) as { ok?: boolean; error?: string; fingerprint?: unknown; days?: unknown; desarmadosSinEntregar?: unknown };
      if (parsed.ok !== true || !Array.isArray(parsed.days)) return { ok: false as const, error: parsed.error || "Apps Script no devolvió el índice de días." };
      if (sheet === "armados" && typeof parsed.desarmadosSinEntregar !== "number") {
        return { ok: false as const, error: "Apps Script todavía no ofrece el índice dirigido de Muebles Armados." };
      }
      const days = parsed.days.filter((item): item is ScriptDay => Boolean(item && typeof item === "object" && typeof (item as ScriptDay).id === "string" && typeof (item as ScriptDay).count === "number"));
      const answer = {
        ok: true as const,
        days,
        version: typeof parsed.fingerprint === "string" ? parsed.fingerprint : undefined,
        desarmadosSinEntregar: typeof parsed.desarmadosSinEntregar === "number" ? parsed.desarmadosSinEntregar : undefined,
      };
      dayIndexCache.set(sheet, { at: Date.now(), ...answer });
      return answer;
    } catch {
      return { ok: false as const, error: "Apps Script devolvió un índice de días inválido." };
    }
  })().finally(() => { dayIndexReads.delete(sheet); });
  dayIndexReads.set(sheet, pending);
  return pending;
}

export async function readOperationAudit(operationId: string): Promise<{
  ok: boolean;
  status: "confirmada" | "iniciada" | "conflicto" | "no_encontrada";
  row?: number;
  color?: string | null;
  tagged?: boolean;
  revision?: number;
}> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, status: "no_encontrada" };
  const result = await pull(`${url}?operation=${encodeURIComponent(operationId)}`);
  if (!result.ok) return { ok: false, status: "no_encontrada" };
  try {
    const parsed = JSON.parse(result.text) as { ok?: boolean; status?: string; row?: number; color?: string | null; tagged?: boolean; revision?: number };
    const statuses = ["confirmada", "iniciada", "conflicto", "no_encontrada"] as const;
    if (parsed.ok !== true || !statuses.includes(parsed.status as (typeof statuses)[number])) return { ok: false, status: "no_encontrada" };
    return { ok: true, status: parsed.status as (typeof statuses)[number], row: parsed.row, color: parsed.color, tagged: parsed.tagged, revision: parsed.revision };
  } catch {
    return { ok: false, status: "no_encontrada" };
  }
}

export async function storeScriptUrl(raw: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const url = scriptUrl(raw);
  if (!url) {
    return { ok: false, error: "La URL tiene que ser la de la aplicación web y terminar en /exec. No pegues la del editor ni la que termina en /dev." };
  }
  const ping = await pull(`${url}?ping=1`);
  if (!ping.ok) return { ok: false, error: googleMessage(ping.error, "") };
  const checked = readScriptAnswer(ping.text);
  if (!checked.ok) return checked;
  const sql = await getSql();
  await sql`
    insert into app_config (key, value) values (${KEY}, ${url})
    on conflict (key) do update set value = excluded.value
  `;
  await mkdir("/tmp", { recursive: true });
  await writeFile(FILE, url);
  resetScriptCache();
  return { ok: true };
}

export function scriptUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim().replace(/\s+/g, "").replace(/\/+$/, ""));
    if (url.protocol !== "https:" || url.hostname !== "script.google.com") return null;
    if (!/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)) return null;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

export async function readScriptText(
  fresh = false,
): Promise<{ ok: true; text: string } | { ok: false; error: string } | null> {
  if (fresh) {
    fingerprint = "";
    checkedAt = 0;
    readGen += 1;
    checking = false;
    lastError = "";
    return startRead();
  }
  await hydrateCache();
  if (textCache.includes("--- Sheet:")) {
    void revalidate();
    return { ok: true, text: textCache };
  }
  if (lastError && Date.now() - lastErrorAt < 12_000) return { ok: false, error: lastError };
  if (!reading || readingGen !== readGen) return startRead();
  return reading;
}

function revalidate(): void {
  if (checking || reading || Date.now() - checkedAt < 30_000) return;
  checkedAt = Date.now();
  checking = true;
  void startRead().finally(() => {
    checking = false;
  });
}

export function cachedScriptText(): string {
  return textCache;
}

export async function readScriptSheet(sheet: SheetId, day?: string, fresh = false): Promise<{ ok: true; text: string; version?: string } | { ok: false; error: string } | null> {
  const targetedKey = `${sheet}|${day ?? ""}`;
  const cachedTarget = targetedCache.get(targetedKey);
  if (!fresh && cachedTarget && Date.now() - cachedTarget.at < TARGETED_CACHE_TTL) return cachedTarget.result;
  const inFlight = targetedReads.get(targetedKey);
  if (inFlight) return inFlight;
  const pending = readScriptSheetRemote(sheet, day, targetedKey);
  targetedReads.set(targetedKey, pending);
  try {
    return await pending;
  } finally {
    targetedReads.delete(targetedKey);
  }
}

async function readScriptSheetRemote(sheet: SheetId, day: string | undefined, targetedKey: string): Promise<{ ok: true; text: string; version?: string } | { ok: false; error: string } | null> {
  const url = await getScriptUrl();
  if (!url) return null;
  if (supportsSheetExport === null) {
    const ping = await pull(`${url}?ping=1`);
    if (!ping.ok) return { ok: false, error: "No se pudo comprobar el soporte de sincronización por pestaña." };
    try {
      supportsSheetExport = (JSON.parse(ping.text) as { sheetExport?: number }).sheetExport === 1;
    } catch {
      supportsSheetExport = false;
    }
  }
  if (!supportsSheetExport) {
    return { ok: false, error: "Apps Script aún no ofrece lectura por pestaña. Publicá la nueva versión para activar la sincronización rápida." };
  }
  const params = new URLSearchParams({ sheet: sheetNameForId(sheet) });
  if ((sheet === "envios" || sheet === "armados") && day) params.set("day", day);
  const result = await pull(`${url}?${params.toString()}`);
  if (!result.ok) return result;
  const markers = [...result.text.matchAll(/^--- Sheet: (.*) ---$/gm)];
  const names = markers.map((marker) => marker[1]?.trim() ?? "");
  const expected = sheetNameForId(sheet);
  const validDependency = sheet === "envios" && names.length === 2 && names.includes("LISTA DE PRECIOS");
  if (!names.includes(expected) || (names.length !== 1 && !validDependency)) {
    return { ok: false, error: "Apps Script aún no ofrece lectura por pestaña. Publicá la nueva versión para activar la sincronización rápida." };
  }
  const nextFingerprint = result.text.match(/^--- Fingerprint: (.+) ---$/m)?.[1]?.trim();
  if (nextFingerprint && isNewerFingerprint(nextFingerprint, fingerprint)) fingerprint = nextFingerprint;
  const answer = { ok: true as const, text: result.text, version: nextFingerprint };
  targetedCache.set(targetedKey, { at: Date.now(), result: answer });
  return answer;
}

function sheetNameForId(sheet: SheetId): string {
  const names: Record<SheetId, string> = {
    precios: "LISTA DE PRECIOS",
    envios: "ENVIOS INTERIOR",
    armados: "MUEBLES ARMADOS",
  };
  return names[sheet];
}

function isNewerFingerprint(next: string, current: string): boolean {
  if (!current || current === "loaded") return true;
  const nextVersion = Number(next.split("|")[0]);
  const currentVersion = Number(current.split("|")[0]);
  if (Number.isFinite(nextVersion) && Number.isFinite(currentVersion)) return nextVersion >= currentVersion;
  return true;
}

export type IncrementalEvent = FastRow & {
  id?: string;
  revision?: string;
  day?: string;
  trans?: string;
  kind?: string;
  beforeColor?: string | null;
  afterColor?: string | null;
};

export async function pollScriptVersion(since?: string): Promise<{ changed: boolean; version?: string; events?: IncrementalEvent[] }> {
  const url = await getScriptUrl();
  if (!url || checking || reading || Date.now() - lastPollAt < 1_800) return { changed: false };
  checking = true;
  lastPollAt = Date.now();
  try {
    const feed = await pull(`${url}?events=1${since ? `&since=${encodeURIComponent(since)}` : ""}`);
    if (!feed.ok) return { changed: false };
    const parsed = JSON.parse(feed.text) as { fingerprint?: unknown; version?: unknown; sheetExport?: number; events?: IncrementalEvent[] };
    if (!parsed.fingerprint) {
      const ping = await pull(`${url}?ping=1`);
      if (!ping.ok) return { changed: false };
      const legacy = JSON.parse(ping.text) as { fingerprint?: unknown; sheetExport?: number };
      supportsSheetExport = legacy.sheetExport === 1;
      const legacyVersion = String(legacy.fingerprint ?? "");
      if (!legacyVersion) return { changed: false };
      if (isNewerFingerprint(legacyVersion, fingerprint)) {
        fingerprint = legacyVersion;
        targetedCache.clear();
      }
      return { changed: Boolean(since && legacyVersion !== since && isNewerFingerprint(legacyVersion, since)), version: legacyVersion, events: [] };
    }
    supportsSheetExport = true;
    const next = String(parsed.fingerprint ?? "");
    if (!next) return { changed: false };
    if (isNewerFingerprint(next, fingerprint)) {
      fingerprint = next;
      targetedCache.clear();
    }
    return {
      changed: Boolean(since && next !== since && isNewerFingerprint(next, since)),
      version: next,
      events: Array.isArray(parsed.events) ? parsed.events : [],
    };
  } catch {
    return { changed: false };
  } finally {
    checking = false;
  }
}

export type FastRow = { row: number; values: string[]; mark?: string; name?: string; bg?: string };

export async function pullFastUpdate(): Promise<
  { kind: "same" } | { kind: "full" } | { kind: "tail"; rows: FastRow[]; events: FastRow[] } | { kind: "skip" }
> {
  const url = await getScriptUrl();
  if (!url || !textCache.includes("--- Sheet:")) return { kind: "skip" };
  if (checking || reading) return { kind: "same" };
  if (!fingerprint || Date.now() - checkedAt < 8_000) return { kind: "same" };
  checking = true;
  checkedAt = Date.now();
  try {
    const ping = await pull(`${url}?ping=1`);
    if (!ping.ok) return { kind: "same" };
    let parsed: { ok?: boolean; fast?: number; fingerprint?: unknown };
    try {
      parsed = JSON.parse(ping.text) as { ok?: boolean; fast?: number; fingerprint?: unknown };
    } catch {
      return { kind: "same" };
    }
    const next = String(parsed.fingerprint ?? "");
    if (!parsed.fast) {
      if (next) fingerprint = next;
      return { kind: "same" };
    }
    if (fingerprint === "loaded") {
      fingerprint = next || "loaded";
      const tail = await pull(`${url}?tail=1`);
      if (!tail.ok || !tail.text.trim().startsWith("{")) return { kind: "same" };
      const body = JSON.parse(tail.text) as { fingerprint?: unknown; rows?: FastRow[]; events?: FastRow[] };
      if (body.fingerprint) fingerprint = String(body.fingerprint);
      return { kind: "tail", rows: body.rows ?? [], events: body.events ?? [] };
    }
    if (next && next === fingerprint) return { kind: "same" };
    const tail = await pull(`${url}?tail=1`);
    if (!tail.ok || !tail.text.trim().startsWith("{")) return { kind: "same" };
    const body = JSON.parse(tail.text) as { fingerprint?: unknown; rows?: FastRow[]; events?: FastRow[] };
    fingerprint = String(body.fingerprint ?? next);
    return { kind: "tail", rows: body.rows ?? [], events: body.events ?? [] };
  } catch {
    return { kind: "same" };
  } finally {
    checking = false;
  }
}

function startRead(): Promise<{ ok: true; text: string } | { ok: false; error: string } | null> {
  const gen = readGen;
  const run: Promise<{ ok: true; text: string } | { ok: false; error: string } | null> = (async () => {
    const result = await readOnce(gen);
    if (gen !== readGen) return readScriptText();
    return result;
  })();
  reading = run;
  readingGen = gen;
  void run.finally(() => {
    if (reading === run) reading = null;
  });
  return run;
}

async function readOnce(gen: number): Promise<{ ok: true; text: string } | { ok: false; error: string } | null> {
  const url = await getScriptUrl();
  if (!url) return null;
  if (textCache.includes("--- Sheet:") && fingerprint) {
    const ping = await pull(`${url}?ping=1`);
    if (gen !== readGen) return null;
    if (!ping.ok) return fail(googleMessage(ping.error, ""));
    const checked = readScriptAnswer(ping.text);
    if (!checked.ok) return fail(checked.error);
    let next = "";
    try {
      next = String((JSON.parse(ping.text) as { fingerprint?: unknown }).fingerprint ?? "");
    } catch {
      return fail("Apps Script no respondió el control. Revisá que el acceso sea Cualquier persona.");
    }
    if (fingerprint === "loaded" && next && Date.now() - cachedAt < 20_000) {
      fingerprint = next;
      return { ok: true, text: textCache };
    }
    if (next && next === fingerprint) return { ok: true, text: textCache };
  }
  const full = await pull(url);
  if (gen !== readGen) return null;
  if (!full.ok) return fail(googleMessage(full.error, ""));
  if (!full.text.includes("--- Sheet:")) {
    const answered = readScriptAnswer(full.text);
    if (!answered.ok) return fail(answered.error);
    return fail(googleMessage("", full.text));
  }
  const stamp = full.text.match(/--- Fingerprint: (.+) ---/);
  fingerprint = stamp?.[1]?.trim() || "loaded";
  textCache = full.text;
  cachedAt = Date.now();
  lastError = "";
  void persistCache(full.text);
  return { ok: true, text: full.text };
}

function fail(error: string): { ok: false; error: string } {
  lastError = error;
  lastErrorAt = Date.now();
  return { ok: false, error };
}

function hydrateCache(): Promise<void> {
  if (textCache.includes("--- Sheet:")) return Promise.resolve();
  if (hydrating) return hydrating;
  hydrating = (async () => {
    try {
      const file = await readFile(CACHE_FILE, "utf8");
      if (file.includes("--- Sheet:")) {
        textCache = file;
        cachedAt = Date.now();
        return;
      }
    } catch {
      // No file yet.
    }
    if (onNetlify()) return;
    try {
      const sql = await getSql();
      const rows = await sql<{ value: string }>`select value from app_config where key = ${CACHE_KEY}`;
      const value = rows[0]?.value ?? "";
      if (value.includes("--- Sheet:")) {
        textCache = value;
        cachedAt = Date.now();
        await mkdir("/tmp", { recursive: true });
        await writeFile(CACHE_FILE, value);
      }
    } catch {
      // The database is optional. The next read comes from Google.
    }
  })().finally(() => {
    hydrating = null;
  });
  return hydrating;
}

async function persistCache(text: string): Promise<void> {
  try {
    await mkdir("/tmp", { recursive: true });
    await writeFile(CACHE_FILE, text);
  } catch {
    // The preview still has the copy in memory.
  }
  if (onNetlify()) return;
  try {
    const sql = await getSql();
    await sql`
      insert into app_config (key, value) values (${CACHE_KEY}, ${text})
      on conflict (key) do update set value = excluded.value
    `;
  } catch {
    // A database miss only slows the next cold start.
  }
}

async function pull(url: string): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const authorizedUrl = withScriptToken(url);
  if (!authorizedUrl) return { ok: false, error: missingScriptTokenError() };
  try {
    const response = await fetch(authorizedUrl, { redirect: "follow", signal: AbortSignal.timeout(onNetlify() ? 30_000 : 75_000) });
    const text = await response.text();
    if (!response.ok) return { ok: false, error: "Apps Script no respondió. Probá de nuevo en un momento." };
    return { ok: true, text };
  } catch {
    return { ok: false, error: "No se pudo llegar a Apps Script." };
  }
}

function readScriptAnswer(text: string): { ok: true } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (trimmed.startsWith("<")) return { ok: false, error: googleMessage("", trimmed) };
  try {
    const parsed = JSON.parse(trimmed) as { ok?: boolean; fingerprint?: unknown; error?: string };
    if (parsed.ok === false) return { ok: false, error: parsed.error || "El script falló al leer la hoja." };
    if (parsed.ok === true || typeof parsed.fingerprint === "string") return { ok: true };
  } catch {
    if (trimmed.includes("--- Sheet:")) return { ok: true };
  }
  return { ok: false, error: googleMessage("", trimmed) };
}

function googleMessage(error: string, body: string): string {
  const blob = `${error}\n${body}`.toLowerCase();
  if (
    blob.includes("no se pudo llegar") ||
    blob.includes("timed out") ||
    blob.includes("timeout") ||
    blob.includes("exceeded maximum") ||
    blob.includes("tiempo de ejecución")
  ) {
    return "La hoja tardó demasiado en responder. Tocá Actualizar. Si pasa siempre, en Apps Script publicá una versión nueva: el código de ahora lee menos filas y guarda la última copia.";
  }
  if (blob.includes("does not exist") || blob.includes("page not found") || blob.includes("no existe")) {
    return "Esa URL de Apps Script no existe. En la hoja: Implementar, Gestionar implementaciones, copiá otra vez la que termina en /exec y reemplazala en Netlify.";
  }
  if (blob.includes("accounts.google.com") || blob.includes("servicelogin") || blob.includes("sign in") || blob.includes("iniciar sesión")) {
    return "Google pidió permiso. En la implementación, el acceso tiene que ser Cualquier persona. No abras esa URL en esta pantalla.";
  }
  if (error && !body) return error;
  return "Esa URL no conecta con la hoja. Usá la de la aplicación web, la que termina en /exec, con acceso Cualquier persona.";
}

export type ArmadoUpdate = {
  row: number;
  venta: string;
  sku: string;
  mueble: string;
  separado: string;
  estado: string;
};

export type SheetPaint = {
  row?: number;
  day?: string;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  color: string | null;
  tagged: boolean;
  expectedColor?: string | null;
  expectedTagged?: boolean;
  operationId?: string;
  actor?: string;
  beforeColor?: string | null;
  beforeTagged?: boolean;
};

type ScriptResult = { ok: true; row?: number; operationId?: string; overwritten?: boolean; color?: string | null; tagged?: boolean; revision?: number } | { ok: false; error: string; conflict?: boolean; operationId?: string; color?: string | null; tagged?: boolean; revision?: number };

export type ScriptBatchItemResult = {
  operationId: string;
  status: "applied" | "conflict" | "notFound" | "superseded" | "failed";
  ok: boolean;
  row?: number;
  color?: string | null;
  tagged?: boolean;
  revision?: number;
  idempotent?: boolean;
  error?: string;
};

export type ScriptBatchResult = { ok: true; results: ScriptBatchItemResult[] } | { ok: false; error: string };

export async function moveSheetRow(from: number, to: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "Conectá Apps Script para ordenar la hoja." };
  const ready = await ensureMove(url);
  if (!ready.ok) return ready;
  return postScript(url, JSON.stringify({ action: "move", from, to }), true);
}

async function ensureMove(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supportsMove) return { ok: true };
  const ping = await pull(`${url}?ping=1`);
  if (!ping.ok) return { ok: false, error: "No se pudo revisar el script de la hoja." };
  try {
    supportsMove = (JSON.parse(ping.text) as { move?: number }).move === 1;
  } catch {
    supportsMove = false;
  }
  if (!supportsMove) {
    return {
      ok: false,
      error: "La hoja todavía no reordena filas. En Apps Script: Implementar, Administrar implementaciones, Nueva versión.",
    };
  }
  return { ok: true };
}

export async function updateArmadoRow(input: ArmadoUpdate): Promise<{ ok: true } | { ok: false; error: string }> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "Conectá Apps Script para actualizar este armado." };
  return postScript(url, JSON.stringify({ action: "armado", ...input }));
}

export async function paintSheetRow(input: SheetPaint): Promise<ScriptResult> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "El color quedó en la app. Conectá Apps Script para pintarlo en la hoja." };
  const ready = await ensureLastWriteWins(url);
  if (!ready.ok) return ready;
  const hex = input.color ? (markById(input.color)?.sheet ?? "") : "";
  const body = JSON.stringify({
    row: input.row,
    cliente: input.cliente,
    mueble: input.mueble,
    trans: input.trans,
    venta: input.venta,
    expectedColor: input.expectedColor,
    expectedTagged: input.expectedTagged,
    operationId: input.operationId,
    color: input.color,
    tagged: input.tagged,
    actor: input.actor?.trim().replace(/\s+/g, " ").slice(0, 254) || "usuario",
    beforeColor: input.beforeColor ?? input.expectedColor ?? null,
    beforeTagged: input.beforeTagged ?? input.expectedTagged ?? false,
    afterColor: input.color,
    afterTagged: input.tagged,
    muebleColor: hex,
    nombreColor: input.color === "cancelado" ? hex : input.tagged && hex ? hex : "",
  });
  const posted = await postScript(url, body);
  if (posted.ok || ("conflict" in posted && posted.conflict)) resetScriptCache();
  return posted;
}

export type SheetNota = {
  row?: number;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  nota: string;
};

let supportsNota: boolean | null = null;

async function ensureNota(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supportsNota === true) return { ok: true };
  const ping = await pull(`${url}?ping=1`);
  if (!ping.ok) return { ok: false, error: "No se pudo revisar el script de la hoja." };
  try {
    supportsNota = (JSON.parse(ping.text) as { nota?: number }).nota === 1;
  } catch {
    supportsNota = false;
  }
  return supportsNota
    ? { ok: true }
    : { ok: false, error: "La hoja todavía no guarda notas. En Apps Script: Implementar, Administrar implementaciones, Nueva versión." };
}

/** Escribe la nota libre en la columna F de la fila exacta (acción "nota"). */
export async function writeSheetNota(input: SheetNota): Promise<{ ok: true; row?: number; nota?: string } | { ok: false; error: string }> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "Conectá Apps Script para guardar la nota en la hoja." };
  const ready = await ensureNota(url);
  if (!ready.ok) return ready;
  const posted = await postScript(url, JSON.stringify({
    action: "nota",
    row: input.row,
    cliente: input.cliente,
    mueble: input.mueble,
    trans: input.trans,
    venta: input.venta,
    nota: input.nota.replace(/\s+/g, " ").trim().slice(0, 500),
  }));
  if (posted.ok) {
    resetScriptCache();
    return { ok: true, row: posted.row, nota: input.nota.replace(/\s+/g, " ").trim().slice(0, 500) };
  }
  return { ok: false, error: posted.ok === false ? posted.error : "La hoja no confirmó la nota." };
}

export type VueltaFila = {
  row: number;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  tildada: boolean;
};

export type ArmarVueltaResult =
  | {
      ok: true;
      titulo: string;
      separadorRow: number;
      tildadas: number[];
      noTildadas: number[];
      mapa: Record<string, { cliente: string; mueble: string; trans: string; venta: string }>;
      revision: number;
    }
  | { ok: false; error: string };

let supportsArmarVuelta: boolean | null = null;

async function ensureArmarVuelta(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supportsArmarVuelta === true) return { ok: true };
  const ping = await pull(`${url}?ping=1`);
  if (!ping.ok) return { ok: false, error: "No se pudo revisar el script de la hoja." };
  try {
    supportsArmarVuelta = (JSON.parse(ping.text) as { armarVuelta?: number }).armarVuelta === 1;
  } catch {
    supportsArmarVuelta = false;
  }
  return supportsArmarVuelta
    ? { ok: true }
    : { ok: false, error: "La hoja todavía no arma vueltas. En Apps Script: Implementar, Administrar implementaciones, Nueva versión." };
}

/**
 * Arma la vuelta en Sheets (acción "armarVuelta"): mueve las filas
 * tildadas arriba, inserta el separador azul y devuelve el nuevo mapa
 * de filas. Timeout amplio: reordenar puede tardar más que pintar.
 */
export async function armarVueltaEnHoja(titulo: string, filas: VueltaFila[]): Promise<ArmarVueltaResult> {
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "Conectá Apps Script para armar la vuelta en la hoja." };
  const token = scriptToken();
  if (!token) return { ok: false, error: missingScriptTokenError() };
  const ready = await ensureArmarVuelta(url);
  if (!ready.ok) return ready;
  try {
    const first = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token, action: "armarVuelta", titulo, filas }),
      signal: AbortSignal.timeout(60_000),
    });
    const location = first.headers.get("location");
    const response = location ? await fetch(location, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(60_000) }) : first;
    const text = await response.text();
    if (text.trim().startsWith("<")) return { ok: false, error: googleMessage("", text) };
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return { ok: false, error: "Apps Script no devolvió una respuesta válida al armar la vuelta." };
    const parsed = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    if (parsed.ok !== true) {
      return { ok: false, error: typeof parsed.error === "string" && parsed.error ? parsed.error : "La hoja no pudo armar la vuelta." };
    }
    resetScriptCache();
    return {
      ok: true,
      titulo: String(parsed.titulo ?? titulo),
      separadorRow: Number(parsed.separadorRow ?? 0),
      tildadas: Array.isArray(parsed.tildadas) ? parsed.tildadas.map(Number) : [],
      noTildadas: Array.isArray(parsed.noTildadas) ? parsed.noTildadas.map(Number) : [],
      mapa: (parsed.mapa ?? {}) as ArmarVueltaResult extends { mapa: infer M } ? M : never,
      revision: Number(parsed.revision ?? 0),
    };
  } catch {
    return { ok: false, error: "No se pudo confirmar el armado de la vuelta. Revisá la hoja antes de reintentar." };
  }
}

export async function paintSheetBatch(inputs: SheetPaint[]): Promise<ScriptBatchResult> {
  if (!inputs.length || inputs.length > 50) return { ok: false, error: "El lote debe incluir entre 1 y 50 pedidos." };
  const url = await getScriptUrl();
  if (!url) return { ok: false, error: "Conectá Apps Script para sincronizar los estados pendientes." };
  const token = scriptToken();
  if (!token) return { ok: false, error: missingScriptTokenError() };
  const lastWriteReady = await ensureLastWriteWins(url);
  if (!lastWriteReady.ok) return lastWriteReady;
  if (!supportsPaintBatch) {
    const ping = await pull(`${url}?ping=1`);
    if (!ping.ok) return { ok: false, error: "No se pudo comprobar la versión batch de Apps Script." };
    try { supportsPaintBatch = (JSON.parse(ping.text) as { batchPaint?: number }).batchPaint === 1; } catch { supportsPaintBatch = false; }
  }
  if (!supportsPaintBatch) return { ok: false, error: "El pintado por lote requiere publicar la nueva versión de Apps Script." };
  const seen = new Set<string>();
  for (const item of inputs) {
    if (!item.operationId?.trim() || seen.has(item.operationId)) return { ok: false, error: "Cada operación del lote requiere un operationId único." };
    if (!item.day?.trim()) return { ok: false, error: "Cada operación del lote requiere un día de envío válido." };
    seen.add(item.operationId);
  }
  const operations = inputs.map((input) => {
    const hex = input.color ? (markById(input.color)?.sheet ?? "") : "";
    return {
      row: input.row,
      day: input.day,
      cliente: input.cliente,
      mueble: input.mueble,
      trans: input.trans,
      venta: input.venta,
      color: input.color,
      tagged: input.tagged,
      expectedColor: input.expectedColor,
      expectedTagged: input.expectedTagged,
      strictExpected: true,
      operationId: input.operationId,
      actor: input.actor?.trim().replace(/\s+/g, " ").slice(0, 254) || "usuario",
      beforeColor: input.beforeColor ?? input.expectedColor ?? null,
      beforeTagged: input.beforeTagged ?? input.expectedTagged ?? false,
      muebleColor: hex,
      nombreColor: input.color === "cancelado" ? hex : input.tagged && hex ? hex : "",
    };
  });
  try {
    const first = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ token, action: "paintBatch", operations }),
      signal: AbortSignal.timeout(60_000),
    });
    const location = first.headers.get("location");
    const response = location ? await fetch(location, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(60_000) }) : first;
    const text = await response.text();
    if (text.trim().startsWith("<")) {
      // Google cortó la ejecución (p. ej. Inactivity Timeout): devolver
      // error controlado, nunca propagar el HTML como excepción.
      return { ok: false, error: googleMessage("", text) };
    }
    const parsed = readPaintBatchResult(text);
    if (parsed.ok) {
      const expectedIds = new Set(inputs.map((input) => input.operationId));
      const resultIds = new Set(parsed.results.map((result) => result.operationId));
      if (parsed.results.length !== inputs.length || resultIds.size !== inputs.length || [...resultIds].some((id) => !expectedIds.has(id))) {
        return { ok: false, error: "Apps Script no devolvió exactamente un resultado por operación; reintentá el lote con los mismos IDs idempotentes." };
      }
      resetScriptCache();
    }
    return parsed;
  } catch {
    return { ok: false, error: "No se pudo confirmar el lote. Reintentá; los operationId hacen idempotente el reenvío." };
  }
}

function readPaintBatchResult(text: string): ScriptBatchResult {
  const trimmed = text.trim();
  // Si Google corta la ejecución (p. ej. "Inactivity Timeout") responde
  // una página HTML en vez del JSON: no filtrarla como error crudo.
  if (trimmed.startsWith("<")) {
    return { ok: false, error: googleMessage("", trimmed) };
  }
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, error: "Apps Script no devolvió una respuesta batch válida." };
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as { ok?: boolean; error?: string; results?: unknown };
    if (parsed.ok !== true || !Array.isArray(parsed.results)) return { ok: false, error: parsed.error || "Apps Script no confirmó el lote." };
    const results: ScriptBatchItemResult[] = [];
    for (const raw of parsed.results) {
      if (!raw || typeof raw !== "object") return { ok: false, error: "Apps Script devolvió un resultado batch incompleto." };
      const item = raw as Record<string, unknown>;
      const statuses = ["applied", "conflict", "notFound", "superseded", "failed"];
      if (typeof item.operationId !== "string" || !statuses.includes(String(item.status)) || typeof item.ok !== "boolean") {
        return { ok: false, error: "Apps Script devolvió un resultado batch inválido." };
      }
      results.push({
        operationId: item.operationId,
        status: item.status as ScriptBatchItemResult["status"],
        ok: item.ok,
        row: typeof item.row === "number" ? item.row : undefined,
        color: typeof item.color === "string" ? item.color : item.color === null ? null : undefined,
        tagged: typeof item.tagged === "boolean" ? item.tagged : undefined,
        revision: typeof item.revision === "number" && Number.isSafeInteger(item.revision) ? item.revision : undefined,
        idempotent: item.idempotent === true,
        error: typeof item.error === "string" ? item.error : undefined,
      });
    }
    return { ok: true, results };
  } catch {
    return { ok: false, error: "Apps Script devolvió una respuesta batch ilegible." };
  }
}

async function ensureLastWriteWins(url: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (supportsLastWriteWins) return { ok: true };
  const ping = await pull(`${url}?ping=1`);
  if (!ping.ok) return { ok: false, error: "No se pudo comprobar la versión del script de la hoja." };
  try {
    const capabilities = JSON.parse(ping.text) as { lastWriteWins?: number; durableAudit?: number };
    supportsLastWriteWins = capabilities.lastWriteWins === 1 && capabilities.durableAudit === 1;
  } catch {
    supportsLastWriteWins = false;
  }
  return supportsLastWriteWins
    ? { ok: true }
    : { ok: false, error: "La sobrescritura ordenada y la auditoría durable requieren publicar la nueva versión de Apps Script." };
}

async function postScript(
  url: string,
  body: string,
  strict = false,
): Promise<ScriptResult> {
  const token = scriptToken();
  if (!token) return { ok: false, error: missingScriptTokenError() };
  let authorizedBody = body;
  try {
    const parsedBody = JSON.parse(body) as Record<string, unknown>;
    authorizedBody = JSON.stringify({ ...parsedBody, token });
  } catch {
    return { ok: false, error: "No se pudo preparar la sincronización con la hoja." };
  }
  try {
    const first = await fetch(url, {
      method: "POST",
      redirect: "manual",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: authorizedBody,
      signal: AbortSignal.timeout(20_000),
    });
    const location = first.headers.get("location");
    const response = location
      ? await fetch(location, { method: "GET", redirect: "follow", signal: AbortSignal.timeout(20_000) })
      : first;
    const text = await response.text();
    return strict ? readMoveResult(text) : readPaintResult(text);
  } catch {
    return { ok: false, error: strict ? "No se pudo ordenar la hoja. Probá de nuevo." : "No se pudo pintar la hoja. Probá de nuevo." };
  }
}

function readMoveResult(text: string): { ok: true } | { ok: false; error: string } {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as { ok?: boolean; error?: string; moved?: number; row?: number };
      if (parsed.ok === true && parsed.moved === 1) return { ok: true };
      if (parsed.ok === true && parsed.row) {
        return {
          ok: false,
          error: "Esa versión del script pinta la fila, no la mueve. En Apps Script: Implementar, Administrar implementaciones, Nueva versión.",
        };
      }
      if (parsed.ok === true) return { ok: true };
      return { ok: false, error: parsed.error || "La hoja no movió la fila." };
    } catch {
      // The answer was not the script's confirmation.
    }
  }
  return {
    ok: false,
    error: "La hoja no confirmó el orden. Publicá una versión nueva del script.",
  };
}

function readPaintResult(text: string): ScriptResult {
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(trimmed.slice(start, end + 1)) as { ok?: boolean; row?: number; conflict?: boolean; error?: string; operationId?: string; overwritten?: boolean; color?: string | null; tagged?: boolean; revision?: number };
      if (parsed.ok) {
        if (typeof parsed.revision !== "number" || !Number.isSafeInteger(parsed.revision) || parsed.revision < 0) {
          return { ok: false, error: "Apps Script confirmó el cambio sin revisión monotónica. Publicá la nueva versión del script." };
        }
        return { ok: true, row: parsed.row, operationId: parsed.operationId, overwritten: parsed.overwritten, color: parsed.color, tagged: parsed.tagged, revision: parsed.revision };
      }
      if (parsed.ok === false) return { ok: false, error: parsed.error || "No se pudo pintar la fila.", conflict: parsed.conflict === true, operationId: parsed.operationId, color: parsed.color, tagged: parsed.tagged, revision: parsed.revision };
    } catch {
      // Google sometimes wraps the real answer in HTML after the script already ran.
    }
  }
  const lower = trimmed.toLowerCase();
  if (lower.includes("accounts.google.com") || lower.includes("sign in") || lower.includes("iniciar sesión")) {
    return { ok: false, error: "Google pidió permiso. La implementación tiene que ser Cualquier persona." };
  }
  return { ok: false, error: "Apps Script no confirmó el cambio. Actualizá la hoja y volvé a probar." };
}
