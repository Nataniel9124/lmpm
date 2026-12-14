import { isOpenCaso, stockHasDiff, todaySheetDay, transporteVista } from "./parse-workbook.ts";
import type {
  Armado,
  Caso,
  Envio,
  Facet,
  Precio,
  Reserva,
  SheetId,
  SheetPayload,
  SkuItem,
  StockRow,
  Summary,
  Workbook,
} from "./workbook-types.ts";

export function summarize(book: Workbook): Summary {
  const ultimoDia = todaySheetDay(book.envioDays);
  const delDia = book.envios.filter((row) => row.day === ultimoDia);
  const days = book.envioDays.map((day) => ({
    id: day,
    label: day,
    count: book.envios.reduce((n, row) => n + (row.day === day ? 1 : 0), 0),
  }));
  return {
    ultimoDia,
    counts: {
      precios: book.precios.length,
      stock: book.stock.length,
      diferencias: book.stock.filter(stockHasDiff).length,
      devoluciones: book.devoluciones.length,
      abiertas: book.devoluciones.filter(isOpenCaso).length,
      enviosUltimoDia: delDia.length,
      armadosPendientes: book.armados.filter((row) => row.entrega.toUpperCase() !== "ENTREGADO").length,
      armados: book.armados.length,
      reclamar: book.reclamar.length,
      historico: book.historico.length,
      reserva: book.reserva.length,
      flex: book.flexChazki.length + book.flexNeez.length,
    },
    previewEnvios: delDia.slice(0, 6),
    previewDiffs: book.stock.filter(stockHasDiff).slice(0, 6),
    previewAbiertas: book.devoluciones.filter(isOpenCaso).slice(0, 4),
    days,
    clavelesNote: book.clavelesNote,
  };
}

function facetsOf(rows: { key: string }[], pick: (row: { key: string }) => string): Facet[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = pick(row).trim();
    if (!key) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([id, count]) => ({ id, label: id, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "es"));
}

function dayCounts(book: Workbook): Facet[] {
  const counts = new Map<string, number>();
  for (const row of book.envios) counts.set(row.day, (counts.get(row.day) ?? 0) + 1);
  return book.envioDays.map((day) => ({ id: day, label: day, count: counts.get(day) ?? 0 }));
}

export function querySheet(book: Workbook, sheet: SheetId, day?: string): SheetPayload {
  if (sheet === "envios") {
    const days = dayCounts(book);
    const selected = day && days.some((item) => item.id === day) ? day : todaySheetDay(book.envioDays);
    const rows = book.envios.filter((row) => row.day === selected);
    return {
      sheet,
      total: rows.length,
      day: selected,
      days,
      facets: facetsOf(rows.map((row) => ({ key: transporteVista(row) })), (row) => row.key),
      groups: facetsOf(rows.map((row) => ({ key: row.grupo })), (row) => row.key),
      rows,
    };
  }
  if (sheet === "precios") {
    return {
      sheet,
      total: book.precios.length,
      facets: facetsOf(book.precios.map((row) => ({ key: row.color || "Sin color" })), (row) => row.key),
      rows: book.precios,
    };
  }
  if (sheet === "stock") return { sheet, total: book.stock.length, rows: book.stock };
  if (sheet === "devoluciones") {
    return {
      sheet,
      total: book.devoluciones.length,
      facets: facetsOf(book.devoluciones.map((row) => ({ key: row.mes || "Sin mes" })), (row) => row.key),
      rows: book.devoluciones,
    };
  }
  if (sheet === "armados") {
    return {
      sheet,
      total: book.armados.length,
      facets: facetsOf(book.armados.map((row) => ({ key: row.fecha || "Sin fecha" })), (row) => row.key),
      rows: book.armados,
    };
  }
  if (sheet === "reclamar") return { sheet, total: book.reclamar.length, rows: book.reclamar };
  if (sheet === "flex") {
    return {
      sheet,
      total: book.flexChazki.length + book.flexNeez.length,
      rows: [],
      chazki: book.flexChazki,
      neez: book.flexNeez,
    };
  }
  if (sheet === "historico") {
    return {
      sheet,
      total: book.historico.length,
      facets: facetsOf(book.historico.map((row) => ({ key: row.mes || "Sin mes" })), (row) => row.key),
      rows: book.historico,
    };
  }
  if (sheet === "reserva") return { sheet, total: book.reserva.length, rows: book.reserva };
  return { sheet: "claveles", total: book.claveles.length, rows: book.claveles, note: book.clavelesNote };
}

export type { Armado, Caso, Envio, Precio, Reserva, SkuItem, StockRow };
