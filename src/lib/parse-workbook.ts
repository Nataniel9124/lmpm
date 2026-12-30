import { SHEET_FILE_URL, type Caso, type StockRow, type Workbook } from "./workbook-types.ts";
import { extraMark, mergeMarks, nameCatalog } from "./mueble-extra.ts";

export { SHEET_FILE_URL } from "./workbook-types.ts";

const DAY_WORD = /^(LUNES|MARTES|MIERCOLES|MERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\b/;
const MONTH_WORD = "ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|OCTUBE|NOVIEMBRE|DICIEMBRE";

export function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function skuKey(value: string): string {
  return clean(value).toLocaleUpperCase("es").replace(/\s/g, "").replace(/_/g, "-");
}

export function extractSku(value: string): string {
  const text = clean(value);
  const match = /\b(?:SKU\s*[:]?\s*)?([A-Za-z]{2,}[-_][A-Za-z0-9]+)\b/i.exec(text);
  if (match?.[1]) return clean(match[1]).replace(/_/g, "-");
  const special = /\b(?:C160BL|OR[-_]?3122|LIBE\s*(?:30|40)\s*(?:BL|N))\b/i.exec(text);
  return special?.[0] ? clean(special[0]).replace(/_/g, "-").replace(/\s+/g, "") : "";
}

const BULTO_RULES: Array<{ match: RegExp; bultos: number }> = [
  { match: /\bMA[-_]5601[01]\b/i, bultos: 3 },
  { match: /PLACARD\s+ART\.?\s*24\s+PACK/i, bultos: 2 },
  { match: /PLACARD\s+ART\.?\s*26\s+PACK/i, bultos: 2 },
  { match: /\bC160BL\b/i, bultos: 2 },
  { match: /BOX\s+BENETHON\s+1\s*PL\b/i, bultos: 2 },
  { match: /BOX\s+BENETHON\s+2\s*PL\b/i, bultos: 2 },
  { match: /BOX\s+BENETHON\s+1\s+1\s*\/\s*2\s*PL\s*100\s*X\s*200/i, bultos: 2 },
  { match: /BOX\s+BENETHON\s+1\s*\/\s*2\s+200\s*X\s*200/i, bultos: 4 },
  { match: /\bOR[-_]?3122\b/i, bultos: 3 },
  { match: /\bLIBE\s*30\s*(?:BL|N)\b/i, bultos: 2 },
  { match: /\bLIBE\s*40\s*(?:BL|N)\b/i, bultos: 2 },
];

export function bultosForMueble(value: string): number {
  const text = clean(value);
  return BULTO_RULES.find((rule) => rule.match.test(text))?.bultos ?? 1;
}

function productSegments(value: string): string[] {
  const text = clean(value);
  const skuMatches = [...text.matchAll(/\b(?:SKU\s*[:]?\s*)?([A-Za-z]{2,}[-_][A-Za-z0-9]+)\b/gi)];
  if (skuMatches.length < 2) return text ? [text] : [];
  return skuMatches.map((match, index) => {
    const start = index === 0 ? 0 : (match.index ?? 0);
    const end = skuMatches[index + 1]?.index ?? text.length;
    return text.slice(start, end).trim();
  }).filter(Boolean);
}

export function furnitureSkuItems(value: string): Array<{ sku: string; units: number; mueble: string }> {
  return productSegments(value).flatMap((segment) => {
    const sku = extractSku(segment);
    return sku ? [{ sku, units: multiplierFromMueble(segment), mueble: segment }] : [];
  });
}

export function multiplierFromMueble(value: string): number {
  const text = clean(value);
  const dimensions = [...text.matchAll(/\b\d{2,4}\s*[xX]\s*\d{2,4}\b/g)].map((match) => ({
    from: match.index ?? 0,
    to: (match.index ?? 0) + match[0].length,
  }));
  const candidates = [...text.matchAll(/(?:^|\s)(\d{1,4})\s*[xX](?=\s|$|[,.;)])|(?:^|\s)[xX]\s*(\d{1,4})(?=\s|$|[,.;)])/g)];
  const match = candidates.find((candidate) => {
    const from = (candidate.index ?? 0) + candidate[0].indexOf(candidate[1] ?? candidate[2] ?? "");
    const to = from + candidate[0].length;
    return !dimensions.some((dimension) => from < dimension.to && to > dimension.from);
  });
  const quantity = Number(match?.[1] ?? match?.[2] ?? 1);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
}

export function mueblesFromMueble(value: string): number {
  const text = clean(value);
  if (!text) return 0;
  return productSegments(text).reduce((total, segment) => {
    const bultos = bultosForMueble(segment);
    const multiplier = multiplierFromMueble(segment);
    return total + (extractSku(segment) || multiplier > 1 || bultos > 1 ? multiplier : 0);
  }, 0);
}

