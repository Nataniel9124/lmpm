const FILLER = new Set(["SKU", "DE", "DEL", "LA", "EL", "LOS", "LAS", "Y", "CON", "A", "AL", "EN", "POR", "PARA", "UN", "UNA", "SOLO", "RETIRA", "RETIRAR", "RETIRO", "SE"]);
const TOKEN = /[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+(?:[.][0-9A-Za-z]+)*/g;
const SKU = /\b[A-Za-z]{2,}[-_][A-Za-z0-9]+\b/g;

type Piece = { norm: string; from: number; to: number };

export type NameCatalog = {
  bySku: Map<string, Set<string>>;
};

export function nameCatalog(rows: { sku: string; articulo: string }[]): NameCatalog {
  const bySku = new Map<string, Set<string>>();
  for (const row of rows) {
    const sku = skuKey(row.sku);
    if (!sku) continue;
    const known = tokenSet(row.articulo);
    known.add(sku);
    bySku.set(sku, known);
  }
  return { bySku };
}

/** Character ranges that are notes, not the SKU or the catalog name. */
export function extraMark(text: string, catalog: NameCatalog): string {
  const parts = pieces(text);
  if (!parts.length) return "";
  const skus = [...text.matchAll(SKU)].map((match) => [match.index ?? 0, (match.index ?? 0) + match[0].length] as const);
  const known = knownWords(text, catalog);
  const pieza = text.search(/PIEZA DE/i);
  const qtyLines = new Set<number>();
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (!isQuantity(part.norm, parts[index + 1]?.norm, parts[index + 2]?.norm)) continue;
    const start = text.lastIndexOf("\n", part.from - 1) + 1;
    if (!text.slice(start, part.from).trim()) qtyLines.add(start);
  }
  const extra = parts.map((part, index) => {
    const inSku = skus.some(([from, to]) => part.from >= from && part.to <= to);
    if (inSku) return false;
    if (/^\d{2,4}$/.test(part.norm) && parts[index + 1]?.norm === "X" && /^\d{2,4}$/.test(parts[index + 2]?.norm ?? "")) return false;
    if (part.norm === "X" && /^\d{2,4}$/.test(parts[index - 1]?.norm ?? "") && /^\d{2,4}$/.test(parts[index + 1]?.norm ?? "")) return false;
    if (FILLER.has(part.norm) || isQuantity(part.norm, parts[index + 1]?.norm, parts[index + 2]?.norm) || ["ARMADO", "ARMADA", "ARMADOS"].includes(part.norm)) return false;
    const line = text.lastIndexOf("\n", part.from - 1) + 1;
    if (qtyLines.has(line) && !isKnown(part.norm, known)) return true;
    if (pieza > 0 && part.from < pieza) return true;
    return isExtra(part.norm, parts[index + 1]?.norm, parts[index + 2]?.norm, known);
  });
  const ranges: string[] = [];
  let start = -1;
  let end = -1;
  const flush = () => {
    if (start >= 0) ranges.push(`${start}-${end}`);
    start = -1;
  };
  parts.forEach((part, index) => {
    if (!extra[index]) {
      flush();
      return;
    }
    if (start < 0) start = part.from;
    end = part.to;
  });
  flush();
  return ranges.join("|");
}

export function mergeMarks(left: string, right: string): string {
  const ranges: [number, number][] = [];
  for (const part of `${left}|${right}`.split("|")) {
    if (!part) continue;
    const [from, to] = part.split("-").map(Number);
    if (Number.isFinite(from) && Number.isFinite(to) && to > from) ranges.push([from, to]);
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: [number, number][] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push(range);
  }
  return merged.map((range) => range.join("-")).join("|");
}

function knownWords(text: string, catalog: NameCatalog): Set<string> | null {
  const found = new Set<string>();
  for (const match of text.matchAll(SKU)) {
    const article = catalog.bySku.get(skuKey(match[0]));
    if (!article) continue;
    for (const word of article) found.add(word);
  }
  return found.size ? found : null;
}

function isKnown(token: string, known: Set<string> | null): boolean {
  if (!known) return false;
  if (known.has(token)) return true;
  for (let cut = 1; cut < token.length; cut += 1) {
    if (known.has(token.slice(0, cut)) && known.has(token.slice(cut))) return true;
  }
  return false;
}

function isQuantity(token: string, next: string | undefined, after: string | undefined): boolean {
  if (/^\d{1,2}X$/.test(token)) return true;
  return /^\d{1,2}$/.test(token) && next === "X" && !!after && !/^\d/.test(after);
}

function isExtra(token: string, next: string | undefined, after: string | undefined, known: Set<string> | null): boolean {
  if (FILLER.has(token) || token === "X") return false;
  if (/^[A-Z]{2,}-[A-Z0-9]+$/.test(token)) return false;
  const quantity = isQuantity(token, next, after);
  const armed = token === "ARMADO" || token === "ARMADA" || token === "ARMADOS";
  if (quantity || armed || token === "RETIRA" || token === "RETIRAR" || token === "RETIRO") return false;
  if (!known || isKnown(token, known)) return false;
  return true;
}

function pieces(text: string): Piece[] {
  return [...text.matchAll(TOKEN)].map((match) => ({
    norm: match[0].normalize("NFD").replace(/\p{M}/gu, "").toUpperCase(),
    from: match.index ?? 0,
    to: (match.index ?? 0) + match[0].length,
  }));
}

function tokenSet(text: string): Set<string> {
  return new Set(pieces(text).map((part) => part.norm).filter((token) => token && !FILLER.has(token)));
}

function skuKey(value: string): string {
  return value.toUpperCase().replace(/\s/g, "").replace(/_/g, "-");
}
