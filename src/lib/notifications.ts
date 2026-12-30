import type { Envio } from "./workbook-types";

export type NotificationKind = "nuevo" | "cancelado" | "armado";

export type AppNotification = {
  id: string;
  kind: NotificationKind;
  day: string;
  trans: string;
  count: number;
  sku?: string;
  mueble?: string;
  venta?: string;
  createdAt: string;
  read: boolean;
  originSessionId?: string;
};

export type NotificationSync = {
  baseline: boolean;
  notifications: AppNotification[];
};

const STORAGE_KEY = "pys-notifications-v1";
const DISMISSED_STORAGE_KEY = "pys-notifications-dismissed-v1";
const SNOOZED_STORAGE_KEY = "pys-notifications-snoozed-v1";
const CANCELLED_WORD = /\bCANCELAD[OA]\b/i;

function clean(value: string | undefined | null) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("es-AR");
}

export function isCancelledEnvio(row: Pick<Envio, "mueble" | "marcaHoja" | "estado">) {
  return clean(row.marcaHoja) === "CANCELADO" || CANCELLED_WORD.test(`${row.mueble} ${row.estado}`);
}

function skuFrom(mueble: string) {
  return mueble.match(/\b(?:SKU\s*:\s*)?([A-Z]{2,}-\d+)\b/i)?.[1]?.toUpperCase() ?? "";
}

function stableNotificationHash(value: string) {
  let first = 2166136261;
  let second = 2246822519;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ (code + index), 2246822519);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

function boundedNotificationId(kind: NotificationKind, identity: string) {
  const candidate = `${kind}|${identity}`;
  if (new TextEncoder().encode(candidate).byteLength <= 400) return candidate;
  return `${kind}|hash-${stableNotificationHash(identity)}`;
}