export function quantityFromMueble(value: string): number {
  const text = clean(value);
  if (!text) return 0;
  if (isPieceOrder(text)) return 1;
  return productSegments(text).reduce((total, segment) => {
    const multiplier = multiplierFromMueble(segment);
    const isFurniture = Boolean(extractSku(segment)) || multiplier > 1 || bultosForMueble(segment) > 1;
    return total + (isFurniture ? multiplier * bultosForMueble(segment) : 0);
  }, 0);
}

export function isPieceOrder(value: string): boolean {
  return /\bpiezas?\s+de\s*:/i.test(clean(value));
}

function normalizedCategoryText(value: string): string {
  return clean(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleUpperCase("es")
    .replace(/\b1\s*½\s*PL\b/g, "1.5 PL")
    .replace(/\b1\s*1\s*\/\s*2\s*PL\b/g, "1.5 PL")
    .replace(/\b1\s*\.\s*5\s*PL\b/g, "1.5 PL")
    .replace(/BOX\s+BENETHON/g, "BOX BENETTON")
    .replace(/(\d)\s*PLZ\b/g, "$1 PLZ")
    .replace(/(\d)\s*PL\b/g, "$1 PL")
    .replace(/[^A-Z0-9.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Devuelve el índice solicitado para una categoría de transporte, o null si no coincide. */
export function skuCategoryRank(value: string): number | null {
  const text = normalizedCategoryText(value);
  const hasBoxBenetton = text.includes("BOX BENETTON");

  // Queen debe detectarse antes del Box Benetton 2PL genérico.
  if (hasBoxBenetton && text.includes("2 PL") && /\bQUEEN\b/.test(text)) return 1;
  if (hasBoxBenetton && text.includes("2 PL")) return 0;
  if (hasBoxBenetton && text.includes("1.5 PL")) return 2;
  if (hasBoxBenetton && text.includes("1 PL")) return 3;

  if (text.includes("BOX PACK") && text.includes("2 PLZ")) return 4;
  if (text.includes("BOX PACK") && text.includes("1 PLZ")) return 5;

  const isPlacard = text.includes("PLACARD") || text.includes("PLACARES");
  if (isPlacard && text.includes("23 PACK")) return 6;
  if (isPlacard && text.includes("22 PACK")) return 7;
  if (isPlacard && text.includes("24 PACK")) return 8;
  if (isPlacard && text.includes("26 PACK")) return 9;

  if (/\bLIBE\s*40\s*BL\b/.test(text)) return 10;
  if (/\bLIBE\s*40\s*N\b/.test(text)) return 11;
  if (/\bLIBE\s*30\s*BL\b/.test(text)) return 12;
  if (/\bLIBE\s*30\s*N\b/.test(text)) return 13;
  if (/\bC160BL\b/.test(text)) return 14;

  return null;
}

/** Clave estable para agrupar variantes y categorías sin prioridad explícita. */
export function skuCategorySortLabel(value: string): string {
  const withoutSku = clean(value)
    .replace(/\bSKU\s*:?\s*/gi, " ")
    .replace(/\b[A-Z]{2,}[-_][A-Z0-9]+\b/gi, " ")
    .replace(/^\s*(?:\d+\s*[xX]\s*)+/, " ");
  return normalizedCategoryText(withoutSku)
    .replace(/\b(BLANCO|BLANCA|NEGRO|NEGRA|CHOCOLATE|GRAFITO|GRIS|BEIGE|CAOBA|CENIZA|NATURAL|WENGUE|ROBLE|HAYA|CEDRO|TECA|OREGON|GOLDEN)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function armadoFechaTimestamp(value: string, now = new Date()): number {
  const text = clean(value).normalize("NFD").replace(/\p{M}/gu, "").toLocaleUpperCase("es").replace(/\s*([/-])\s*/g, "$1");
  if (!text) return Number.MAX_SAFE_INTEGER;
  const timestamp = (year: number, month: number, day: number) => {
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return Number.MAX_SAFE_INTEGER;
    return date.setHours(0, 0, 0, 0);
  };
  const serial = /^\d{5}(?:\.\d+)?$/.test(text) ? Math.floor(Number(text)) : 0;
  if (serial >= 30000 && serial <= 80000) {
    const date = new Date(Date.UTC(1899, 11, 30) + serial * 24 * 60 * 60 * 1000);
    return timestamp(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
  }
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\D|$)/.exec(text);
  if (iso) return timestamp(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const short = /(?:DOMINGO|LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO)?\s*,?\s*(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2,4}))?/.exec(text);
  const months: Record<string, number> = {
    ENERO: 1, FEBRERO: 2, MARZO: 3, ABRIL: 4, MAYO: 5, JUNIO: 6,
    JULIO: 7, AGOSTO: 8, SEPTIEMBRE: 9, OCTUBRE: 10, NOVIEMBRE: 11, DICIEMBRE: 12,
  };
  const words = /(?:DOMINGO|LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO)?\s*,?\s*(\d{1,2})\s+DE\s+(ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE)(?:\s+DE\s+(\d{4}))?/.exec(text);
  if (!short && !words) return Number.MAX_SAFE_INTEGER;
  const day = Number(short?.[1] ?? words?.[1]);
  const month = Number(short?.[2] ?? months[words?.[2] ?? ""]);
  const suppliedYear = short?.[3] ?? words?.[3];
  const year = suppliedYear
    ? suppliedYear.length === 2 ? 2000 + Number(suppliedYear) : Number(suppliedYear)
    : now.getFullYear();
  let dateStamp = timestamp(year, month, day);
  if (dateStamp === Number.MAX_SAFE_INTEGER) return dateStamp;
  if (!suppliedYear) {
    const current = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (dateStamp < current - 31 * 24 * 60 * 60 * 1000) dateStamp = timestamp(year + 1, month, day);
  }
  return dateStamp;
}

/** Fechas de Armados disponibles dentro de una semana laboral (lunes a sábado). */
export function workWeekArmadoDays<T extends { id: string }>(
  days: readonly T[],
  anchorDay: string,
  weekOffset = 0,
  now = new Date(),
): T[] {
  const anchor = armadoFechaTimestamp(anchorDay, now);
  if (anchor === Number.MAX_SAFE_INTEGER) return [];
  const monday = new Date(anchor);
  const weekday = monday.getDay();
  monday.setDate(monday.getDate() - (weekday === 0 ? 6 : weekday - 1) + Math.trunc(weekOffset) * 7);
  monday.setHours(0, 0, 0, 0);
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  saturday.setHours(23, 59, 59, 999);
  return days
    .map((item) => ({ item, stamp: armadoFechaTimestamp(item.id, now) }))
    .filter(({ stamp }) => stamp !== Number.MAX_SAFE_INTEGER && stamp >= monday.getTime() && stamp <= saturday.getTime())
    .sort((a, b) => a.stamp - b.stamp)
    .map(({ item }) => item);
}

/** Al abrir Armados, prioriza hoy; si falta, el último día cargado previo de esta semana. */
export function todayArmadoDay(days: string[], now = new Date()): string {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const sorted = [...new Set(days)]
    .map((id) => ({ id, stamp: armadoFechaTimestamp(id, now) }))
    .filter((item) => item.stamp !== Number.MAX_SAFE_INTEGER)
    .sort((a, b) => a.stamp - b.stamp);
  const exact = sorted.find((item) => item.stamp === today.getTime());
  if (exact) return exact.id;
  const start = new Date(today);
  const weekday = start.getDay();
  start.setDate(start.getDate() - (weekday === 0 ? 6 : weekday - 1));
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 5);
  end.setHours(23, 59, 59, 999);
  const week = sorted.filter((item) => item.stamp >= start.getTime() && item.stamp <= end.getTime());
  return week.filter((item) => item.stamp <= today.getTime()).at(-1)?.id
    ?? week.find((item) => item.stamp > today.getTime())?.id
    ?? sorted.find((item) => item.stamp >= today.getTime())?.id
    ?? sorted.at(-1)?.id
    ?? days.at(-1)
    ?? "";
}

export function norm(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}

function dayText(value: string): string {
  return norm(value).replace(/\bMERCOLES\b/g, "MIERCOLES").replace(/\bOCTUBE\b/g, "OCTUBRE").replace(/\bNOVIEMRE\b/g, "NOVIEMBRE");
}

export function isDayLabel(value: string): boolean {
  const text = dayText(value);
  if (!DAY_WORD.test(text)) return false;
  return new RegExp(`\\b(${MONTH_WORD})\\b`).test(text) || /\b\d{1,2}\b/.test(text);
}

/** One calendar day, even if the sheet writes 05/5, accents, or MERCOLES. */
export function canonicalDay(label: string): string {
  let text = dayText(clean(label));
  text = text.replace(/^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\s+DE\s+(\d)/, "$1 $2");
  text = text.replace(/\b(\d{1,2})(?=DE\b)/g, "$1 ");
  text = text.replace(/\b0+(\d+)\b/g, "$1");
  text = text.replace(new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_WORD})\\b`), "$1 DE $2");
  text = text.replace(/\b(VIAJE|HERNAN|LEANDRO|LEAN|NICOLAS|NICO|NEEZ|ZIPPIN|FLEX|FLETE|CHAZKI|ME|COLECTA|PEDIDOS\s+DEL)\b.*$/, "");
  return text.replace(/\s+/g, " ").trim();
}

const SHEET_HEX: Record<string, string> = {
  "#4a86e8": "incompleto",
  "#ff00ff": "completo",
  "#00ff00": "separado",
  "#ffff00": "bajar",
  "#ff9900": "control1",
  "#00ffff": "control2",
  "#ff0000": "cancelado",
};

export function transporteVista(row: { trans: string; vuelta?: string }): string {
  return row.vuelta ? `${row.trans} · ${row.vuelta}` : row.trans;
}

function markIdFromHex(value: string): string | null {
  const hex = value.trim().toLowerCase();
  return SHEET_HEX[hex] ?? null;
}

function sheetPaint(row: string[]): { marcaHoja: string | null; etiquetadoHoja: boolean; resalte: string } {
  const cell = [...row].reverse().find((value) => value.trim().startsWith("@@COLOR:"));
  if (!cell) return { marcaHoja: null, etiquetadoHoja: false, resalte: "" };
  const mueble = markIdFromHex(/m=(#[0-9a-fA-F]{3,8})/.exec(cell)?.[1] ?? "");
  const nombre = markIdFromHex(/n=(#[0-9a-fA-F]{3,8})/.exec(cell)?.[1] ?? "");
  const cancelado = mueble === "cancelado" || nombre === "cancelado";
  const resalte = /(?:^|;)h=([0-9|-]+)/.exec(cell)?.[1] ?? "";
  return {
    marcaHoja: cancelado ? "cancelado" : mueble || nombre,
    etiquetadoHoja: !cancelado && Boolean(nombre),
    resalte,
  };
}

function isSectionDateSuffix(value: string): boolean {
  const text = norm(value).replace(/\s+/g, " ").trim().replace(/^(?:\(|\[)\s*/, "").replace(/\s*(?:\)|\])$/, "").trim();
  if (/^\d{1,8}$/.test(text)) return true;
  if (/^\d{1,2}\s*[/-]\s*\d{1,2}(?:\s*[/-]\s*\d{2,4})?$/.test(text)) return true;
  if (new RegExp(`^\\d{1,2}\\s+DE\\s+(?:${MONTH_WORD})(?:\\s+DE\\s+\\d{2,4})?$`).test(text)) return true;
  return isDayLabel(text);
}

function pedidoSectionMark(source: string): string {
  const title = norm(source).replace(/\s+/g, " ").trim();
  const match = /^PEDIDOS?(?:\s+DE)?(?:\s+(.+))?$/.exec(title);
  if (!match || (match[1] && !isSectionDateSuffix(match[1]))) return "";
  return clean(source) || "Pedido";
}

function colectaSectionMark(source: string): string {
  const title = norm(source).replace(/\s+/g, " ").trim();
  if (title === "COLECTA") return "Colecta";
  return /^COLECTA(?:\s+DE(?:\s+.+)?|\s+\(.+\)|\s+\d{1,2}.*)?$/.test(title) ? clean(source) || "Colecta" : "";
}

function sectionMark(cliente: string, mueble: string, venta: string, trans = ""): string {
  if (/sku|[A-Za-z]{2,}-\d/i.test(mueble)) return "";
  const titleSource = [cliente, mueble, venta].map(clean).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  // En algunas filas de separación, el texto está en la columna Transporte,
  // no en Cliente/Mueble. Probar esa columna aparte evita depender del formato
  // de la hoja y evita que un transporte normal (p. ej. ZIPPIN) contamine el título.
  const sectionSources = [titleSource, clean(trans)].filter(Boolean);
  for (const source of sectionSources) {
    const pedido = pedidoSectionMark(source);
    if (pedido) return pedido;
    const colecta = colectaSectionMark(source);
    if (colecta) return colecta;
    const titleNormalized = norm(source).replace(/\s+/g, " ").trim();
    const pedidosDel = /^PEDIDOS\s+DEL(?:\s+(.+))?$/.exec(titleNormalized);
    if (pedidosDel && (!pedidosDel[1] || isSectionDateSuffix(pedidosDel[1]) || /^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\b/.test(pedidosDel[1]) || /^\(.+\)$/.test(pedidosDel[1]))) {
      return pedidosDel[1] ? clean(source) : "Pedidos del";
    }
  }
  if (/^\d{6,}$/.test((venta || "").replace(/\s/g, ""))) return "";
  const title = norm(titleSource).replace(/\s+/g, " ").trim();
  const text = norm(`${cliente} ${mueble} ${trans}`).replace(/\s+/g, " ").trim();
  const viaje = text.match(/\bVIAJE\s*(\d+|UNO|DOS|TRES|CUATRO|CINCO|SEIS|SIETE|OCHO|NUEVE|DIEZ)\b/);
  if (viaje) {
    const numeros: Record<string, string> = { UNO: "1", DOS: "2", TRES: "3", CUATRO: "4", CINCO: "5", SEIS: "6", SIETE: "7", OCHO: "8", NUEVE: "9", DIEZ: "10" };
    return `Viaje ${numeros[viaje[1]] ?? viaje[1]}`;
  }
  if (/\b2\s*DA\s+VUELTA\b|\bSEGUNDA\s+VUELTA\b/.test(text)) return "2da vuelta";
  if (/\bNO\s+ORDENADO\b/.test(text)) return "No ordenado";
  if (title === "ORDENADO") return "Ordenado";
  return "";
}

export function splitDay(label: string): { base: string; grupo: string } {
  const base = canonicalDay(label);
  const text = dayText(label);
  const carrier = text.match(/\b(HERNAN\s*2|HERNAN|LEANDRO|LEAN|NICOLAS|NICO|NEEZ|ZIPPIN|FLEX|FLETE|CHAZKI|ME)\b/);
  if (!carrier) return { base, grupo: "General" };
  const raw = carrier[1].replace(/\s+/g, " ");
  if (raw.startsWith("HERNAN")) return { base, grupo: raw.includes("2") ? "HERNAN 2" : "HERNAN" };
  if (raw.startsWith("LEAN")) return { base, grupo: "LEAN" };
  if (raw.startsWith("NICO")) return { base, grupo: "NICO" };
  return { base, grupo: raw };
}

const MONTHS = ["ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO", "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"];

/** Calendar order, so lunes 14 queda antes que martes 15 aunque la hoja los cargue al revés. */
export function dayStamp(label: string, now = new Date()): number {
  const text = canonicalDay(label);
  const match = text.match(new RegExp(`\\b(\\d{1,2})\\s+DE\\s+(${MONTHS.join("|")})\\b`));
  if (!match) return 0;
  const day = Number(match[1]);
  const month = MONTHS.indexOf(match[2]) + 1;
  if (!month || day < 1 || day > 31) return 0;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "numeric" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  let year = Number(parts.year);
  const currentMonth = Number(parts.month);
  if (month > currentMonth + 1) year -= 1;
  return year * 10_000 + month * 100 + day;
}

/** Días disponibles de una semana laboral (lunes a sábado) relativa a una fecha ancla. */
export function workWeekDays<T extends { id: string }>(
  days: readonly T[],
  anchorDay: string,
  weekOffset = 0,
  now = new Date(),
): T[] {
  const anchor = dayStamp(anchorDay, now);
  if (!anchor) return [];

  const date = new Date(Date.UTC(Math.floor(anchor / 10_000), Math.floor((anchor % 10_000) / 100) - 1, anchor % 100));
  const weekday = date.getUTCDay();
  const mondayOffset = weekday === 0 ? 6 : weekday - 1;
  const monday = new Date(date);
  monday.setUTCDate(date.getUTCDate() - mondayOffset + Math.trunc(weekOffset) * 7);
  const saturday = new Date(monday);
  saturday.setUTCDate(monday.getUTCDate() + 5);
  const from = Date.UTC(monday.getUTCFullYear(), monday.getUTCMonth(), monday.getUTCDate());
  const to = Date.UTC(saturday.getUTCFullYear(), saturday.getUTCMonth(), saturday.getUTCDate());

  return days
    .map((item) => ({ item, stamp: dayStamp(item.id, now) }))
    .filter(({ stamp }) => {
      if (!stamp) return false;
      const current = Date.UTC(Math.floor(stamp / 10_000), Math.floor((stamp % 10_000) / 100) - 1, stamp % 100);
      return current >= from && current <= to;
    })
    .sort((a, b) => a.stamp - b.stamp)
    .map(({ item }) => item);
}

export function todaySheetDay(days: string[], now = new Date()): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Argentina/Buenos_Aires",
      weekday: "short",
      day: "numeric",
      month: "numeric",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const weeks: Record<string, string> = {
    Sun: "DOMINGO",
    Mon: "LUNES",
    Tue: "MARTES",
    Wed: "MIERCOLES",
    Thu: "JUEVES",
    Fri: "VIERNES",
    Sat: "SABADO",
  };
  const id = `${weeks[parts.weekday] ?? ""} ${Number(parts.day)} DE ${MONTHS[Number(parts.month) - 1] ?? ""}`;
  if (days.includes(id)) return id;
  const today = dayStamp(id, now);
  const sorted = [...days].sort((a, b) => dayStamp(a, now) - dayStamp(b, now));
  const currentWeek = workWeekDays(days.map((day) => ({ id: day })), id, 0, now).map((day) => day.id);
  const currentWeekPast = currentWeek.filter((day) => dayStamp(day, now) <= today);
  return currentWeekPast.at(-1)
    ?? currentWeek[0]
    ?? sorted.filter((day) => dayStamp(day, now) > 0 && dayStamp(day, now) <= today).at(-1)
    ?? sorted.find((day) => dayStamp(day, now) > today)
    ?? sorted.filter((day) => dayStamp(day, now) > 0).at(-1)
    ?? days.at(-1)
    ?? "";
}

function bannerLabel(cliente: string, mueble: string): string {
  const titleSource = [cliente, mueble].map(clean).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  if (pedidoSectionMark(titleSource) || colectaSectionMark(titleSource)) return "";
  const text = norm(`${cliente} ${mueble}`);
  const internalSection = /\bVIAJE\s*(?:\d+|UNO|DOS|TRES|CUATRO|CINCO|SEIS|SIETE|OCHO|NUEVE|DIEZ)\b|\bNO\s+ORDENADO\b|\bORDENADO\b|\b2\s*DA\s+VUELTA\b|\bSEGUNDA\s+VUELTA\b/;
  if (!isDayLabel(cliente) && !isDayLabel(mueble) && internalSection.test(text)) return "";
  const weekOnly = /^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)$/;
  if (weekOnly.test(dayText(cliente)) && mueble) return `${cliente} ${mueble}`;
  if (isDayLabel(cliente)) return cliente;
  if (isDayLabel(mueble)) return mueble;
  const dateOnly = new RegExp(`^\\d{1,2}\\s+DE\\s+(${MONTH_WORD})\\b`);
  if (dateOnly.test(dayText(cliente))) return cliente;
  if (dateOnly.test(dayText(mueble))) return mueble;
  if (/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(clean(cliente))) return cliente;
  if (/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(clean(mueble))) return mueble;
  return "";
}

export function splitArticulo(articulo: string): { familia: string; color: string } {
  const text = clean(articulo);
  const idx = text.lastIndexOf(" - ");
  if (idx === -1) return { familia: text, color: "" };
  return { familia: text.slice(0, idx).trim(), color: text.slice(idx + 3).trim() };
}

export function laneOf(volvio: string, seguimiento: string): "deposito" | "oficina" | "cerrado" | "alerta" {
  const a = norm(volvio);
  const b = norm(seguimiento);
  if (b.includes("REINTEGRADO") || b.includes("PAGADO")) return "cerrado";
  if (a.includes("ROTO") || a.includes("SINIESTRO")) return "alerta";
  if (b.includes("PIEZA") || b.includes("ESPERANDO") || a.includes("DEVOL")) return "deposito";
  if (a.includes("RECLAMO")) return "oficina";
  if (b || a) return "deposito";
  return "oficina";
}

export function stockHasDiff(row: StockRow): boolean {
  const raw = row.diferencia.replace(",", ".").trim();
  if (!raw) return false;
  const n = Number(raw);
  return Number.isFinite(n) ? n !== 0 : true;
}

export function isOpenCaso(caso: Caso): boolean {
  return !norm(caso.seguimiento).includes("REINTEGRADO");
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else if (ch !== "\r") cur += ch;
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => clean(cell)));
}

function sheetsOf(text: string): Map<string, string[][]> {
  const parts = text.split(/^--- Sheet: (.*) ---$/m);
  const map = new Map<string, string[][]>();
  for (let i = 1; i < parts.length; i += 2) {
    map.set(parts[i].trim(), parseCsv(parts[i + 1] ?? ""));
  }
  return map;
}

function col(row: string[], index: number): string {
  return clean(row[index]);
}

function casoFromDev(row: string[], withPieza: boolean): Caso {
  if (withPieza) {
    return {
      mes: col(row, 0),
      fecha: col(row, 1),
      pedidoPieza: col(row, 2),
      sku: col(row, 3),
      producto: col(row, 4),
      pedido: col(row, 5),
      cliente: col(row, 6),
      logistica: col(row, 7),
      volvio: col(row, 8),
      seguimiento: col(row, 9),
      piezas: col(row, 10),
      lote: col(row, 11),
      notaOficina: col(row, 12),
      notaDeposito: col(row, 13),
      motivo: col(row, 14),
    };
  }
  return {
    mes: col(row, 0),
    fecha: col(row, 1),
    pedidoPieza: "",
    sku: col(row, 2),
    producto: col(row, 3),
    pedido: col(row, 4),
    cliente: col(row, 5),
    logistica: col(row, 6),
    volvio: col(row, 7),
    seguimiento: col(row, 8),
    piezas: col(row, 9),
    lote: col(row, 10),
    notaOficina: col(row, 12),
    notaDeposito: "",
    motivo: col(row, 20) || col(row, 14),
  };
}

function skipHeader(rows: string[][], header: string): string[][] {
  if (rows.length === 0) return rows;
  if (norm(rows[0].join(" ")).includes(header)) return rows.slice(1);
  return rows;
}

export function parseExport(text: string): Workbook {
  const sheets = sheetsOf(text);
  const precios = skipHeader(sheets.get("LISTA DE PRECIOS") ?? [], "CANAL")
    .map((row) => {
      const articulo = col(row, 3);
      const parts = splitArticulo(articulo);
      return { sku: col(row, 0), articulo, pvp: col(row, 4), color: parts.color, familia: parts.familia };
    })
    .filter((row) => row.articulo || row.sku);

  const stock = skipHeader(sheets.get("RECUENTO DE STOCK") ?? [], "SKU")
    .map((row) => ({
      sku: col(row, 0),
      articulo: col(row, 1),
      caja1: col(row, 2),
      caja2: col(row, 3),
      total: col(row, 4),
      ecom: col(row, 5),
      diferencia: col(row, 6),
    }))
    .filter((row) => row.sku || row.articulo);

  const devoluciones = skipHeader(sheets.get("DEVOLUCIONES SINIESTROS") ?? [], "MES")
    .map((row) => casoFromDev(row, true))
    .filter((row) => row.sku || row.producto || row.cliente || row.pedido);

  const catalog = nameCatalog(precios);
  const envioDays: string[] = [];
  const seenDays = new Set<string>();
  const envios: Workbook["envios"] = [];
  let day = "Sin día";
  let grupo = "General";
  let viaje = "";
  let vuelta = "";
  for (const row of sheets.get("ENVIOS INTERIOR") ?? []) {
    const cliente = col(row, 0);
    const mueble = col(row, 1);
    const trans = col(row, 2);
    const estado = col(row, 3);
    const venta = col(row, 4);
    const label = bannerLabel(cliente, mueble);
    const ventaReal = /^\d{6,}$/.test(venta.replace(/\s/g, ""));
    const product = /sku|[A-Za-z]{2,}-\d/i.test(mueble);
    if (label && !ventaReal && !product) {
      const split = splitDay(`${label} ${trans}`);
      day = split.base;
      grupo = split.grupo;
      viaje = /VIAJE/i.test(`${cliente} ${mueble}`) ? clean(mueble).replace(/^.*?VIAJE/i, "VIAJE") : "";
      vuelta = sectionMark(cliente, mueble, "", trans);
      continue;
    }
    const section = sectionMark(cliente, mueble, venta, trans);
    if (section && !product) {
      vuelta = section;
      continue;
    }
    if (!cliente && !mueble && !venta && !trans && !estado) continue;
    if (!cliente && mueble.startsWith("|")) continue;
    if (day !== "Sin día" && !seenDays.has(day)) {
      seenDays.add(day);
      envioDays.push(day);
    }
    const paint = sheetPaint(row);
    const sheetRow = Number(/^@@ROW:(\d+)$/.exec(row.find((cell) => cell.trim().startsWith("@@ROW:"))?.trim() ?? "")?.[1] ?? 0);
    envios.push({
      day,
      grupo,
      viaje,
      vuelta,
      cliente,
      mueble,
      trans: trans || "SIN TRANSPORTE",
      estado: estado || "SIN ESTADO",
      venta,
      marcaHoja: paint.marcaHoja,
      etiquetadoHoja: paint.etiquetadoHoja,
      resalte: mergeMarks(paint.resalte, extraMark(mueble, catalog)),
      sheetRow,
    });
  }
  envioDays.sort((a, b) => dayStamp(a) - dayStamp(b));

  let armadoDay = "";
  const armados = skipHeader(sheets.get("MUEBLES ARMADOS") ?? [], "VENTA")
    .map((row, index) => {
      const mueble = col(row, 1);
      const rowDay = col(row, 2);
      if (rowDay && armadoFechaTimestamp(rowDay) !== Number.MAX_SAFE_INTEGER) armadoDay = rowDay;
      const marker = row.find((cell) => cell.trim().startsWith("@@ROW:"))?.trim() ?? "";
      const actualRow = Number(/^@@ROW:(\d+)$/.exec(marker)?.[1] ?? 0);
      return {
        venta: col(row, 0),
        mueble,
        sku: extractSku(mueble),
        fecha: rowDay && armadoFechaTimestamp(rowDay) !== Number.MAX_SAFE_INTEGER ? rowDay : armadoDay,
        separado: col(row, 3),
        estado: col(row, 4),
        entrega: col(row, 5),
        urgente: col(row, 6),
        sheetRow: actualRow > 0 ? actualRow : index + 2,
      };
    })
    .filter((row) => row.venta || row.mueble);

  const reclamar = (sheets.get("RECLAMAR") ?? [])
    .map((row) => ({
      mes: col(row, 0),
      fecha: "",
      pedidoPieza: "",
      sku: col(row, 2),
      producto: col(row, 3),
      pedido: col(row, 4),
      cliente: col(row, 5),
      logistica: col(row, 6),
      volvio: col(row, 7),
      seguimiento: col(row, 13),
      piezas: "",
      lote: "",
      notaOficina: col(row, 11),
      notaDeposito: "",
      motivo: col(row, 12),
    }))
    .filter((row) => row.cliente || row.producto || row.pedido);

  const flexRows = sheets.get("ENVIOS FLEX") ?? [];
  const flexBody = flexRows[0] && norm(col(flexRows[0], 0)).includes("CHAZKI") ? flexRows.slice(1) : flexRows;
  const flexChazki: Workbook["flexChazki"] = [];
  const flexNeez: Workbook["flexNeez"] = [];
  for (const row of flexBody) {
    if (col(row, 0) || col(row, 1)) flexChazki.push({ sku: col(row, 0), nombre: col(row, 1) });
    if (col(row, 3) || col(row, 4)) flexNeez.push({ sku: col(row, 3), nombre: col(row, 4) });
  }

  const historico = skipHeader(sheets.get("HISTORICO-DEV-SIN") ?? [], "MES")
    .map((row) => casoFromDev(row, false))
    .filter((row) => row.sku || row.producto || row.cliente);

  const reserva = (sheets.get("RESERVA DE STOCK") ?? [])
    .filter((row) => norm(col(row, 0)) !== "CANTIDAD")
    .map((row) => ({
      cantidad: col(row, 0),
      producto: col(row, 1),
      fecha: col(row, 2),
      venta: col(row, 3),
      canal: col(row, 4),
    }))
    .filter((row) => {
      if (!row.producto || row.producto.startsWith("=")) return false;
      const blob = norm(`${row.producto} ${row.cantidad}`);
      return !blob.includes("RESTA ENTRE") && !blob.includes("ASI ME TIENE") && !blob.includes("COPIAR EL NUMERO");
    });

  const claveles = skipHeader(sheets.get("CLAVELES") ?? [], "MUEBLE")
    .map((row) => ({ sku: col(row, 1), nombre: col(row, 0) }))
    .filter((row) => row.nombre && norm(row.nombre) !== "NO" && !row.nombre.startsWith("="));

  return {
    source: "copia",
    note: "Copia leída de la hoja Precios y Stock (9 dic 2026). Si Google Sheets responde, se reemplaza por la planilla en vivo.",
    updatedAt: "2026-12-09T20:30:59.655Z",
    fileUrl: SHEET_FILE_URL,
    precios,
    stock,
    devoluciones,
    envioDays,
    envios,
    armados,
    reclamar,
    flexChazki,
    flexNeez,
    historico,
    reserva,
    claveles,
        clavelesNote:
      claveles.length === 0
        ? "La hoja CLAVELES está oculta y sus fórmulas quedaron en #REF. No hay cantidades usables."
        : "",
  };
}

export type FastRow = { row: number; values: string[]; mark?: string; name?: string };

/** Patch shipment rows from a small tail read, without downloading the whole sheet. */
export function applyEnvioTail(book: Workbook, rows: FastRow[], replaceWindow: boolean): void {
  if (!rows.length) return;
  const catalog = nameCatalog(book.precios);
  const ordered = [...rows].sort((a, b) => a.row - b.row);
  const byRow = new Map<number, Workbook["envios"][number]>();
  for (const envio of book.envios) if (envio.sheetRow) byRow.set(envio.sheetRow, envio);
  const previous = [...book.envios].reverse().find((envio) => envio.sheetRow && envio.sheetRow < ordered[0].row);
  let day = previous?.day || "Sin día";
  let grupo = previous?.grupo || "General";
  let viaje = previous?.viaje || "";
  let vuelta = previous?.vuelta || "";
  const seen = new Set<number>();
  for (const item of ordered) {
    seen.add(item.row);
    const cliente = clean(item.values[0] ?? "");
    const mueble = clean(item.values[1] ?? "");
    const trans = clean(item.values[2] ?? "");
    const estado = clean(item.values[3] ?? "");
    const venta = clean(item.values[4] ?? "");
    const label = bannerLabel(cliente, mueble);
    const ventaReal = /^\d{6,}$/.test(venta.replace(/\s/g, ""));
    const product = /sku|[A-Za-z]{2,}-\d/i.test(mueble);
    if (label && !ventaReal && !product) {
      const split = splitDay(`${label} ${trans}`);
      day = split.base;
      grupo = split.grupo;
      viaje = /VIAJE/i.test(`${cliente} ${mueble}`) ? clean(mueble).replace(/^.*?VIAJE/i, "VIAJE") : "";
      vuelta = sectionMark(cliente, mueble, "", trans);
      continue;
    }
    const section = sectionMark(cliente, mueble, venta, trans);
    if (section && !product) {
      vuelta = section;
      continue;
    }
    if (!cliente && !mueble && !venta && !trans && !estado) continue;
    const paint = sheetPaint(["", "", "", "", "", `@@COLOR:m=${item.mark ?? ""};n=${item.name ?? ""}`]);
    const existing = byRow.get(item.row);
    if (existing) {
      const textChanged = existing.mueble !== mueble;
      existing.day = day;
      existing.grupo = grupo;
      existing.viaje = viaje;
      existing.vuelta = vuelta;
      existing.cliente = cliente;
      existing.mueble = mueble;
      existing.trans = trans || "SIN TRANSPORTE";
      existing.estado = estado || "SIN ESTADO";
      existing.venta = venta;
      existing.marcaHoja = paint.marcaHoja;
      existing.etiquetadoHoja = paint.etiquetadoHoja;
      if (textChanged) existing.resalte = extraMark(mueble, catalog);
      continue;
    }
    if (day !== "Sin día" && !book.envioDays.includes(day)) book.envioDays.push(day);
    const created = {
      day,
      grupo,
      viaje,
      vuelta,
      cliente,
      mueble,
      trans: trans || "SIN TRANSPORTE",
      estado: estado || "SIN ESTADO",
      venta,
      marcaHoja: paint.marcaHoja,
      etiquetadoHoja: paint.etiquetadoHoja,
      resalte: extraMark(mueble, catalog),
      sheetRow: item.row,
    };
    book.envios.push(created);
    byRow.set(item.row, created);
  }
  if (replaceWindow) {
    const min = ordered[0].row;
    const max = ordered[ordered.length - 1].row;
    book.envios = book.envios.filter((envio) => !envio.sheetRow || envio.sheetRow < min || envio.sheetRow > max || seen.has(envio.sheetRow));
  }
  const hasCompleteSheetOrder = book.envios.length > 0 && book.envios.every((envio) => envio.sheetRow > 0);
  if (hasCompleteSheetOrder) {
    book.envios.sort((a, b) => a.sheetRow - b.sheetRow);
  }
  book.envioDays.sort((a, b) => dayStamp(a) - dayStamp(b));
}
