import { getSql } from "./db.ts";
import { onNetlify } from "./env.server.ts";
import type { SheetOverride } from "./marks.ts";

type Row = {
  row_key: string;
  sheet: string;
  color: string | null;
  cliente: string | null;
  mueble: string | null;
  trans: string | null;
  estado: string | null;
  venta: string | null;
  nota: string | null;
};

function toOverride(row: Row): SheetOverride {
  return {
    rowKey: row.row_key,
    sheet: row.sheet,
    color: row.color,
    cliente: row.cliente,
    mueble: row.mueble,
    trans: row.trans,
    estado: row.estado,
    venta: row.venta,
    nota: row.nota,
  };
}

export async function listOverrides(): Promise<SheetOverride[]> {
  if (onNetlify()) return [];
  const sql = await getSql();
  const rows = await sql<Row>`select row_key, sheet, color, cliente, mueble, trans, estado, venta, nota from sheet_overrides`;
  return rows.map(toOverride);
}

export async function saveOverride(input: SheetOverride): Promise<void> {
  if (onNetlify()) return;
  const sql = await getSql();
  await sql`
    insert into sheet_overrides (row_key, sheet, color, cliente, mueble, trans, estado, venta, nota, updated_at)
    values (
      ${input.rowKey},
      ${input.sheet},
      ${input.color},
      ${input.cliente},
      ${input.mueble},
      ${input.trans},
      ${input.estado},
      ${input.venta},
      ${input.nota},
      now()
    )
    on conflict (row_key) do update set
      sheet = excluded.sheet,
      color = excluded.color,
      cliente = excluded.cliente,
      mueble = excluded.mueble,
      trans = excluded.trans,
      estado = excluded.estado,
      venta = excluded.venta,
      nota = excluded.nota,
      updated_at = now()
  `;
}

export async function clearOverride(rowKey: string): Promise<void> {
  if (onNetlify()) return;
  const sql = await getSql();
  await sql`delete from sheet_overrides where row_key = ${rowKey}`;
}
