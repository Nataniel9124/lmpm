//#region node_modules/.nitro/vite/services/ssr/assets/parse-workbook-CuRWC8Zl.js
var SHEET_FILE_URL = "https://docs.google.com/spreadsheets/d/1TPVXZE6Q7GqOoXARpoX5h8OhkHND1R1WeFsKp2f9i70/edit";
var FILLER = /* @__PURE__ */ new Set([
	"SKU",
	"DE",
	"DEL",
	"LA",
	"EL",
	"LOS",
	"LAS",
	"Y",
	"CON",
	"A",
	"AL",
	"EN",
	"POR",
	"PARA",
	"UN",
	"UNA"
]);
var TOKEN = /[0-9A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+(?:[.][0-9A-Za-z]+)*/g;
var SKU = /\b[A-Za-z]{2,}[-_][A-Za-z0-9]+\b/g;
function nameCatalog(rows) {
	const bySku = /* @__PURE__ */ new Map();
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
function extraMark(text, catalog) {
	const parts = pieces(text);
	if (!parts.length) return "";
	const skus = [...text.matchAll(SKU)].map((match) => [match.index ?? 0, (match.index ?? 0) + match[0].length]);
	const known = knownWords(text, catalog);
	const pieza = text.search(/PIEZA DE/i);
	const qtyLines = /* @__PURE__ */ new Set();
	for (let index = 0; index < parts.length; index += 1) {
		const part = parts[index];
		if (!isQuantity(part.norm, parts[index + 1]?.norm, parts[index + 2]?.norm)) continue;
		const start = text.lastIndexOf("\n", part.from - 1) + 1;
		if (!text.slice(start, part.from).trim()) qtyLines.add(start);
	}
	const extra = parts.map((part, index) => {
		if (skus.some(([from, to]) => part.from >= from && part.to <= to)) return false;
		const line = text.lastIndexOf("\n", part.from - 1) + 1;
		if (qtyLines.has(line) && !isKnown(part.norm, known)) return true;
		if (pieza > 0 && part.from < pieza) return true;
		return isExtra(part.norm, parts[index + 1]?.norm, parts[index + 2]?.norm, known);
	});
	const ranges = [];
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
function mergeMarks(left, right) {
	const ranges = [];
	for (const part of `${left}|${right}`.split("|")) {
		if (!part) continue;
		const [from, to] = part.split("-").map(Number);
		if (Number.isFinite(from) && Number.isFinite(to) && to > from) ranges.push([from, to]);
	}
	ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const merged = [];
	for (const range of ranges) {
		const last = merged.at(-1);
		if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
		else merged.push(range);
	}
	return merged.map((range) => range.join("-")).join("|");
}
function knownWords(text, catalog) {
	const found = /* @__PURE__ */ new Set();
	for (const match of text.matchAll(SKU)) {
		const article = catalog.bySku.get(skuKey(match[0]));
		if (!article) continue;
		for (const word of article) found.add(word);
	}
	return found.size ? found : null;
}
function isKnown(token, known) {
	if (!known) return false;
	if (known.has(token)) return true;
	for (let cut = 1; cut < token.length; cut += 1) if (known.has(token.slice(0, cut)) && known.has(token.slice(cut))) return true;
	return false;
}
function isQuantity(token, next, after) {
	if (/^\d{1,2}X$/.test(token)) return true;
	return /^\d{1,2}$/.test(token) && next === "X" && !!after && !/^\d/.test(after);
}
function isExtra(token, next, after, known) {
	if (FILLER.has(token) || token === "X") return false;
	if (/^[A-Z]{2,}-[A-Z0-9]+$/.test(token)) return false;
	if (isQuantity(token, next, after) || token === "ARMADO" || token === "ARMADA" || token === "ARMADOS") return true;
	if (!known || isKnown(token, known)) return false;
	return true;
}
function pieces(text) {
	return [...text.matchAll(TOKEN)].map((match) => ({
		norm: match[0].normalize("NFD").replace(/\p{M}/gu, "").toUpperCase(),
		from: match.index ?? 0,
		to: (match.index ?? 0) + match[0].length
	}));
}
function tokenSet(text) {
	return new Set(pieces(text).map((part) => part.norm).filter((token) => token && !FILLER.has(token)));
}
function skuKey(value) {
	return value.toUpperCase().replace(/\s/g, "").replace(/_/g, "-");
}
var DAY_WORD = /^(LUNES|MARTES|MIERCOLES|MERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\b/;
var MONTH_WORD = "ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|OCTUBRE|OCTUBE|NOVIEMBRE|DICIEMBRE";
function clean(value) {
	return (value ?? "").replace(/\s+/g, " ").trim();
}
function norm(value) {
	return value.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase();
}
function dayText(value) {
	return norm(value).replace(/\bMERCOLES\b/g, "MIERCOLES").replace(/\bOCTUBE\b/g, "OCTUBRE").replace(/\bNOVIEMRE\b/g, "NOVIEMBRE");
}
function isDayLabel(value) {
	const text = dayText(value);
	if (!DAY_WORD.test(text)) return false;
	return new RegExp(`\\b(${MONTH_WORD})\\b`).test(text) || /\b\d{1,2}\b/.test(text);
}
/** One calendar day, even if the sheet writes 05/5, accents, or MERCOLES. */
function canonicalDay(label) {
	let text = dayText(clean(label));
	text = text.replace(/^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)\s+DE\s+(\d)/, "$1 $2");
	text = text.replace(/\b(\d{1,2})(?=DE\b)/g, "$1 ");
	text = text.replace(/\b0+(\d+)\b/g, "$1");
	text = text.replace(new RegExp(`\\b(\\d{1,2})\\s+(${MONTH_WORD})\\b`), "$1 DE $2");
	text = text.replace(/\b(VIAJE|HERNAN|LEANDRO|LEAN|NICOLAS|NICO|NEEZ|ZIPPIN|FLEX|FLETE|CHAZKI|ME)\b.*$/, "");
	return text.replace(/\s+/g, " ").trim();
}
var SHEET_HEX = {
	"#4a86e8": "incompleto",
	"#ff00ff": "completo",
	"#00ff00": "separado",
	"#ffff00": "bajar",
	"#ff9900": "control1",
	"#00ffff": "control2",
	"#ff0000": "cancelado"
};
function transporteVista(row) {
	return row.vuelta ? `${row.trans} · ${row.vuelta}` : row.trans;
}
function markIdFromHex(value) {
	return SHEET_HEX[value.trim().toLowerCase()] ?? null;
}
function sheetPaint(row) {
	const cell = [...row].reverse().find((value) => value.trim().startsWith("@@COLOR:"));
	if (!cell) return {
		marcaHoja: null,
		etiquetadoHoja: false,
		resalte: ""
	};
	const mueble = markIdFromHex(/m=(#[0-9a-fA-F]{3,8})/.exec(cell)?.[1] ?? "");
	const nombre = markIdFromHex(/n=(#[0-9a-fA-F]{3,8})/.exec(cell)?.[1] ?? "");
	const cancelado = mueble === "cancelado" || nombre === "cancelado";
	const resalte = /(?:^|;)h=([0-9|-]+)/.exec(cell)?.[1] ?? "";
	return {
		marcaHoja: cancelado ? "cancelado" : mueble || nombre,
		etiquetadoHoja: !cancelado && Boolean(nombre),
		resalte
	};
}
function sectionMark(cliente, mueble, venta, trans = "") {
	if (/^\d{6,}$/.test((venta || "").replace(/\s/g, ""))) return "";
	if (/sku|[A-Za-z]{2,}-\d/i.test(mueble)) return "";
	const text = norm(`${cliente} ${mueble} ${trans}`);
	const viaje = text.match(/\bVIAJE\s*(\d+)\b/);
	if (viaje) return `Viaje ${viaje[1]}`;
	if (/\b2\s*DA\s+VUELTA\b|\bSEGUNDA\s+VUELTA\b/.test(text)) return "2da vuelta";
	if (/\bNO\s+ORDENADO\b/.test(text)) return "No ordenado";
	return "";
}
function splitDay(label) {
	const base = canonicalDay(label);
	const carrier = dayText(label).match(/\b(HERNAN\s*2|HERNAN|LEANDRO|LEAN|NICOLAS|NICO|NEEZ|ZIPPIN|FLEX|FLETE|CHAZKI|ME)\b/);
	if (!carrier) return {
		base,
		grupo: "General"
	};
	const raw = carrier[1].replace(/\s+/g, " ");
	if (raw.startsWith("HERNAN")) return {
		base,
		grupo: raw.includes("2") ? "HERNAN 2" : "HERNAN"
	};
	if (raw.startsWith("LEAN")) return {
		base,
		grupo: "LEAN"
	};
	if (raw.startsWith("NICO")) return {
		base,
		grupo: "NICO"
	};
	return {
		base,
		grupo: raw
	};
}
var MONTHS = [
	"ENERO",
	"FEBRERO",
	"MARZO",
	"ABRIL",
	"MAYO",
	"JUNIO",
	"JULIO",
	"AGOSTO",
	"SEPTIEMBRE",
	"OCTUBRE",
	"NOVIEMBRE",
	"DICIEMBRE"
];
/** Calendar order, so lunes 14 queda antes que martes 15 aunque la hoja los cargue al revés. */
function dayStamp(label, now = /* @__PURE__ */ new Date()) {
	const match = canonicalDay(label).match(new RegExp(`\\b(\\d{1,2})\\s+DE\\s+(${MONTHS.join("|")})\\b`));
	if (!match) return 0;
	const day = Number(match[1]);
	const month = MONTHS.indexOf(match[2]) + 1;
	if (!month || day < 1 || day > 31) return 0;
	const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
		timeZone: "America/Argentina/Buenos_Aires",
		year: "numeric",
		month: "numeric"
	}).formatToParts(now).map((part) => [part.type, part.value]));
	let year = Number(parts.year);
	if (month > Number(parts.month) + 1) year -= 1;
	return year * 1e4 + month * 100 + day;
}
function todaySheetDay(days, now = /* @__PURE__ */ new Date()) {
	const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
		timeZone: "America/Argentina/Buenos_Aires",
		weekday: "short",
		day: "numeric",
		month: "numeric"
	}).formatToParts(now).map((part) => [part.type, part.value]));
	const id = `${{
		Sun: "DOMINGO",
		Mon: "LUNES",
		Tue: "MARTES",
		Wed: "MIERCOLES",
		Thu: "JUEVES",
		Fri: "VIERNES",
		Sat: "SABADO"
	}[parts.weekday] ?? ""} ${Number(parts.day)} DE ${MONTHS[Number(parts.month) - 1] ?? ""}`;
	if (days.includes(id)) return id;
	const today = dayStamp(id, now);
	const sorted = [...days].sort((a, b) => dayStamp(a, now) - dayStamp(b, now));
	return sorted.find((day) => dayStamp(day, now) >= today) ?? sorted.filter((day) => dayStamp(day, now) > 0).at(-1) ?? days.at(-1) ?? "";
}
function bannerLabel(cliente, mueble) {
	if (/^(LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO|DOMINGO)$/.test(dayText(cliente)) && mueble) return `${cliente} ${mueble}`;
	if (isDayLabel(cliente)) return cliente;
	if (isDayLabel(mueble)) return mueble;
	const dateOnly = new RegExp(`^\\d{1,2}\\s+DE\\s+(${MONTH_WORD})\\b`);
	if (dateOnly.test(dayText(cliente))) return cliente;
	if (dateOnly.test(dayText(mueble))) return mueble;
	if (/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(clean(cliente))) return cliente;
	if (/^\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?$/.test(clean(mueble))) return mueble;
	return "";
}
function splitArticulo(articulo) {
	const text = clean(articulo);
	const idx = text.lastIndexOf(" - ");
	if (idx === -1) return {
		familia: text,
		color: ""
	};
	return {
		familia: text.slice(0, idx).trim(),
		color: text.slice(idx + 3).trim()
	};
}
function laneOf(volvio, seguimiento) {
	const a = norm(volvio);
	const b = norm(seguimiento);
	if (b.includes("REINTEGRADO") || b.includes("PAGADO")) return "cerrado";
	if (a.includes("ROTO") || a.includes("SINIESTRO")) return "alerta";
	if (b.includes("PIEZA") || b.includes("ESPERANDO") || a.includes("DEVOL")) return "deposito";
	if (a.includes("RECLAMO")) return "oficina";
	if (b || a) return "deposito";
	return "oficina";
}
function stockHasDiff(row) {
	const raw = row.diferencia.replace(",", ".").trim();
	if (!raw) return false;
	const n = Number(raw);
	return Number.isFinite(n) ? n !== 0 : true;
}
function isOpenCaso(caso) {
	return !norm(caso.seguimiento).includes("REINTEGRADO");
}
function parseCsv(text) {
	const rows = [];
	let row = [];
	let cur = "";
	let quoted = false;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (quoted) {
			if (ch === "\"") {
				if (text[i + 1] === "\"") {
					cur += "\"";
					i++;
				} else quoted = false;
			} else cur += ch;
		} else if (ch === "\"") quoted = true;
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
function sheetsOf(text) {
	const parts = text.split(/^--- Sheet: (.*) ---$/m);
	const map = /* @__PURE__ */ new Map();
	for (let i = 1; i < parts.length; i += 2) map.set(parts[i].trim(), parseCsv(parts[i + 1] ?? ""));
	return map;
}
function col(row, index) {
	return clean(row[index]);
}
function casoFromDev(row, withPieza) {
	if (withPieza) return {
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
		motivo: col(row, 14)
	};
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
		motivo: col(row, 20) || col(row, 14)
	};
}
function skipHeader(rows, header) {
	if (rows.length === 0) return rows;
	if (norm(rows[0].join(" ")).includes(header)) return rows.slice(1);
	return rows;
}
function parseExport(text) {
	const sheets = sheetsOf(text);
	const precios = skipHeader(sheets.get("LISTA DE PRECIOS") ?? [], "CANAL").map((row) => {
		const articulo = col(row, 3);
		const parts = splitArticulo(articulo);
		return {
			sku: col(row, 0),
			articulo,
			pvp: col(row, 4),
			color: parts.color,
			familia: parts.familia
		};
	}).filter((row) => row.articulo || row.sku);
	const stock = skipHeader(sheets.get("RECUENTO DE STOCK") ?? [], "SKU").map((row) => ({
		sku: col(row, 0),
		articulo: col(row, 1),
		caja1: col(row, 2),
		caja2: col(row, 3),
		total: col(row, 4),
		ecom: col(row, 5),
		diferencia: col(row, 6)
	})).filter((row) => row.sku || row.articulo);
	const devoluciones = skipHeader(sheets.get("DEVOLUCIONES SINIESTROS") ?? [], "MES").map((row) => casoFromDev(row, true)).filter((row) => row.sku || row.producto || row.cliente || row.pedido);
	const catalog = nameCatalog(precios);
	const envioDays = [];
	const seenDays = /* @__PURE__ */ new Set();
	const envios = [];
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
			sheetRow
		});
	}
	envioDays.sort((a, b) => dayStamp(a) - dayStamp(b));
	const armados = skipHeader(sheets.get("MUEBLES ARMADOS") ?? [], "VENTA").map((row) => ({
		venta: col(row, 0),
		mueble: col(row, 1),
		fecha: col(row, 2),
		separado: col(row, 3),
		estado: col(row, 4),
		entrega: col(row, 5),
		urgente: col(row, 6)
	})).filter((row) => row.venta || row.mueble);
	const reclamar = (sheets.get("RECLAMAR") ?? []).map((row) => ({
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
		motivo: col(row, 12)
	})).filter((row) => row.cliente || row.producto || row.pedido);
	const flexRows = sheets.get("ENVIOS FLEX") ?? [];
	const flexBody = flexRows[0] && norm(col(flexRows[0], 0)).includes("CHAZKI") ? flexRows.slice(1) : flexRows;
	const flexChazki = [];
	const flexNeez = [];
	for (const row of flexBody) {
		if (col(row, 0) || col(row, 1)) flexChazki.push({
			sku: col(row, 0),
			nombre: col(row, 1)
		});
		if (col(row, 3) || col(row, 4)) flexNeez.push({
			sku: col(row, 3),
			nombre: col(row, 4)
		});
	}
	const historico = skipHeader(sheets.get("HISTORICO-DEV-SIN") ?? [], "MES").map((row) => casoFromDev(row, false)).filter((row) => row.sku || row.producto || row.cliente);
	const reserva = (sheets.get("RESERVA DE STOCK") ?? []).filter((row) => norm(col(row, 0)) !== "CANTIDAD").map((row) => ({
		cantidad: col(row, 0),
		producto: col(row, 1),
		fecha: col(row, 2),
		venta: col(row, 3),
		canal: col(row, 4)
	})).filter((row) => {
		if (!row.producto || row.producto.startsWith("=")) return false;
		const blob = norm(`${row.producto} ${row.cantidad}`);
		return !blob.includes("RESTA ENTRE") && !blob.includes("ASI ME TIENE") && !blob.includes("COPIAR EL NUMERO");
	});
	const claveles = skipHeader(sheets.get("CLAVELES") ?? [], "MUEBLE").map((row) => ({
		sku: col(row, 1),
		nombre: col(row, 0)
	})).filter((row) => row.nombre && norm(row.nombre) !== "NO" && !row.nombre.startsWith("="));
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
		clavelesNote: claveles.length === 0 ? "La hoja CLAVELES está oculta y sus fórmulas quedaron en #REF. No hay cantidades usables." : ""
	};
}
/** Patch shipment rows from a small tail read, without downloading the whole sheet. */
function applyEnvioTail(book, rows, replaceWindow) {
	if (!rows.length) return;
	const catalog = nameCatalog(book.precios);
	const ordered = [...rows].sort((a, b) => a.row - b.row);
	const byRow = /* @__PURE__ */ new Map();
	for (const envio of book.envios) if (envio.sheetRow) byRow.set(envio.sheetRow, envio);
	const previous = [...book.envios].reverse().find((envio) => envio.sheetRow && envio.sheetRow < ordered[0].row);
	let day = previous?.day || "Sin día";
	let grupo = previous?.grupo || "General";
	let viaje = previous?.viaje || "";
	let vuelta = previous?.vuelta || "";
	const seen = /* @__PURE__ */ new Set();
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
		const paint = sheetPaint([
			"",
			"",
			"",
			"",
			"",
			`@@COLOR:m=${item.mark ?? ""};n=${item.name ?? ""}`
		]);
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
			sheetRow: item.row
		};
		book.envios.push(created);
		byRow.set(item.row, created);
	}
	if (replaceWindow) {
		const min = ordered[0].row;
		const max = ordered[ordered.length - 1].row;
		book.envios = book.envios.filter((envio) => !envio.sheetRow || envio.sheetRow < min || envio.sheetRow > max || seen.has(envio.sheetRow));
	}
	book.envioDays.sort((a, b) => dayStamp(a) - dayStamp(b));
}
//#endregion
export { stockHasDiff as a, parseExport as i, isOpenCaso as n, todaySheetDay as o, laneOf as r, transporteVista as s, applyEnvioTail as t };