function furnitureName(mueble: string) {
  return mueble
    .replace(/^\s*SKU\s*:\s*[A-Z]{2,}-\d+\s*[-.:]?\s*/i, "")
    .replace(/\s+\bCANCELAD[OA]\b(?:\s+POR\s+(?:EL|LA)\s+[^,;|]+)?\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function argentinaDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

export function notificationDayLabel(day: string) {
  const date = day.match(/\b(\d{1,2})\s+DE\s+([A-Z]+)\b/i);
  if (!date) return day || "Sin día";
  const months: Record<string, number> = {
    ENERO: 1, FEBRERO: 2, MARZO: 3, ABRIL: 4, MAYO: 5, JUNIO: 6,
    JULIO: 7, AGOSTO: 8, SEPTIEMBRE: 9, OCTUBRE: 10, NOVIEMBRE: 11, DICIEMBRE: 12,
  };
  const year = new Date().getFullYear();
  const candidate = `${year}-${String(months[clean(date[2])] ?? 0).padStart(2, "0")}-${String(Number(date[1])).padStart(2, "0")}`;
  return candidate === argentinaDay() ? "Hoy" : `${date[1]}/${String(months[clean(date[2])] ?? "").padStart(2, "0")}`;
}

type ArmadoEvent = { id?: unknown; day?: unknown; values?: unknown; row?: unknown; kind?: unknown };

export function armadoNotificationFromEvent(event: ArmadoEvent): AppNotification | null {
  if (event.kind !== "armado") return null;
  const sources = [event.values, event.row];
  const field = (keys: string[], index: number) => {
    for (const source of sources) {
      if (Array.isArray(source) && typeof source[index] === "string" && source[index].trim()) return source[index].trim();
      if (source && typeof source === "object") {
        const record = source as Record<string, unknown>;
        for (const key of keys) if (typeof record[key] === "string" && record[key].trim()) return record[key].trim();
      }
    }
    return "";
  };
  const day = typeof event.day === "string" ? event.day.trim() : "";
  const venta = field(["venta", "Venta", "VENTA"], 0);
  const rawMueble = field(["mueble", "Mueble", "MUEBLE"], 1);
  const sku = field(["sku", "SKU"], -1) || skuFrom(rawMueble);
  const numericDate = /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/.exec(day);
  const parsedNumeric = numericDate
    ? new Date(Number(numericDate[3].length === 2 ? `20${numericDate[3]}` : numericDate[3]), Number(numericDate[2]) - 1, Number(numericDate[1]))
    : null;
  const validNumeric = Boolean(parsedNumeric && parsedNumeric.getFullYear() === Number(numericDate?.[3].length === 2 ? `20${numericDate[3]}` : numericDate?.[3]) && parsedNumeric.getMonth() === Number(numericDate?.[2]) - 1 && parsedNumeric.getDate() === Number(numericDate?.[1]));
  const realDay = /^\d{4}-\d{2}-\d{2}$/.test(day)
    ? !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day
    : validNumeric || /\b\d{1,2}\s+DE\s+(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)\b/i.test(day);
  if (!realDay || (!venta && !rawMueble)) return null;
  const identity = [event.id, event.row, venta, rawMueble, day]
    .map((value) => typeof value === "string" || typeof value === "number" ? String(value).trim() : JSON.stringify(value ?? ""))
    .join("|");
  return {
    id: boundedNotificationId("armado", identity), kind: "armado", day, trans: "", count: 1,
    ...(sku ? { sku } : {}), ...(rawMueble ? { mueble: furnitureName(rawMueble) } : {}),
    ...(venta ? { venta } : {}), createdAt: new Date().toISOString(), read: false,
  };
}

function rowComposite(row: Envio) {
  return [row.day, row.cliente, skuFrom(row.mueble) || row.mueble, row.trans].map(clean).join("|");
}

function matchEnvioSnapshots(previous: Envio[], next: Envio[]) {
  const matched = new Map<Envio, Envio>();
  const unmatchedPrevious = new Set(previous);
  const countSales = (rows: Envio[]) => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const sale = clean(row.venta);
      if (sale) counts.set(sale, (counts.get(sale) ?? 0) + 1);
    }
    return counts;
  };
  const previousSales = countSales(previous);
  const nextSales = countSales(next);
  const previousUniqueSales = new Map(
    previous.filter((row) => {
      const sale = clean(row.venta);
      return sale && previousSales.get(sale) === 1;
    }).map((row) => [clean(row.venta), row]),
  );

  for (const row of next) {
    const sale = clean(row.venta);
    const old = sale && nextSales.get(sale) === 1 ? previousUniqueSales.get(sale) : undefined;
    if (old) {
      matched.set(row, old);
      unmatchedPrevious.delete(old);
    }
  }

  const matchRemainingBy = (keyFor: (row: Envio) => string, accepts: (old: Envio, row: Envio) => boolean = () => true) => {
    const oldByKey = new Map<string, Envio[]>();
    for (const old of unmatchedPrevious) {
      const key = keyFor(old);
      if (!key) continue;
      const bucket = oldByKey.get(key) ?? [];
      bucket.push(old);
      oldByKey.set(key, bucket);
    }
    for (const row of next) {
      if (matched.has(row)) continue;
      const key = keyFor(row);
      if (!key) continue;
      const old = oldByKey.get(key)?.find((candidate) => unmatchedPrevious.has(candidate) && accepts(candidate, row));
      if (!old) continue;
      matched.set(row, old);
      unmatchedPrevious.delete(old);
    }
  };

  // Match the same order despite text corrections, then preserve physical-row identity as a fallback.
  matchRemainingBy(rowComposite, (old, row) => {
    const oldSale = clean(old.venta);
    const nextSale = clean(row.venta);
    return !oldSale || !nextSale || oldSale === nextSale;
  });
  matchRemainingBy(
    (row) => row.sheetRow > 0 ? String(row.sheetRow) : "",
    (old, row) => {
      const oldSale = clean(old.venta);
      const nextSale = clean(row.venta);
      return !oldSale || !nextSale || oldSale === nextSale;
    },
  );

  return matched;
}

function eventId(kind: NotificationKind, row: Envio) {
  return boundedNotificationId(kind, `${row.day}|${row.trans}|${clean(row.venta)}|${clean(row.mueble)}`);
}

export function notificationEventId(kind: NotificationKind, row: Envio) {
  return eventId(kind, row);
}

