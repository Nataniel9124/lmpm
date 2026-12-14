import { t as getSql } from "./db-CVwpwzO_.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/overrides.server-DCwtworf.js
function toOverride(row) {
	return {
		rowKey: row.row_key,
		sheet: row.sheet,
		color: row.color,
		cliente: row.cliente,
		mueble: row.mueble,
		trans: row.trans,
		estado: row.estado,
		venta: row.venta,
		nota: row.nota
	};
}
async function listOverrides() {
	return (await (await getSql())`select row_key, sheet, color, cliente, mueble, trans, estado, venta, nota from sheet_overrides`).map(toOverride);
}
async function saveOverride(input) {
	await (await getSql())`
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
async function clearOverride(rowKey) {
	await (await getSql())`delete from sheet_overrides where row_key = ${rowKey}`;
}
//#endregion
export { clearOverride, listOverrides, saveOverride };