export function compareEnvioSnapshots(previous: Envio[], next: Envio[]): AppNotification[] {
  const oldByRow = matchEnvioSnapshots(previous, next);
  const events: AppNotification[] = [];
  const now = new Date().toISOString();
  // Un cambio de orden/identidad puede dejar muchas filas sin pareja. Solo
  // aceptamos altas hasta el crecimiento neto observado en la hoja.
  let newRowsRemaining = Math.max(0, next.length - previous.length);

  for (const row of next) {
    const old = oldByRow.get(row);
    const wasCancelled = old ? isCancelledEnvio(old) : false;
    const cancelled = isCancelledEnvio(row);
    if (!old) {
      const replacementInSameSheetRow = row.sheetRow > 0 && previous.some((candidate) =>
        candidate.sheetRow === row.sheetRow && clean(candidate.venta) !== clean(row.venta),
      );
      if (cancelled) {
        events.push({ id: eventId("cancelado", row), kind: "cancelado", day: row.day, trans: row.trans, count: 1, sku: skuFrom(row.mueble), mueble: furnitureName(row.mueble), venta: row.venta, createdAt: now, read: false });
      } else if (replacementInSameSheetRow || newRowsRemaining > 0) {
        events.push({ id: eventId("nuevo", row), kind: "nuevo", day: row.day, trans: row.trans, count: 1, sku: skuFrom(row.mueble), mueble: furnitureName(row.mueble), venta: row.venta, createdAt: now, read: false });
        if (newRowsRemaining > 0) newRowsRemaining -= 1;
      }
      continue;
    }
    if (!wasCancelled && cancelled) {
      events.push({ id: eventId("cancelado", row), kind: "cancelado", day: row.day, trans: row.trans, count: 1, sku: skuFrom(row.mueble), mueble: furnitureName(row.mueble), venta: row.venta, createdAt: now, read: false });
    }
  }

  return events;
}

export function groupNotifications(events: AppNotification[]) {
  const grouped = new Map<string, AppNotification>();
  for (const event of events) {
    if (event.kind === "cancelado") {
      grouped.set(event.id, event);
      continue;
    }
    const key = `${event.kind}|${event.day}|${event.trans}`;
    const current = grouped.get(key);
    if (current) current.count += event.count;
    else grouped.set(key, { ...event, id: key });
  }
  return [...grouped.values()];
}

function storageDay() {
  return argentinaDay();
}

export function readNotifications(): AppNotification[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null") as { day?: string; items?: AppNotification[] } | null;
    return parsed?.day === storageDay() && Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
}

export function writeNotifications(items: AppNotification[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ day: storageDay(), items: items.slice(0, 100) }));
  } catch {
    // La aplicación sigue mostrando el aviso aunque el navegador bloquee localStorage.
  }
}

export function readDismissedNotificationIds(): Set<string> {
  return readDayScopedIds(DISMISSED_STORAGE_KEY);
}

export function readSnoozedNotificationIds(): Set<string> {
  return readDayScopedIds(SNOOZED_STORAGE_KEY);
}

function readDayScopedIds(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || "null") as { day?: string; ids?: string[] } | null;
    return parsed?.day === storageDay() && Array.isArray(parsed.ids) ? new Set(parsed.ids) : new Set();
  } catch {
    return new Set();
  }
}

function writeDayScopedIds(key: string, ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify({ day: storageDay(), ids: [...ids].slice(-200) }));
  } catch {
    // La acción visual sigue funcionando aunque el navegador bloquee localStorage.
  }
}

export function snoozeNotification(id: string): Set<string> {
  const ids = readSnoozedNotificationIds();
  ids.add(id);
  writeDayScopedIds(SNOOZED_STORAGE_KEY, ids);
  return ids;
}

export function restoreSnoozedNotification(id: string): Set<string> {
  const ids = readSnoozedNotificationIds();
  ids.delete(id);
  writeDayScopedIds(SNOOZED_STORAGE_KEY, ids);
  return ids;
}

export function dismissNotification(id: string) {
  if (typeof window === "undefined") return;
  const dismissed = readDismissedNotificationIds();
  dismissed.add(id);
  writeDayScopedIds(DISMISSED_STORAGE_KEY, dismissed);
  restoreSnoozedNotification(id);
}

export function syncNotifications(previous: Envio[] | null, next: Envio[]) : NotificationSync {
  if (!previous) return { baseline: true, notifications: [] };
  return { baseline: false, notifications: groupNotifications(compareEnvioSnapshots(previous, next)) };
}
