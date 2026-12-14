import { o as __toESM } from "../_runtime.mjs";
import { U as isRedirect, b as require_jsx_runtime, q as require_react, y as useRouter } from "../_libs/@tanstack/react-router+[...].mjs";
import { n as createServerFn } from "./ssr.mjs";
import { a as fetchSummary, d as CONNECTOR_TOKEN_READY_EVENT, i as fetchSheet, l as saveScriptUrl, n as catchUpSheet, o as moveEnvio, r as createSsrRpc, s as paintEnvio, t as Route } from "./router-D1DdHPD8.mjs";
import { n as envioKey, r as markById, t as MARKS } from "./marks-BlFNLCrD.mjs";
import { a as stockHasDiff, n as isOpenCaso, r as laneOf, s as transporteVista } from "./parse-workbook-CuRWC8Zl.mjs";
import { _ as Check, a as Tag, b as Archive, c as RefreshCw, d as LayoutDashboard, f as Hammer, g as ChevronLeft, h as ChevronRight, l as Package, m as ChevronUp, n as Undo2, o as Sprout, p as ExternalLink, r as Truck, s as Search, t as X, u as Menu, v as CalendarClock, y as Boxes } from "../_libs/lucide-react.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-C0lD7Lvq.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
function isLoginRequired(result) {
	return result.ok === false && result.loginRequired === true;
}
function isFramed() {
	try {
		return window.self !== window.top;
	} catch {
		return true;
	}
}
function redirectToLoginIfRequired(result) {
	if (!isLoginRequired(result)) return false;
	const url = result.loginUrl;
	if (!url) return false;
	if (typeof window === "undefined") return false;
	if (isFramed()) {
		const opened = window.open(url, "_blank");
		if (opened) {
			opened.opener = null;
			return true;
		}
	}
	window.location.assign(url);
	return true;
}
function useServerFn(serverFn) {
	const router = useRouter();
	return import_react.useCallback(async (...args) => {
		try {
			const res = await serverFn(...args);
			if (isRedirect(res)) throw res;
			return res;
		} catch (err) {
			if (isRedirect(err)) {
				err.options._fromLocation = router.stores.location.get();
				return router.navigate(router.resolveRedirect(err).options);
			}
			throw err;
		}
	}, [router, serverFn]);
}
var getConnectorReadiness = createServerFn({ method: "POST" }).handler(createSsrRpc("ac303419f3bd6f94ee837f95e91005a600278deed4876cb96a25aa0d69185951"));
var READINESS_PROBE_DELAYS_MS = [
	1e3,
	2e3,
	3e3,
	5e3
];
var READINESS_PROBE_MAX_TOTAL_MS = 18e4;
function readinessProbeDelayMs(attempt) {
	return READINESS_PROBE_DELAYS_MS[Math.min(Math.max(attempt, 0), READINESS_PROBE_DELAYS_MS.length - 1)];
}
function readinessProbeExhausted(startedAtMs, nowMs) {
	return nowMs - startedAtMs >= READINESS_PROBE_MAX_TOTAL_MS;
}
var READINESS_PROBE_TIMEOUT_MS = 1e4;
function withTimeout(promise, ms) {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(null), ms);
		const settle = (value) => {
			clearTimeout(timer);
			resolve(value);
		};
		promise.then(settle, () => settle(null));
	});
}
async function isConnectorReady() {
	return (await withTimeout(getConnectorReadiness(), READINESS_PROBE_TIMEOUT_MS))?.ready === true;
}
/**
* While `waiting` is true (a connector call returned `pending`), probes the
* server for the connector token and calls `refetch` once it is present. The
* probe is a header check on the app's own server — it never reaches the gate.
* A `connector-token-ready` bridge event from the Grok preview chrome triggers
* `refetch` immediately. A top-level page (download/export, local dev, the
* sandbox's own `npm run preview`) is not framed by any preview, so no token
* can ever arrive: the hook reports `not_embedded` without probing. Any framed
* page probes, even when the parent origin cannot be resolved (empty referrer,
* no `ancestorOrigins`): the token comes through the preview proxy, and the
* bridge event is only the faster signal.
*/
function useRefetchWhenConnectorReady(waiting, refetch) {
	const refetchRef = (0, import_react.useRef)(refetch);
	const [timedOut, setTimedOut] = (0, import_react.useState)(false);
	const [notEmbedded, setNotEmbedded] = (0, import_react.useState)(false);
	(0, import_react.useEffect)(() => {
		refetchRef.current = refetch;
	}, [refetch]);
	(0, import_react.useEffect)(() => {
		if (!waiting) return;
		if (!isFramed()) {
			setNotEmbedded(true);
			return () => setNotEmbedded(false);
		}
		let cancelled = false;
		let refetching = false;
		let attempt = 0;
		let timer;
		const startedAt = Date.now();
		const runRefetch = async () => {
			if (refetching) return;
			refetching = true;
			try {
				await refetchRef.current();
			} catch {} finally {
				refetching = false;
			}
		};
		const schedule = () => {
			timer = setTimeout(probe, readinessProbeDelayMs(attempt));
			attempt += 1;
		};
		const probe = async () => {
			if (cancelled || readinessProbeExhausted(startedAt, Date.now())) return;
			const ready = await isConnectorReady();
			if (cancelled) return;
			if (ready) await runRefetch();
			if (!cancelled) schedule();
		};
		const onTokenReady = () => {
			runRefetch();
		};
		const deadline = setTimeout(() => {
			if (!cancelled) setTimedOut(true);
		}, READINESS_PROBE_MAX_TOTAL_MS);
		window.addEventListener(CONNECTOR_TOKEN_READY_EVENT, onTokenReady);
		schedule();
		return () => {
			cancelled = true;
			clearTimeout(deadline);
			if (timer !== void 0) clearTimeout(timer);
			window.removeEventListener(CONNECTOR_TOKEN_READY_EVENT, onTokenReady);
			setTimedOut(false);
		};
	}, [waiting]);
	if (!waiting) return "idle";
	if (notEmbedded) return "not_embedded";
	return timedOut ? "timed_out" : "waiting";
}
var Codigo_default = "/**\n * Pegar en la hoja: Extensiones → Apps Script. Reemplazá todo y guardá.\n * Implementar → Nueva implementación → Aplicación web.\n * Ejecutar como: Yo. Quién tiene acceso: Cualquier persona.\n * Si ya había una implementación, hay que publicar una nueva para que entre este código.\n * Después, en el editor, elegir la función instalar y pulsar Ejecutar una vez.\n */\nfunction doGet(e) {\n  try {\n    if (e && e.parameter && e.parameter.ping === \"1\") {\n      return ContentService.createTextOutput(\n        JSON.stringify({ ok: true, fast: 1, move: 1, fingerprint: fastFingerprint_() }),\n      ).setMimeType(ContentService.MimeType.JSON);\n    }\n    if (e && e.parameter && e.parameter.tail === \"1\") {\n      return ContentService.createTextOutput(JSON.stringify(tail_())).setMimeType(ContentService.MimeType.JSON);\n    }\n    return ContentService.createTextOutput(exportBook_()).setMimeType(ContentService.MimeType.TEXT);\n  } catch (error) {\n    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(error) })).setMimeType(\n      ContentService.MimeType.JSON,\n    );\n  }\n}\n\nfunction doPost(e) {\n  try {\n    var data = JSON.parse((e && e.postData && e.postData.contents) || \"{}\");\n    var result = data.action === \"move\" ? moverEnvio_(data) : pintarEnvio_(data);\n    return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);\n  } catch (error) {\n    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: String(error) })).setMimeType(\n      ContentService.MimeType.JSON,\n    );\n  }\n}\n\nfunction moverEnvio_(data) {\n  try {\n    var sheet = SpreadsheetApp.getActive().getSheetByName(\"ENVIOS INTERIOR\");\n    if (!sheet) return { ok: false, error: \"No está la hoja ENVIOS INTERIOR.\" };\n    var from = Number(data.from);\n    var want = Number(data.to);\n    var last = sheet.getLastRow();\n    if (!from || !want || from === want) return { ok: true };\n    if (from < 1 || from > last) return { ok: false, error: \"No encontré esa fila en la hoja. Actualizá y probá de nuevo.\" };\n    var dest = from < want ? want + 1 : want;\n    if (dest < 1) dest = 1;\n    if (dest > last + 1) dest = last + 1;\n    if (dest === from || dest === from + 1) return { ok: true };\n    sheet.moveRows(sheet.getRange(from, 1), dest);\n    PropertiesService.getScriptProperties().setProperty(\"version\", String(new Date().getTime()));\n    return { ok: true, moved: 1 };\n  } catch (error) {\n    return { ok: false, error: String(error) };\n  }\n}\n\nfunction instalar() {\n  ScriptApp.getProjectTriggers().forEach(function (trigger) {\n    if (trigger.getHandlerFunction() === \"marcarCambio\") ScriptApp.deleteTrigger(trigger);\n  });\n  ScriptApp.newTrigger(\"marcarCambio\").forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();\n  marcarCambio();\n}\n\nfunction marcarCambio(e) {\n  var props = PropertiesService.getScriptProperties();\n  props.setProperty(\"version\", String(new Date().getTime()));\n  if (!e || !e.range) return;\n  var range = e.range;\n  var sheet = range.getSheet();\n  if (sheet.getName() !== \"ENVIOS INTERIOR\") return;\n  var height = Math.min(range.getNumRows(), 8);\n  var start = range.getRow();\n  var values = sheet.getRange(start, 1, height, 5).getDisplayValues();\n  var fonts = sheet.getRange(start, 1, height, 2).getFontColors();\n  var backs = sheet.getRange(start, 1, height, 2).getBackgrounds();\n  var events = readEvents_();\n  for (var i = 0; i < values.length; i++) {\n    events.push({\n      row: start + i,\n      values: values[i],\n      mark: paintHex_(fonts[i][1], backs[i][1]),\n      name: paintHex_(fonts[i][0], backs[i][0]),\n    });\n  }\n  while (events.length > 20) events.shift();\n  props.setProperty(\"events\", JSON.stringify(events));\n}\n\nfunction readEvents_() {\n  try {\n    var raw = PropertiesService.getScriptProperties().getProperty(\"events\") || \"[]\";\n    var parsed = JSON.parse(raw);\n    return parsed && parsed.length ? parsed : [];\n  } catch (error) {\n    return [];\n  }\n}\n\nfunction fastFingerprint_() {\n  var version = \"\";\n  try {\n    version = PropertiesService.getScriptProperties().getProperty(\"version\") || \"\";\n  } catch (error) {\n    version = \"\";\n  }\n  var sheet = SpreadsheetApp.getActive().getSheetByName(\"ENVIOS INTERIOR\");\n  if (!sheet) return version || \"0\";\n  var last = sheet.getLastRow();\n  var sample = last > 0 ? sheet.getRange(last, 1, 1, 5).getDisplayValues()[0].join(\"|\") : \"\";\n  return version + \"|\" + last + \"|\" + sample;\n}\n\nfunction tail_() {\n  var sheet = SpreadsheetApp.getActive().getSheetByName(\"ENVIOS INTERIOR\");\n  var rows = [];\n  if (sheet && sheet.getLastRow() > 0) {\n    var last = sheet.getLastRow();\n    var height = Math.min(200, last);\n    var start = last - height + 1;\n    var values = sheet.getRange(start, 1, height, 5).getDisplayValues();\n    var fonts = sheet.getRange(start, 1, height, 2).getFontColors();\n    var backs = sheet.getRange(start, 1, height, 2).getBackgrounds();\n    for (var i = 0; i < values.length; i++) {\n      if (!values[i].some(function (cell) { return String(cell).trim(); })) continue;\n      rows.push({\n        row: start + i,\n        values: values[i],\n        mark: paintHex_(fonts[i][1], backs[i][1]),\n        name: paintHex_(fonts[i][0], backs[i][0]),\n      });\n    }\n  }\n  return { ok: true, fingerprint: fastFingerprint_(), rows: rows, events: readEvents_() };\n}\n\nfunction fingerprint_() {\n  var version = \"\";\n  try {\n    version = PropertiesService.getScriptProperties().getProperty(\"version\") || \"\";\n  } catch (error) {\n    version = \"\";\n  }\n  var bits = [version];\n  SpreadsheetApp.getActive()\n    .getSheets()\n    .forEach(function (sheet) {\n      var last = sheet.getLastRow();\n      var cols = Math.max(1, Math.min(sheet.getLastColumn(), 6));\n      var sample = last > 0 ? sheet.getRange(last, 1, 1, cols).getDisplayValues()[0].join(\"|\") : \"\";\n      bits.push(sheet.getName() + \":\" + last + \":\" + sample);\n    });\n  return bits.join(\"\\n\");\n}\n\nfunction exportBook_() {\n  var parts = [];\n  SpreadsheetApp.getActive()\n    .getSheets()\n    .forEach(function (sheet) {\n      parts.push(\"--- Sheet: \" + sheet.getName() + \" ---\");\n      if (sheet.getName() === \"ENVIOS INTERIOR\") {\n        exportEnvios_(sheet, parts);\n        return;\n      }\n      var rows = sheet.getDataRange().getDisplayValues();\n      rows.forEach(function (row) {\n        if (!row.some(function (cell) { return String(cell).trim(); })) return;\n        parts.push(row.map(csvCell_).join(\",\"));\n      });\n    });\n  return parts.join(\"\\n\");\n}\n\nfunction exportEnvios_(sheet, parts) {\n  var height = Math.max(sheet.getLastRow(), 1);\n  var width = Math.max(5, Math.min(sheet.getLastColumn(), 8));\n  var values = sheet.getRange(1, 1, height, width).getDisplayValues();\n  var colorFrom = Math.max(1, height - 2499);\n  var colorRows = height - colorFrom + 1;\n  var fonts = [];\n  var backs = [];\n  try {\n    fonts = sheet.getRange(colorFrom, 1, colorRows, 2).getFontColors();\n    backs = sheet.getRange(colorFrom, 1, colorRows, 2).getBackgrounds();\n  } catch (error) {\n    fonts = [];\n    backs = [];\n  }\n  var richStart = Math.max(colorFrom, height - 799);\n  var richValues = [];\n  try {\n    richValues = sheet.getRange(richStart, 2, height - richStart + 1, 1).getRichTextValues();\n  } catch (error) {\n    richValues = [];\n  }\n  values.forEach(function (row, index) {\n    if (!row.some(function (cell) { return String(cell).trim(); })) return;\n    var cells = row.map(csvCell_);\n    var colorIndex = index + 1 - colorFrom;\n    var mark = colorIndex >= 0 && fonts[colorIndex] ? paintHex_(fonts[colorIndex][1], backs[colorIndex][1]) : \"\";\n    var name = colorIndex >= 0 && fonts[colorIndex] ? paintHex_(fonts[colorIndex][0], backs[colorIndex][0]) : \"\";\n    var richIndex = index + 1 - richStart;\n    var hint = richIndex >= 0 && richValues[richIndex] ? highlightSpans_(richValues[richIndex][0]) : \"\";\n    if (mark || name || hint) cells.push(csvCell_(\"@@COLOR:m=\" + (mark || \"\") + \";n=\" + (name || \"\") + (hint ? \";h=\" + hint : \"\")));\n    cells.push(csvCell_(\"@@ROW:\" + (index + 1)));\n    parts.push(cells.join(\",\"));\n  });\n}\n\nfunction highlightSpans_(rich) {\n  if (!rich) return \"\";\n  var full = String(rich.getText() || \"\");\n  if (!full) return \"\";\n  var runs = rich.getRuns();\n  if (!runs || !runs.length) return \"\";\n  var styles = [];\n  var at = 0;\n  for (var i = 0; i < runs.length; i++) {\n    var run = runs[i];\n    var text = String(run.getText() || \"\");\n    var style = run.getTextStyle();\n    var start = typeof run.getStartIndex === \"function\" ? run.getStartIndex() : at;\n    var end = typeof run.getEndIndex === \"function\" ? run.getEndIndex() : start + text.length;\n    styles.push({\n      start: start,\n      end: end,\n      bold: Boolean(style && style.isBold && style.isBold() === true),\n      color: String((style && style.getForegroundColor && style.getForegroundColor()) || \"\").toLowerCase(),\n    });\n    at = end;\n  }\n  var total = full.length;\n  var boldCount = 0;\n  var score = {};\n  styles.forEach(function (item) {\n    var len = Math.max(0, item.end - item.start);\n    if (item.bold) boldCount += len;\n    var key = item.color || \"#000000\";\n    score[key] = (score[key] || 0) + len;\n  });\n  var base = \"#000000\";\n  var best = -1;\n  Object.keys(score).forEach(function (key) {\n    if (score[key] > best) {\n      best = score[key];\n      base = key;\n    }\n  });\n  var allBold = boldCount >= total && total > 0;\n  var spans = [];\n  styles.forEach(function (item) {\n    if (item.end <= item.start) return;\n    var different = item.color && item.color !== base && item.color !== \"#000000\" && item.color !== \"#ffffff\" && item.color !== \"#fff\";\n    if ((item.bold && !allBold) || different) spans.push(item.start + \"-\" + item.end);\n  });\n  var covered = spans.reduce(function (sum, span) {\n    var bits = span.split(\"-\");\n    return sum + (Number(bits[1]) - Number(bits[0]));\n  }, 0);\n  if (!spans.length || covered >= total) return \"\";\n  return spans.join(\"|\");\n}\n\nfunction paintHex_(font, back) {\n  var f = keptColor_(font);\n  var b = keptColor_(back);\n  if (isStatus_(f)) return f;\n  if (isStatus_(b)) return b;\n  return \"\";\n}\n\nfunction isStatus_(hex) {\n  return (\n    hex === \"#4a86e8\" ||\n    hex === \"#ff00ff\" ||\n    hex === \"#00ff00\" ||\n    hex === \"#ffff00\" ||\n    hex === \"#ff9900\" ||\n    hex === \"#00ffff\" ||\n    hex === \"#ff0000\"\n  );\n}\n\nfunction keptColor_(value) {\n  var hex = String(value || \"\").trim().toLowerCase();\n  if (!hex || hex === \"#000000\" || hex === \"#ffffff\" || hex === \"#fff\" || hex === \"#000\") return \"\";\n  return hex;\n}\n\nfunction csvCell_(value) {\n  var text = value == null ? \"\" : String(value);\n  if (/[\",\\n\\r]/.test(text)) return '\"' + text.replace(/\"/g, '\"\"') + '\"';\n  return text;\n}\n\nfunction pintarEnvio_(data) {\n  var sheet = SpreadsheetApp.getActive().getSheetByName(\"ENVIOS INTERIOR\");\n  if (!sheet) return { ok: false, error: \"No está la hoja ENVIOS INTERIOR.\" };\n  var last = sheet.getLastRow();\n  if (last < 2) return { ok: false, error: \"La hoja de envíos está vacía.\" };\n  var values = sheet.getRange(1, 1, last, 5).getDisplayValues();\n  var venta = compact_(data.venta);\n  var cliente = norm_(data.cliente);\n  var mueble = norm_(data.mueble).slice(0, 80);\n  var trans = norm_(data.trans);\n  var found = -1;\n  for (var i = values.length - 1; i >= 1; i--) {\n    var row = values[i];\n    var sameClient = norm_(row[0]) === cliente;\n    var sameMueble = norm_(row[1]).slice(0, 80) === mueble;\n    var sameTrans = norm_(row[2] || \"SIN TRANSPORTE\") === (trans || \"SIN TRANSPORTE\");\n    var sameVenta = venta && compact_(row[4]) === venta;\n    if (sameVenta && sameClient && sameMueble) {\n      found = i + 1;\n      break;\n    }\n    if (!venta && sameClient && sameMueble && sameTrans) {\n      found = i + 1;\n      break;\n    }\n  }\n  if (found < 0) return { ok: false, error: \"No encontré esa fila en ENVIOS INTERIOR.\" };\n  sheet.getRange(found, 2).setFontColor(data.muebleColor || null);\n  sheet.getRange(found, 1).setFontColor(data.nombreColor || null);\n  return { ok: true, row: found };\n}\n\nfunction norm_(value) {\n  return String(value || \"\")\n    .replace(/\\s+/g, \" \")\n    .trim()\n    .toUpperCase()\n    .normalize(\"NFD\")\n    .replace(/[\\u0300-\\u036f]/g, \"\");\n}\n\nfunction compact_(value) {\n  return norm_(value).replace(/\\s/g, \"\");\n}\n";
createServerFn({ method: "POST" }).handler(createSsrRpc("1ef2fd9afe1d3d1232305c20cb862859b66bb62b878bbb06d7fa0e3ffdea9cc0"));
var saveOverride = createServerFn({ method: "POST" }).validator((input) => input).handler(createSsrRpc("407f9cb1469da7541e5d7e1d7ae85f9f3c4f0a4f4a3321352e5ee467b7c1283b"));
var clearOverride = createServerFn({ method: "POST" }).validator((input) => input).handler(createSsrRpc("8f7f34557759b23848f6fe4bed9dd98147bcda50d67834f60a6ea7f6f8792e70"));
var ROTULO_KEY = "pys-rotulado";
var DESPACHO_KEY = "pys-despacho";
function blankOverride(rowKey, color) {
	return {
		rowKey,
		sheet: "envios",
		color,
		cliente: null,
		mueble: null,
		trans: null,
		estado: null,
		venta: null,
		nota: null
	};
}
function EnviosBoard({ page, query, facet, limit, onQuery, onFacet, onMore, onDay, onRefresh, selectedDay }) {
	const save = useServerFn(saveOverride);
	const clear = useServerFn(clearOverride);
	const paintSheet = useServerFn(paintEnvio);
	const moveSheet = useServerFn(moveEnvio);
	const [pending, setPending] = (0, import_react.useState)({});
	const [markFilter, setMarkFilter] = (0, import_react.useState)("todos");
	const [onlyUntagged, setOnlyUntagged] = (0, import_react.useState)(false);
	const [rotulos, setRotulos] = (0, import_react.useState)(/* @__PURE__ */ new Set());
	const [despachos, setDespachos] = (0, import_react.useState)(/* @__PURE__ */ new Set());
	const [manualKeys, setManualKeys] = (0, import_react.useState)(null);
	const [ordering, setOrdering] = (0, import_react.useState)(false);
	const [pressed, setPressed] = (0, import_react.useState)(null);
	const [dragging, setDragging] = (0, import_react.useState)(null);
	const [ghost, setGhost] = (0, import_react.useState)(null);
	const [sectionOf, setSectionOf] = (0, import_react.useState)({});
	const [selected, setSelected] = (0, import_react.useState)(null);
	const [notice, setNotice] = (0, import_react.useState)(null);
	const [place, setPlace] = (0, import_react.useState)(0);
	const anchorRef = (0, import_react.useRef)(null);
	const popRef = (0, import_react.useRef)(null);
	const railRef = (0, import_react.useRef)(null);
	const filtersRef = (0, import_react.useRef)(null);
	const [compact, setCompact] = (0, import_react.useState)(false);
	const manualRef = (0, import_react.useRef)(null);
	const sheetRows = (0, import_react.useRef)(/* @__PURE__ */ new Map());
	const movesLeft = (0, import_react.useRef)(0);
	const moveQueue = (0, import_react.useRef)(Promise.resolve());
	const rail = page.days ?? [];
	const chosen = selectedDay || page.day || "";
	const ready = !selectedDay || selectedDay === page.day;
	const railIndex = Math.max(0, rail.findIndex((item) => item.id === chosen));
	(0, import_react.useEffect)(() => {
		setRotulos(readFlags(ROTULO_KEY));
		setDespachos(readFlags(DESPACHO_KEY));
	}, []);
	(0, import_react.useEffect)(() => {
		const node = filtersRef.current;
		if (!node) return;
		const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting), {
			rootMargin: "-112px 0px 0px 0px",
			threshold: 0
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, []);
	(0, import_react.useEffect)(() => {
		(railRef.current?.querySelector("[data-current='true']"))?.scrollIntoView({
			inline: "center",
			block: "nearest"
		});
	}, [chosen]);
	(0, import_react.useEffect)(() => {
		setPending((current) => {
			const next = { ...current };
			let changed = false;
			for (const row of page.rows) {
				const key = envioKey(row);
				const local = next[key];
				if (!local) continue;
				const sheetColor = row.marcaHoja ?? null;
				const sheetTagged = row.etiquetadoHoja;
				const caughtUp = sheetColor === local.color && sheetTagged === local.tagged;
				const moved = sheetColor !== local.baseColor || sheetTagged !== local.baseTagged;
				if (caughtUp || moved) {
					delete next[key];
					changed = true;
				}
			}
			return changed ? next : current;
		});
	}, [page.rows]);
	(0, import_react.useEffect)(() => {
		setSelected(null);
	}, [facet]);
	const viewed = (0, import_react.useMemo)(() => {
		return page.rows.map((row) => {
			const key = envioKey(row);
			const local = pending[key];
			const sheetColor = row.marcaHoja ?? null;
			return {
				key,
				source: row,
				cliente: row.cliente,
				mueble: row.mueble,
				trans: row.trans,
				estado: row.estado,
				venta: row.venta,
				grupo: row.grupo,
				viaje: row.viaje,
				vuelta: row.vuelta,
				marcaHoja: sheetColor,
				etiquetadoHoja: row.etiquetadoHoja,
				resalte: row.resalte,
				color: local ? local.color : sheetColor,
				tagged: local ? local.tagged : row.etiquetadoHoja,
				sheetRow: row.sheetRow
			};
		});
	}, [page.rows, pending]);
	const filtered = viewed.filter((row) => {
		if (facet !== "todos") {
			if (ordering) {
				if (row.trans !== facet.split(" · ")[0]) return false;
			} else if (transporteVista(row) !== facet) return false;
		}
		if (onlyUntagged && row.tagged) return false;
		if (markFilter === "sin" && row.color) return false;
		if (markFilter !== "todos" && markFilter !== "sin" && row.color !== markFilter) return false;
		return matchesLoose(query, [
			row.cliente,
			row.mueble,
			row.venta,
			row.trans,
			row.vuelta,
			row.estado,
			markById(row.color)?.label ?? ""
		]);
	});
	const truck = facet === "todos" ? "" : facet.split(" · ")[0];
	const transportRows = !truck ? [] : viewed.filter((row) => ordering ? row.trans === truck : transporteVista(row) === facet);
	const sequence = manualKeys ? [...manualKeys.map((key) => transportRows.find((row) => row.key === key)).filter((row) => Boolean(row)), ...transportRows.filter((row) => !manualKeys.includes(row.key))] : transportRows;
	const rank = new Map(sequence.map((row, index) => [row.key, index]));
	const sorted = [...filtered].sort((a, b) => (rank.get(a.key) ?? 0) - (rank.get(b.key) ?? 0));
	const shown = sorted.slice(0, limit);
	const packNumbers = new Map(sequence.map((row, index) => [row.key, index + 1]));
	const packing = facet !== "todos";
	const sequenceRef = (0, import_react.useRef)(sequence);
	sequenceRef.current = sequence;
	(0, import_react.useEffect)(() => {
		if (movesLeft.current > 0) return;
		const map = /* @__PURE__ */ new Map();
		for (const row of viewed) if (row.sheetRow) map.set(row.key, row.sheetRow);
		sheetRows.current = map;
	}, [viewed]);
	function toggleFlag(key, current, set, storage) {
		const next = new Set(current);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		set(next);
		writeFlags(storage, next);
	}
	function setManual(keys) {
		manualRef.current = keys;
		setManualKeys(keys);
	}
	(0, import_react.useEffect)(() => {
		setOrdering(false);
		setSectionOf({});
		setManual(null);
	}, [facet, chosen]);
	(0, import_react.useEffect)(() => {
		const manual = manualRef.current;
		if (!manual || facet === "todos") return;
		const current = viewed.filter((row) => facet !== "todos" && row.trans === facet.split(" · ")[0]).map((row) => row.key);
		const pending = manual.filter((key) => current.includes(key));
		if (current.join("|") === pending.join("|")) setManual(null);
	}, [viewed, facet]);
	function rememberSheet(from, want) {
		const next = new Map(sheetRows.current);
		for (const [id, rowNo] of next) if (rowNo === from) next.set(id, want);
		else if (from < want && rowNo > from && rowNo <= want) next.set(id, rowNo - 1);
		else if (want < from && rowNo >= want && rowNo < from) next.set(id, rowNo + 1);
		sheetRows.current = next;
	}
	async function relocate(key, neighbor, place) {
		const from = sheetRows.current.get(key) ?? 0;
		const other = sheetRows.current.get(neighbor) ?? 0;
		if (!from || !other || from === other) {
			if (!from) setNotice("Para guardar el orden en la hoja hay que publicar el script nuevo.");
			return;
		}
		const want = place === "before" ? from < other ? other - 1 : other : from < other ? other : other + 1;
		if (!want || want === from) return;
		const moved = await moveSheet({ data: {
			from,
			to: want
		} });
		if (!moved.ok) {
			setNotice(moved.error);
			return;
		}
		rememberSheet(from, want);
	}
	function queueMove(key, neighbor, place) {
		movesLeft.current += 1;
		moveQueue.current = moveQueue.current.then(async () => {
			try {
				await relocate(key, neighbor, place);
			} finally {
				movesLeft.current -= 1;
				if (movesLeft.current === 0) onRefresh();
			}
		});
	}
	function insertKey(key, neighbor, place) {
		const keys = (manualRef.current ?? sequenceRef.current.map((item) => item.key)).filter((item) => item !== key);
		const at = keys.indexOf(neighbor);
		if (at < 0) return false;
		keys.splice(place === "before" ? at : at + 1, 0, key);
		if (manualRef.current?.join("|") === keys.join("|")) return false;
		setManual(keys);
		const neighborRow = sequenceRef.current.find((item) => item.key === neighbor);
		if (neighborRow) setSectionOf((current) => ({
			...current,
			[key]: current[neighbor] ?? neighborRow.vuelta
		}));
		return true;
	}
	function startDrag(row, event) {
		if (!ordering || event.button !== 0) return;
		event.preventDefault();
		event.stopPropagation();
		const pointerId = event.pointerId;
		const startY = event.clientY;
		const width = (event.currentTarget.closest("[data-envio]") ?? event.currentTarget.parentElement?.querySelector("[data-envio]"))?.getBoundingClientRect().width ?? 280;
		const before = (manualRef.current ?? sequenceRef.current.map((item) => item.key)).join("|");
		let active = false;
		let last = null;
		setPressed(row.key);
		const finish = (ev) => {
			if (ev.pointerId !== pointerId) return;
			window.removeEventListener("pointermove", move);
			window.removeEventListener("pointerup", finish);
			window.removeEventListener("pointercancel", finish);
			document.body.style.removeProperty("user-select");
			document.body.style.touchAction = "";
			setPressed(null);
			setDragging(null);
			setGhost(null);
			if (!active || !last) return;
			const after = (manualRef.current ?? []).join("|");
			if (!after || after === before) return;
			queueMove(row.key, last.neighbor, last.place);
		};
		const move = (ev) => {
			if (ev.pointerId !== pointerId) return;
			if (!active) {
				if (Math.abs(ev.clientY - startY) < 8) return;
				active = true;
				if (!manualRef.current) setManual(sequenceRef.current.map((item) => item.key));
				document.body.style.setProperty("user-select", "none");
				document.body.style.touchAction = "none";
				setDragging(row.key);
				setGhost({
					x: ev.clientX,
					y: ev.clientY,
					width: Math.min(width, 440),
					cliente: row.cliente,
					mueble: row.mueble
				});
			}
			ev.preventDefault();
			if (ev.clientY < 72) window.scrollBy(0, -12);
			else if (ev.clientY > window.innerHeight - 72) window.scrollBy(0, 12);
			setGhost((current) => current ? {
				...current,
				x: ev.clientX,
				y: ev.clientY
			} : current);
			const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-envio]");
			const target = hit?.getAttribute("data-envio");
			if (!target || target === row.key) return;
			const rect = hit?.getBoundingClientRect();
			const place = rect && ev.clientY > rect.top + rect.height / 2 ? "after" : "before";
			if (insertKey(row.key, target, place)) last = {
				neighbor: target,
				place
			};
		};
		window.addEventListener("pointermove", move, { passive: false });
		window.addEventListener("pointerup", finish);
		window.addEventListener("pointercancel", finish);
	}
	function bandOf(row) {
		return sectionOf[row.key] ?? row.vuelta;
	}
	const active = viewed.find((row) => row.key === selected) ?? null;
	function remember(row, color, tagged) {
		setPending((current) => ({
			...current,
			[row.key]: {
				color,
				tagged,
				baseColor: row.marcaHoja,
				baseTagged: row.etiquetadoHoja
			}
		}));
	}
	async function persist(row, color, tagged) {
		remember(row, color, tagged);
		setNotice(null);
		const next = {
			...blankOverride(row.key, color),
			nota: tagged ? "etiquetado" : null,
			cliente: row.cliente,
			mueble: row.mueble,
			trans: row.trans,
			venta: row.venta
		};
		try {
			await save({ data: next });
		} catch {
			setNotice("No se pudo guardar en la app. Se intenta igual en la hoja.");
		}
		const painted = await paintSheet({ data: {
			cliente: row.cliente,
			mueble: row.mueble,
			trans: row.trans,
			venta: row.venta,
			color,
			tagged
		} });
		if (!painted.ok) setNotice(painted.error);
		else onRefresh();
	}
	function open(row, element) {
		anchorRef.current = element;
		setSelected(row.key);
		setPlace((value) => value + 1);
	}
	(0, import_react.useEffect)(() => {
		if (!selected) return;
		const move = () => setPlace((value) => value + 1);
		const onDown = (event) => {
			const target = event.target;
			if (popRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
			setSelected(null);
		};
		const onKey = (event) => {
			if (event.key === "Escape") setSelected(null);
		};
		window.addEventListener("scroll", move, true);
		window.addEventListener("resize", move);
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			window.removeEventListener("scroll", move, true);
			window.removeEventListener("resize", move);
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [selected]);
	const previous = rail[railIndex - 1];
	const following = rail[railIndex + 1];
	const dateLabel = shortDay(rail.find((day) => day.id === chosen)?.label || chosen || "Sin día");
	const transportLabel = facet === "todos" ? "Todos" : (page.facets ?? []).find((item) => item.id === facet)?.label ?? "Todos";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: `sticky top-28 z-10 transition-all duration-500 ease-out ${compact ? "translate-x-0 opacity-100" : "pointer-events-none h-0 -translate-x-8 overflow-hidden opacity-0"}`,
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "inline-flex items-center rounded-full border border-line bg-card/95 px-4 py-2 shadow-md backdrop-blur",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "text-sm font-bold",
						children: dateLabel
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
						className: "ml-8 text-sm font-bold text-deposito",
						children: transportLabel
					})]
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				ref: filtersRef,
				className: "flex flex-col gap-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-center gap-2",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40",
								disabled: !previous,
								onClick: () => previous && onDay(previous.id),
								"aria-label": "Día anterior",
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChevronLeft, { className: "h-5 w-5" })
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
								ref: railRef,
								className: "flex min-w-0 flex-1 gap-2 overflow-x-auto",
								children: rail.map((day) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
									type: "button",
									onClick: () => onDay(day.id),
									className: `shrink-0 rounded-xl px-3 py-2 text-left ${day.id === chosen ? "bg-deposito text-paper" : "border border-line bg-card"}`,
									"data-current": day.id === chosen ? "true" : void 0,
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: "block text-sm font-bold",
										children: shortDay(day.label)
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: `block text-xs ${day.id === chosen ? "text-paper" : "text-muted"}`,
										children: day.count
									})]
								}, day.id))
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40",
								disabled: !following,
								onClick: () => following && onDay(following.id),
								"aria-label": "Día siguiente",
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChevronRight, { className: "h-5 w-5" })
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-wrap gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Chip, {
							on: facet === "todos",
							onClick: () => onFacet("todos"),
							children: "Todos"
						}), (page.facets ?? []).map((item) => {
							const sent = despachos.has(`${chosen}|${item.id}`);
							return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(Chip, {
								on: facet === item.id,
								done: sent,
								onClick: () => onFacet(item.id),
								onDone: () => toggleFlag(`${chosen}|${item.id}`, despachos, setDespachos, DESPACHO_KEY),
								children: [
									item.label,
									" (",
									item.count,
									")"
								]
							}, item.id);
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-wrap items-center gap-2",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
								value: query,
								onChange: (event) => onQuery(event.target.value),
								placeholder: "Buscar palabras sueltas: mueble, color o número",
								className: "min-h-11 min-w-48 flex-1 rounded-xl border border-line bg-card px-3"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("select", {
								value: markFilter,
								onChange: (event) => setMarkFilter(event.target.value),
								className: "min-h-11 rounded-xl border border-line bg-card px-3",
								children: [
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
										value: "todos",
										children: "Todos los estados"
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
										value: "sin",
										children: "Sin marcar"
									}),
									MARKS.map((mark) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
										value: mark.id,
										children: mark.label
									}, mark.id))
								]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								onClick: () => setOnlyUntagged((value) => !value),
								className: `min-h-11 rounded-xl px-3 font-bold ${onlyUntagged ? "bg-deposito text-paper" : "border border-line bg-card"}`,
								children: "No etiquetados"
							}),
							packing ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								onClick: () => setOrdering((value) => !value),
								className: `min-h-11 rounded-xl px-3 font-bold ${ordering ? "bg-deposito text-paper" : "border border-line bg-card"}`,
								children: ordering ? "Listo" : "Ordenar"
							}) : null
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
						className: "text-sm text-muted",
						children: ["El listado sigue el orden de la hoja. Entre paréntesis, la cantidad de ventas de ese viaje.", ordering ? " Ahora ves todos los viajes de este transporte, separados, para mover una venta de uno a otro." : packing ? " Ordenar abre el listado completo de este transporte." : ""]
					})
				]
			}),
			!ready ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm text-muted",
				children: "Cargando este día…"
			}) : null,
			notice ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "rounded-xl bg-alert-soft px-3 py-2 text-sm text-alert",
				children: notice
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: `hidden md:block ${ordering ? "pl-4" : ""}`,
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: `rounded-xl border border-line bg-card ${ordering ? "overflow-visible" : "overflow-hidden"}`,
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("table", {
						className: "w-full text-left text-sm",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("thead", {
							className: "bg-paper text-xs tracking-wide text-muted uppercase",
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("tr", { children: [
								packing ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Nº"
								}) : null,
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Marca"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Cliente"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Mueble"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Transporte"
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("th", {
									className: "px-3 py-2 font-bold",
									children: "Venta"
								})
							] })
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tbody", { children: shown.map((row, index) => {
							const band = bandOf(row);
							const previous = shown[index - 1];
							const split = Boolean(band || previous && bandOf(previous)) && (!previous || bandOf(previous) !== band || previous.trans !== row.trans);
							const number = packNumbers.get(row.key);
							const lifted = dragging === row.key;
							const held = pressed === row.key || lifted;
							return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_react.Fragment, { children: [split ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("tr", {
								className: "bg-deposito-soft",
								children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
									colSpan: packing ? 6 : 5,
									className: "px-3 py-2 text-sm font-bold",
									children: band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`
								})
							}) : null, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("tr", {
								"data-envio": row.key,
								onClick: (event) => open(row, event.currentTarget),
								className: `border-t border-line transition-colors ${held ? "bg-deposito-soft outline outline-2 outline-deposito" : "cursor-pointer"} ${lifted ? "border-dashed opacity-60" : ""} ${!held && row.color ? markById(row.color)?.soft : ""} ${selected === row.key && !held ? "outline outline-deposito" : ""}`,
								children: [
									packing ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("td", {
										className: "relative px-3 py-2",
										children: [ordering ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DragGrip, { onPointerDown: (event) => startDrag(row, event) }) : null, /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PackMark, {
											number: number ?? 0,
											done: rotulos.has(row.key),
											onToggle: () => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)
										})]
									}) : null,
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "px-3 py-2",
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Swatch, { id: row.color })
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "px-3 py-2 font-bold",
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
											className: "inline-flex flex-wrap items-center gap-2",
											children: [lifted ? "Soltar aquí" : row.cliente || "Sin cliente", !lifted && row.color === "cancelado" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CancelBadge, {}) : !lifted && row.tagged ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TagBadge, {}) : null]
										})
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "max-w-xs px-3 py-2",
										children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MuebleText, {
											text: row.mueble,
											marks: row.resalte
										})
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "px-3 py-2",
										children: transporteVista(row)
									}),
									/* @__PURE__ */ (0, import_jsx_runtime.jsx)("td", {
										className: "px-3 py-2",
										children: row.venta
									})
								]
							})] }, row.key);
						}) })]
					})
				})
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: `flex flex-col gap-2 md:hidden ${ordering ? "pl-4" : ""}`,
				children: shown.map((row, index) => {
					const mark = markById(row.color);
					const band = bandOf(row);
					const previous = shown[index - 1];
					const split = Boolean(band || previous && bandOf(previous)) && (!previous || bandOf(previous) !== band || previous.trans !== row.trans);
					const number = packNumbers.get(row.key);
					const lifted = dragging === row.key;
					const held = pressed === row.key || lifted;
					return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_react.Fragment, { children: [split ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "rounded-xl bg-deposito-soft px-3 py-2 text-sm font-bold",
						children: band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`
					}) : null, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "relative",
						children: [ordering ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DragGrip, { onPointerDown: (event) => startDrag(row, event) }) : null, /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							"data-envio": row.key,
							onClick: (event) => open(row, event.currentTarget),
							className: `rounded-xl border p-3 text-left transition-colors ${held ? "border-deposito bg-deposito-soft" : "cursor-pointer border-line bg-card"} ${lifted ? "border-dashed opacity-60" : ""} ${!held ? mark?.soft ?? "" : ""}`,
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `mb-2 block h-2 w-16 rounded-sm ${mark?.swatch ?? "bg-line"}` }),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "flex items-start justify-between gap-2",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
										className: "font-bold",
										children: [
											packing && number ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
												className: "mr-2 inline-flex align-middle",
												children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PackMark, {
													number,
													done: rotulos.has(row.key),
													onToggle: () => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)
												})
											}) : null,
											lifted ? "Soltar aquí" : row.cliente || "Sin cliente",
											!lifted && row.color === "cancelado" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
												className: "ml-2",
												children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CancelBadge, {})
											}) : !lifted && row.tagged ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
												className: "ml-2",
												children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(TagBadge, {})
											}) : null
										]
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Swatch, { id: row.color })]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
									className: "mt-1 text-sm",
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MuebleText, {
										text: row.mueble,
										marks: row.resalte
									})
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
									className: "mt-1 text-sm text-muted",
									children: [transporteVista(row), row.venta ? ` · ${row.venta}` : ""]
								})
							]
						})]
					})] }, row.key);
				})
			}),
			shown.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted",
				children: "Nada en este día con ese filtro."
			}) : null,
			shown.length < sorted.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: [
					"Ver más (",
					sorted.length - shown.length,
					")"
				]
			}) : null,
			active ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StatusPop, {
				popRef,
				row: active,
				anchor: anchorRef.current,
				place,
				onPaint: (color) => {
					persist(active, color, color === "cancelado" ? false : active.tagged);
					setSelected(null);
				},
				onTag: () => {
					if (active.color === "cancelado") return;
					persist(active, active.color, !active.tagged);
				},
				onClear: () => {
					setSelected(null);
					(async () => {
						try {
							await clear({ data: { rowKey: active.key } });
						} catch {}
						await persist(active, null, false);
					})();
				},
				onClose: () => setSelected(null)
			}) : null,
			ghost ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "pointer-events-none fixed z-50 rounded-2xl border-2 border-deposito bg-card p-3 shadow-2xl",
				style: {
					top: Math.max(12, ghost.y - 28),
					left: `clamp(12px, ${ghost.x - 28}px, calc(100vw - ${ghost.width + 12}px))`,
					width: ghost.width
				},
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-bold",
					children: ghost.cliente || "Sin cliente"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "mt-1 line-clamp-2 text-sm text-muted",
					children: ghost.mueble || "Sin mueble"
				})]
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				className: `fixed right-5 bottom-5 z-30 grid h-12 w-12 place-items-center rounded-full bg-deposito text-paper shadow-lg transition duration-300 ${compact ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"}`,
				"aria-label": "Volver a los filtros",
				children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ChevronUp, { className: "h-6 w-6" })
			})
		]
	});
}
function DragGrip({ onPointerDown }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
		type: "button",
		"aria-label": "Arrastrar para ordenar",
		"data-grip": "",
		onPointerDown,
		onClick: (event) => event.stopPropagation(),
		className: "absolute top-1/2 -left-4 z-10 h-8 w-1.5 -translate-y-1/2 touch-none cursor-grab rounded-full bg-muted active:bg-deposito"
	});
}
function matchesLoose(query, fields) {
	const words = query.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es").split(/[^a-z0-9]+/i).filter(Boolean);
	if (!words.length) return true;
	const hay = fields.join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
	return words.every((word) => hay.includes(word));
}
function readFlags(key) {
	try {
		const raw = JSON.parse(window.localStorage.getItem(key) || "[]");
		return new Set(Array.isArray(raw) ? raw.filter((item) => typeof item === "string") : []);
	} catch {
		return /* @__PURE__ */ new Set();
	}
}
function writeFlags(key, values) {
	window.localStorage.setItem(key, JSON.stringify([...values]));
}
function shortDay(value) {
	const parts = value.split(/\s+/).filter(Boolean);
	const text = [
		(parts[0] ?? value).slice(0, 3),
		parts[1] ?? "",
		(parts[3] ?? parts[2] ?? "").slice(0, 3)
	].filter(Boolean).join(" ");
	return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}
function Chip({ on, done = false, onClick, onDone, children }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
		className: `inline-flex min-h-10 items-center rounded-full ${on ? "bg-deposito text-paper" : done ? "border border-swatch-separado bg-swatch-separado-soft text-ink" : "border border-line bg-card"}`,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
			type: "button",
			onClick,
			className: "px-3 py-2 text-sm font-bold",
			children
		}), onDone ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
			type: "button",
			onClick: (event) => {
				event.stopPropagation();
				onDone();
			},
			"aria-label": done ? "Transporte despachado" : "Marcar transporte despachado",
			"aria-pressed": done,
			className: `mr-1 grid size-8 place-items-center rounded-full ${done ? on ? "bg-paper text-deposito" : "bg-swatch-separado text-ink" : on ? "border border-paper/70" : "border border-line"}`,
			children: done ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Check, { className: "size-4" }) : null
		}) : null]
	});
}
function PackMark({ number, done, onToggle }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
		className: "inline-flex items-center gap-1.5",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
			className: "grid h-7 min-w-7 place-items-center rounded-full bg-ink px-1.5 text-xs font-bold text-paper",
			children: number
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
			type: "button",
			onClick: (event) => {
				event.stopPropagation();
				onToggle();
			},
			"aria-label": done ? "Bulto rotulado" : "Marcar bulto rotulado",
			"aria-pressed": done,
			"data-rotulo": "true",
			className: `grid size-7 place-items-center rounded-md border ${done ? "border-swatch-separado bg-swatch-separado text-ink" : "border-line bg-card text-transparent"}`,
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Check, { className: "size-4" })
		})]
	});
}
function Swatch({ id }) {
	const mark = markById(id);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: `inline-block h-4 w-4 rounded-sm ${mark?.swatch ?? "bg-line"}`,
		title: mark?.label ?? "Sin marca"
	});
}
function TagBadge() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "rounded-full bg-deposito-soft px-2 py-0.5 text-xs font-bold text-deposito",
		children: "Etiquetado"
	});
}
function CancelBadge() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "rounded-full bg-swatch-cancelado px-2 py-0.5 text-xs font-bold text-paper",
		children: "Cancelado"
	});
}
function MuebleText({ text, marks }) {
	const value = text || "Sin mueble";
	const ranges = (marks || "").split("|").map((part) => {
		const [from, to] = part.split("-").map(Number);
		return {
			from,
			to
		};
	}).filter((range) => Number.isFinite(range.from) && Number.isFinite(range.to) && range.to > range.from && range.from < value.length).sort((a, b) => a.from - b.from);
	if (!ranges.length) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "whitespace-pre-wrap",
		children: value
	});
	const out = [];
	let cursor = 0;
	ranges.forEach((range, index) => {
		const from = Math.max(range.from, cursor);
		const to = Math.min(range.to, value.length);
		if (to <= from) return;
		if (from > cursor) out.push(value.slice(cursor, from));
		out.push(/* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", {
			className: "rounded bg-swatch-bajar px-0.5 font-black",
			children: value.slice(from, to)
		}, `${from}-${index}`));
		cursor = to;
	});
	if (cursor < value.length) out.push(value.slice(cursor));
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: "whitespace-pre-wrap",
		children: out
	});
}
function StatusPop({ row, anchor, place, onPaint, onTag, onClear, onClose, popRef }) {
	const [box, setBox] = (0, import_react.useState)({
		top: 80,
		left: 12
	});
	(0, import_react.useEffect)(() => {
		const rect = anchor?.getBoundingClientRect();
		const width = Math.min(340, window.innerWidth - 24);
		if (!rect) return;
		const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left));
		const below = rect.bottom + 8;
		const top = below + 360 > window.innerHeight ? Math.max(12, rect.top - 368) : below;
		setBox({
			top,
			left
		});
	}, [
		anchor,
		place,
		row.key
	]);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		ref: popRef,
		style: {
			top: box.top,
			left: box.left
		},
		className: "fixed z-30 w-[min(340px,calc(100vw-24px))] rounded-2xl border border-line bg-card p-3 shadow-xl",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mb-2 flex items-start justify-between gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "font-bold",
					children: row.cliente || "Sin cliente"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "text-sm text-muted",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(MuebleText, {
						text: row.mueble,
						marks: row.resalte
					})
				})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "button",
					onClick: onClose,
					className: "min-h-9 rounded-lg px-2 text-sm text-muted",
					children: "Cerrar"
				})]
			}),
			row.color === "cancelado" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mb-2 flex min-h-11 items-center justify-center rounded-xl bg-swatch-cancelado font-bold text-paper",
				children: "Cancelado"
			}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				onClick: onTag,
				className: `mb-2 min-h-11 w-full rounded-xl font-bold ${row.tagged ? "bg-deposito text-paper" : "border border-line"}`,
				children: row.tagged ? "Etiquetado" : "Marcar como etiquetado"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "grid grid-cols-1 gap-1",
				children: MARKS.map((mark) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
					type: "button",
					onClick: () => onPaint(mark.id),
					className: `flex min-h-10 items-center gap-2 rounded-lg px-2 text-left text-sm font-bold ${row.color === mark.id ? "outline outline-deposito" : ""} ${mark.soft}`,
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: `h-4 w-4 rounded-sm ${mark.swatch}` }), mark.label]
				}, mark.id))
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				onClick: onClear,
				className: "mt-2 min-h-11 w-full rounded-xl border border-line font-bold tracking-wide",
				children: "REESTABLECER"
			})
		]
	});
}
var NAV = [
	{
		id: "envios",
		name: "ENVIOS INTERIOR",
		group: "deposito"
	},
	{
		id: "stock",
		name: "RECUENTO DE STOCK",
		group: "deposito"
	},
	{
		id: "armados",
		name: "MUEBLES ARMADOS",
		group: "deposito"
	},
	{
		id: "flex",
		name: "ENVIOS FLEX",
		group: "deposito"
	},
	{
		id: "devoluciones",
		name: "DEVOLUCIONES SINIESTROS",
		group: "deposito"
	},
	{
		id: "precios",
		name: "LISTA DE PRECIOS",
		group: "oficina"
	},
	{
		id: "reclamar",
		name: "RECLAMAR",
		group: "oficina"
	},
	{
		id: "historico",
		name: "HISTORICO-DEV-SIN",
		group: "oficina",
		hidden: true
	},
	{
		id: "reserva",
		name: "RESERVA DE STOCK",
		group: "oficina",
		hidden: true
	},
	{
		id: "claveles",
		name: "CLAVELES",
		group: "oficina",
		hidden: true
	}
];
var ICONS = {
	envios: Truck,
	stock: Boxes,
	armados: Hammer,
	flex: Package,
	devoluciones: Undo2,
	precios: Tag,
	reclamar: CalendarClock,
	historico: Archive,
	reserva: CalendarClock,
	claveles: Sprout
};
function titleDay(value) {
	const small = /* @__PURE__ */ new Set(["de", "del"]);
	return value.toLocaleLowerCase("es-AR").split(/\s+/).filter(Boolean).map((word, index) => index > 0 && small.has(word) ? word : word.charAt(0).toLocaleUpperCase("es-AR") + word.slice(1)).join(" ");
}
function stamp(iso) {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return "";
	return new Intl.DateTimeFormat("es-AR", {
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit"
	}).format(date);
}
function matches(query, parts) {
	const needle = query.trim().toLocaleLowerCase("es");
	if (!needle) return true;
	return parts.join(" ").toLocaleLowerCase("es").includes(needle);
}
function Pill({ tone, children }) {
	const toneClass = {
		deposito: "bg-deposito-soft text-deposito",
		oficina: "bg-oficina-soft text-oficina",
		alerta: "bg-alert-soft text-alert",
		cerrado: "bg-closed-soft text-closed"
	}[tone];
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
		className: `inline-flex rounded-full px-2.5 py-1 text-sm font-bold ${toneClass}`,
		children
	});
}
function SearchField({ value, onChange, placeholder }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
		className: "flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-line bg-card px-3",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Search, {
			className: "size-4 shrink-0 text-muted",
			"aria-hidden": "true"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
			value,
			onChange: (event) => onChange(event.target.value),
			placeholder,
			className: "w-full bg-transparent py-2 text-base text-ink outline-none placeholder:text-muted"
		})]
	});
}
function Chips({ items, active, onPick }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "flex gap-2 overflow-x-auto pb-1",
		children: items.map((item) => {
			const on = item.id === active;
			return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
				type: "button",
				onClick: () => onPick(item.id),
				className: `min-h-11 shrink-0 rounded-full px-3 text-sm font-bold ${on ? "bg-deposito text-paper" : "bg-card text-ink border border-line"}`,
				children: [item.label, item.count != null ? ` ${item.count}` : ""]
			}, item.id);
		})
	});
}
function ScriptConnect({ error, onSaved }) {
	const save = useServerFn(saveScriptUrl);
	const [url, setUrl] = (0, import_react.useState)("");
	const [localError, setLocalError] = (0, import_react.useState)(null);
	const [busy, setBusy] = (0, import_react.useState)(false);
	const [copied, setCopied] = (0, import_react.useState)(false);
	async function submit(event) {
		event.preventDefault();
		setBusy(true);
		setLocalError(null);
		const result = await save({ data: { url } });
		setBusy(false);
		if (!result.ok) {
			setLocalError(result.error);
			return;
		}
		onSaved();
	}
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
		className: "mx-4 mt-4 rounded-xl border border-line bg-card p-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
				className: "text-base font-bold",
				children: "Conectar la hoja con Apps Script"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm text-muted",
				children: "Se conecta una sola vez. El resto de las personas abre esta misma app: no tienen que pegar la URL. No abras esa URL en esta pantalla, porque Google tapa la vista."
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("ol", {
				className: "mt-3 list-decimal space-y-1 pl-5 text-sm",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "En la hoja: Extensiones, Apps Script. Pegá el código y guardá." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "Arriba a la derecha del editor, botón azul Implementar. Elegí Nueva implementación." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "Al lado de Seleccionar tipo, tocá el engranaje y elegí Aplicación web." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "Ejecutar como: Yo. Quién tiene acceso: Cualquier persona. Dale a Implementar y aceptá el permiso." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "En esa misma ventana aparece URL de la aplicación web. Termina en /exec. Ese es el que se pega acá." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "Si ya lo cerraste: Implementar, Gestionar implementaciones. La URL está debajo de la implementación." }),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("li", { children: "Si ya lo habías publicado, volvé a hacer Implementar, Nueva implementación. Si no, el color no llega a la hoja." })
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("details", {
				className: "mt-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("summary", {
						className: "cursor-pointer text-sm font-bold",
						children: "Ver el código"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						className: "mt-2 min-h-11 rounded-xl border border-line px-3 text-sm font-bold",
						onClick: () => {
							navigator.clipboard.writeText(Codigo_default);
							setCopied(true);
						},
						children: copied ? "Copiado" : "Copiar código"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("pre", {
						className: "mt-2 max-h-48 overflow-auto rounded-xl bg-paper p-3 text-xs",
						children: Codigo_default
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("form", {
				onSubmit: (event) => void submit(event),
				className: "mt-3 flex flex-col gap-2 sm:flex-row",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
					value: url,
					onChange: (event) => setUrl(event.target.value),
					placeholder: "https://script.google.com/macros/s/…/exec",
					className: "min-h-11 flex-1 rounded-xl border border-line bg-paper px-3"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
					type: "submit",
					disabled: busy || !url.trim(),
					className: "min-h-11 rounded-xl bg-deposito px-4 font-bold text-paper",
					children: busy ? "Conectando…" : "Conectar"
				})]
			}),
			localError || error ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-alert",
				children: localError || error
			}) : null
		]
	});
}
function Empty({ text }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
		className: "rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted",
		children: text
	});
}
function DepotApp({ initial }) {
	const summaryFn = useServerFn(fetchSummary);
	const sheetFn = useServerFn(fetchSheet);
	const catchFn = useServerFn(catchUpSheet);
	const [meta, setMeta] = (0, import_react.useState)(initial);
	const [summary, setSummary] = (0, import_react.useState)(initial.summary);
	const [nav, setNav] = (0, import_react.useState)("tablero");
	const [mode, setMode] = (0, import_react.useState)("deposito");
	const [menuOpen, setMenuOpen] = (0, import_react.useState)(false);
	const [page, setPage] = (0, import_react.useState)(null);
	const [loadingPage, setLoadingPage] = (0, import_react.useState)(false);
	const [day, setDay] = (0, import_react.useState)(void 0);
	const [query, setQuery] = (0, import_react.useState)("");
	const [facet, setFacet] = (0, import_react.useState)("todos");
	const [only, setOnly] = (0, import_react.useState)(true);
	const [limit, setLimit] = (0, import_react.useState)(40);
	const [scriptOpen, setScriptOpen] = (0, import_react.useState)(false);
	const [syncing, setSyncing] = (0, import_react.useState)(false);
	const navRef = (0, import_react.useRef)(nav);
	const dayRef = (0, import_react.useRef)(day);
	const pageRef = (0, import_react.useRef)(page);
	const requestRef = (0, import_react.useRef)(0);
	navRef.current = nav;
	dayRef.current = day;
	pageRef.current = page;
	const refresh = (0, import_react.useCallback)(async (fresh = false) => {
		const gen = ++requestRef.current;
		const requestedDay = dayRef.current;
		const current = navRef.current;
		const next = await summaryFn({ data: { fresh } });
		if (gen !== requestRef.current) return;
		setMeta(next);
		setSummary(next.summary);
		if (current === "tablero") return;
		const loaded = await sheetFn({ data: {
			sheet: current,
			day: current === "envios" ? requestedDay : void 0
		} });
		if (gen !== requestRef.current) return;
		setMeta(loaded);
		setPage(loaded.page);
		setLoadingPage(false);
	}, [sheetFn, summaryFn]);
	(0, import_react.useEffect)(() => {
		refresh();
	}, [refresh]);
	const pendingRef = (0, import_react.useRef)(meta.pending);
	pendingRef.current = meta.pending;
	(0, import_react.useEffect)(() => {
		let stop = false;
		const loop = async () => {
			while (!stop) {
				const result = await catchFn();
				if (stop) return;
				if (result.changed) await refresh(false);
				await new Promise((resolve) => window.setTimeout(resolve, pendingRef.current ? 2e3 : 8e3));
			}
		};
		const start = window.setTimeout(() => void loop(), 1500);
		return () => {
			stop = true;
			window.clearTimeout(start);
		};
	}, [catchFn, refresh]);
	useRefetchWhenConnectorReady(meta.pending, refresh);
	(0, import_react.useEffect)(() => {
		const saved = window.localStorage.getItem("pys-modo");
		if (saved === "oficina" || saved === "deposito") setMode(saved);
	}, []);
	(0, import_react.useEffect)(() => {
		if (nav === "tablero") return;
		const gen = ++requestRef.current;
		let cancel = false;
		if (pageRef.current?.sheet !== nav) setLoadingPage(true);
		sheetFn({ data: {
			sheet: nav,
			day: nav === "envios" ? day : void 0
		} }).then((loaded) => {
			if (cancel || gen !== requestRef.current) return;
			setMeta(loaded);
			setPage(loaded.page);
			setLoadingPage(false);
		});
		return () => {
			cancel = true;
		};
	}, [
		day,
		nav,
		sheetFn
	]);
	function openNav(next) {
		setNav(next);
		setMenuOpen(false);
		setQuery("");
		setFacet("todos");
		setOnly(next === "stock" || next === "devoluciones" || next === "armados");
		setLimit(next === "envios" ? 80 : 40);
		if (next !== "envios") setDay(void 0);
	}
	function changeMode(next) {
		setMode(next);
		window.localStorage.setItem("pys-modo", next);
	}
	const ordered = (0, import_react.useMemo)(() => {
		const first = NAV.filter((item) => item.group === mode);
		const second = NAV.filter((item) => item.group !== mode);
		return [...first, ...second];
	}, [mode]);
	const activeName = nav === "tablero" ? "Tablero" : NAV.find((item) => item.id === nav)?.name ?? "";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "min-h-screen bg-paper text-ink",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "mx-auto flex max-w-6xl",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("aside", {
				className: "sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-card p-4 md:flex",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Brand, {}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ModeSwitch, {
						mode,
						onChange: changeMode
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(NavList, {
						current: nav,
						items: ordered,
						counts: summary.counts,
						onOpen: openNav
					})
				]
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "min-w-0 flex-1",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
						className: "sticky top-0 z-20 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
							className: "flex items-center gap-2",
							children: [
								/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
									type: "button",
									className: "inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card md:hidden",
									onClick: () => setMenuOpen(true),
									"aria-label": "Abrir hojas",
									children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Menu, { className: "size-5" })
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
									className: "min-w-0 flex-1",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
										className: "truncate text-xs font-bold tracking-wide text-muted uppercase",
										children: mode === "deposito" ? "Depósito" : "Oficina"
									}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
										className: "truncate text-xl font-bold",
										children: activeName
									})]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
									type: "button",
									onClick: () => {
										setSyncing(true);
										refresh(true).finally(() => setSyncing(false));
									},
									disabled: syncing,
									className: "inline-flex h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 disabled:opacity-70",
									"aria-label": "Actualizar desde la hoja",
									children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(RefreshCw, { className: `size-5 ${syncing ? "animate-spin" : ""}` }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
										className: "hidden text-sm font-bold sm:inline",
										children: syncing ? "Actualizando" : "Actualizar"
									})]
								}),
								/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("a", {
									href: meta.fileUrl,
									target: "_blank",
									rel: "noreferrer",
									className: "inline-flex min-h-11 items-center gap-1 rounded-xl bg-deposito px-3 text-sm font-bold text-paper",
									children: ["Ver hoja", /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ExternalLink, {
										className: "size-4",
										"aria-hidden": "true"
									})]
								})
							]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
							className: "mt-2 text-sm text-muted",
							children: [
								meta.live ? meta.script ? "En vivo con Apps Script" : "En vivo con Google Sheets" : "Copia de la hoja",
								" ",
								"· ",
								stamp(meta.updatedAt),
								syncing ? " · actualizando…" : meta.pending ? " · conectando…" : ""
							]
						})]
					}),
					!meta.live || scriptOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ScriptConnect, {
						error: meta.scriptError,
						onSaved: () => {
							setScriptOpen(false);
							refresh();
						}
					}) : meta.script ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "px-4 pt-3",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "text-sm font-bold text-deposito",
							onClick: () => setScriptOpen(true),
							children: "Cambiar la URL de Apps Script"
						})
					}) : null,
					meta.loginUrl ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "px-4 pt-4",
						children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "min-h-11 rounded-xl bg-ink px-4 font-bold text-paper",
							onClick: () => redirectToLoginIfRequired({
								ok: false,
								data: null,
								loginRequired: true,
								loginUrl: meta.loginUrl
							}),
							children: "Continuar con Grok"
						})
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("main", {
						className: "px-4 py-4",
						children: nav === "tablero" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Tablero, {
							summary,
							mode,
							onOpen: openNav
						}) : loadingPage || !page || page.sheet !== nav ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-muted",
							children: "Cargando hoja…"
						}) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SheetBody, {
							page,
							query,
							facet,
							only,
							limit,
							onQuery: setQuery,
							onFacet: setFacet,
							onOnly: setOnly,
							onMore: () => setLimit((value) => value + 40),
							onDay: (next) => {
								setDay(next);
								setFacet("todos");
								setLimit(40);
							},
							selectedDay: day,
							onRefresh: () => void refresh()
						})
					})
				]
			})]
		}), menuOpen ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
			className: "fixed inset-0 z-30 bg-ink/40 md:hidden",
			onClick: () => setMenuOpen(false),
			children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex h-full w-72 flex-col gap-4 overflow-y-auto bg-card p-4",
				onClick: (event) => event.stopPropagation(),
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-center justify-between",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Brand, {}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "inline-flex size-11 items-center justify-center",
							onClick: () => setMenuOpen(false),
							"aria-label": "Cerrar",
							children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(X, { className: "size-5" })
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(ModeSwitch, {
						mode,
						onChange: changeMode
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(NavList, {
						current: nav,
						items: ordered,
						counts: summary.counts,
						onOpen: openNav
					})
				]
			})
		}) : null]
	});
}
function Brand() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
		className: "text-lg font-bold leading-tight",
		children: "Precios y Stock"
	}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
		className: "text-sm text-muted",
		children: "La misma hoja, más clara"
	})] });
}
function ModeSwitch({ mode, onChange }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "grid grid-cols-2 gap-1 rounded-xl bg-paper p-1",
		children: ["deposito", "oficina"].map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
			type: "button",
			onClick: () => onChange(item),
			className: `min-h-11 rounded-lg text-sm font-bold ${mode === item ? "bg-deposito text-paper" : "text-muted"}`,
			children: item === "deposito" ? "Depósito" : "Oficina"
		}, item))
	});
}
function NavList({ current, items, counts, onOpen }) {
	let lastGroup = "";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("nav", {
		className: "flex flex-col gap-1",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
			type: "button",
			onClick: () => onOpen("tablero"),
			className: `flex min-h-11 items-center gap-2 rounded-xl px-3 text-left text-sm font-bold ${current === "tablero" ? "bg-deposito text-paper" : "hover:bg-paper"}`,
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(LayoutDashboard, {
				className: "size-4 shrink-0",
				"aria-hidden": "true"
			}), "Tablero"]
		}), items.map((item) => {
			const showHead = item.group !== lastGroup;
			lastGroup = item.group;
			const Icon = ICONS[item.id];
			const badge = item.id === "envios" ? counts.enviosUltimoDia : item.id === "stock" ? counts.diferencias : item.id === "devoluciones" ? counts.abiertas : item.id === "armados" ? counts.armadosPendientes : void 0;
			return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
				showHead ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "px-3 pt-3 pb-1 text-xs font-bold tracking-wide text-muted uppercase",
					children: item.group === "deposito" ? "Movimiento de depósito" : "Administrativo"
				}) : null,
				/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
					type: "button",
					onClick: () => onOpen(item.id),
					className: `flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-bold ${current === item.id ? "bg-deposito text-paper" : "hover:bg-paper"}`,
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Icon, {
							className: "size-4 shrink-0",
							"aria-hidden": "true"
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: "min-w-0 flex-1 leading-tight",
							children: item.name
						}),
						badge != null ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
							className: current === item.id ? "text-paper" : "text-oficina",
							children: badge
						}) : null
					]
				}),
				item.hidden ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "px-3 text-xs text-muted",
					children: "Oculta en la hoja"
				}) : null
			] }, item.id);
		})]
	});
}
function Tablero({ summary, mode, onOpen }) {
	const cards = mode === "deposito" ? [
		{
			id: "envios",
			label: "Envíos de hoy",
			value: summary.counts.enviosUltimoDia,
			hint: titleDay(summary.ultimoDia)
		},
		{
			id: "stock",
			label: "Stock con diferencia",
			value: summary.counts.diferencias,
			hint: `${summary.counts.stock} productos contados`
		},
		{
			id: "devoluciones",
			label: "Devoluciones abiertas",
			value: summary.counts.abiertas,
			hint: "Sin reintegrar"
		},
		{
			id: "armados",
			label: "Armados sin entregar",
			value: summary.counts.armadosPendientes,
			hint: `${summary.counts.armados} en la hoja`
		}
	] : [
		{
			id: "precios",
			label: "Precios cargados",
			value: summary.counts.precios,
			hint: "Lista local"
		},
		{
			id: "reclamar",
			label: "Para reclamar",
			value: summary.counts.reclamar,
			hint: "Hoja RECLAMAR"
		},
		{
			id: "historico",
			label: "Histórico",
			value: summary.counts.historico,
			hint: "Casos cerrados"
		},
		{
			id: "reserva",
			label: "Reservas",
			value: summary.counts.reserva,
			hint: "Filas con producto"
		}
	];
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-4",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "grid gap-2 sm:grid-cols-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Legend, {
					tone: "deposito",
					title: "Depósito",
					text: "Pendiente, piezas, cajas y armado."
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Legend, {
					tone: "oficina",
					title: "Oficina",
					text: "Precios, reclamos y notas administrativas."
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
				className: "grid gap-3 sm:grid-cols-2",
				children: cards.map((card) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
					type: "button",
					onClick: () => onOpen(card.id),
					className: "rounded-2xl border border-line bg-card p-4 text-left",
					children: [
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-sm text-muted",
							children: card.label
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-4xl font-bold",
							children: card.value
						}),
						/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
							className: "text-sm text-muted",
							children: card.hint
						})
					]
				}, card.id))
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "flex flex-col gap-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
						className: "text-lg font-bold",
						children: titleDay(summary.ultimoDia) || "Envíos"
					}),
					summary.previewEnvios.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Empty, { text: "No hay envíos en el último día." }) : summary.previewEnvios.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(EnvioCard, { row }, `${row.venta}-${index}`)),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
						type: "button",
						onClick: () => onOpen("envios"),
						className: "min-h-11 rounded-xl border border-line bg-card font-bold",
						children: "Ver el día completo"
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "flex flex-col gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
					className: "text-lg font-bold",
					children: "Diferencias de stock"
				}), summary.previewDiffs.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Empty, { text: "No hay diferencias." }) : summary.previewDiffs.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StockCard, { row }, row.sku))]
			})
		]
	});
}
function Legend({ tone, title, text }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: `rounded-xl border-l-4 px-3 py-2 ${tone === "deposito" ? "border-deposito bg-deposito-soft" : "border-oficina bg-oficina-soft"}`,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "font-bold",
			children: title
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "text-sm text-ink",
			children: text
		})]
	});
}
function SheetBody(props) {
	const { page } = props;
	if (page.sheet === "envios") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(EnviosBoard, {
		page,
		query: props.query,
		facet: props.facet,
		limit: props.limit,
		onQuery: props.onQuery,
		onFacet: props.onFacet,
		onMore: props.onMore,
		onDay: props.onDay,
		onRefresh: props.onRefresh,
		selectedDay: props.selectedDay
	});
	if (page.sheet === "stock") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StockView, {
		...props,
		rows: page.rows
	});
	if (page.sheet === "precios") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PreciosView, {
		...props,
		rows: page.rows,
		facets: page.facets ?? []
	});
	if (page.sheet === "devoluciones" || page.sheet === "historico" || page.sheet === "reclamar") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CasosView, {
		...props,
		rows: page.rows,
		facets: page.facets ?? [],
		kind: page.sheet
	});
	if (page.sheet === "armados") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ArmadosView, {
		...props,
		rows: page.rows,
		facets: page.facets ?? []
	});
	if (page.sheet === "flex") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(FlexView, {
		query: props.query,
		onQuery: props.onQuery,
		chazki: page.chazki ?? [],
		neez: page.neez ?? []
	});
	if (page.sheet === "reserva") return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ReservaView, {
		...props,
		rows: page.rows
	});
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(ClavelesView, {
		note: page.note ?? "",
		rows: page.rows
	});
}
function EnvioCard({ row }) {
	const pending = row.estado.toUpperCase() === "PENDIENTE" || row.estado.toUpperCase() === "SIN ESTADO";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
		className: `rounded-2xl border border-line border-l-4 bg-card p-3 ${pending ? "border-l-deposito" : "border-l-oficina"}`,
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-wrap items-start justify-between gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
					className: "text-base font-bold",
					children: row.cliente || "Sin cliente"
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
					tone: pending ? "deposito" : "oficina",
					children: row.estado
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm",
				children: row.mueble
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mt-2 flex flex-wrap gap-2",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: "oficina",
						children: row.trans
					}),
					row.grupo !== "General" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: "deposito",
						children: row.grupo
					}) : null,
					row.viaje ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: "alerta",
						children: row.viaje
					}) : null
				]
			}),
			row.venta ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
				className: "mt-2 text-sm text-muted",
				children: ["Venta ", row.venta]
			}) : null
		]
	});
}
function StockView({ rows, query, only, limit, onQuery, onOnly, onMore }) {
	const filtered = rows.filter((row) => (only ? stockHasDiff(row) : true) && matches(query, [row.sku, row.articulo]));
	const shown = filtered.slice(0, limit);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
				value: query,
				onChange: onQuery,
				placeholder: "SKU o nombre del mueble"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
				className: "flex min-h-11 items-center gap-2 text-sm font-bold",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
					type: "checkbox",
					checked: only,
					onChange: (event) => onOnly(event.target.checked)
				}), "Solo con diferencia"]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
				className: "text-sm text-muted",
				children: [filtered.length, " productos"]
			}),
			shown.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(StockCard, { row }, row.sku || row.articulo)),
			shown.length < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: "Ver más"
			}) : null
		]
	});
}
function StockCard({ row }) {
	const diff = stockHasDiff(row);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
		className: `rounded-2xl border border-line border-l-4 bg-card p-3 ${diff ? "border-l-alert" : "border-l-deposito"}`,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "flex items-start justify-between gap-2",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm font-bold text-muted",
				children: row.sku
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
				className: "font-bold",
				children: row.articulo
			})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
				tone: diff ? "alerta" : "deposito",
				children: diff ? `Dif. ${row.diferencia}` : "Coincide"
			})]
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("dl", {
			className: "mt-3 grid grid-cols-4 gap-2 text-center",
			children: [
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Count, {
					label: "Caja 1",
					value: row.caja1 || "—"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Count, {
					label: "Caja 2",
					value: row.caja2 || "—"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Count, {
					label: "Total",
					value: row.total || "—"
				}),
				/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Count, {
					label: "Ecom",
					value: row.ecom || "—"
				})
			]
		})]
	});
}
function Count({ label, value }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "rounded-lg bg-paper px-1 py-2",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("dt", {
			className: "text-xs text-muted",
			children: label
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("dd", {
			className: "text-lg font-bold",
			children: value
		})]
	});
}
function PreciosView({ rows, facets, query, facet, limit, onQuery, onFacet, onMore }) {
	const filtered = rows.filter((row) => (facet === "todos" || row.color === facet || facet === "Sin color" && !row.color) && matches(query, [
		row.sku,
		row.articulo,
		row.familia,
		row.color
	]));
	const shown = filtered.slice(0, limit);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
				value: query,
				onChange: onQuery,
				placeholder: "Buscar mueble, color o SKU"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Chips, {
				active: facet,
				onPick: onFacet,
				items: [{
					id: "todos",
					label: "Todos"
				}, ...facets.slice(0, 12)]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
				className: "text-sm text-muted",
				children: [filtered.length, " precios"]
			}),
			shown.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
				className: "rounded-2xl border border-line border-l-4 border-l-oficina bg-card p-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex items-start justify-between gap-3",
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm font-bold text-muted",
						children: row.sku || "Sin SKU"
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
						className: "font-bold",
						children: row.familia || row.articulo
					})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "shrink-0 text-lg font-bold",
						children: row.pvp
					})]
				}), row.color ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
					className: "mt-2",
					children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: "deposito",
						children: row.color
					})
				}) : null]
			}, `${row.sku}-${row.articulo}`)),
			shown.length < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: "Ver más"
			}) : null
		]
	});
}
function CasosView({ rows, facets, kind, query, facet, only, limit, onQuery, onFacet, onOnly, onMore }) {
	const filtered = rows.filter((row) => {
		if (kind !== "historico" && only && !isOpenCaso(row)) return false;
		if (facet !== "todos" && row.mes !== facet) return false;
		return matches(query, [
			row.cliente,
			row.sku,
			row.producto,
			row.pedido,
			row.volvio,
			row.seguimiento
		]);
	});
	const shown = filtered.slice(0, limit);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
				value: query,
				onChange: onQuery,
				placeholder: "Cliente, SKU o pedido"
			}),
			facets.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Chips, {
				active: facet,
				onPick: onFacet,
				items: [{
					id: "todos",
					label: "Todos los meses"
				}, ...facets]
			}) : null,
			kind !== "historico" ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
				className: "flex min-h-11 items-center gap-2 text-sm font-bold",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
					type: "checkbox",
					checked: only,
					onChange: (event) => onOnly(event.target.checked)
				}), "Solo abiertos"]
			}) : null,
			shown.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Empty, { text: "No hay casos con ese filtro." }) : shown.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CasoCard, { row }, `${row.pedido}-${index}`)),
			shown.length < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: "Ver más"
			}) : null
		]
	});
}
function CasoCard({ row }) {
	const lane = laneOf(row.volvio, row.seguimiento);
	const border = {
		deposito: "border-l-deposito",
		oficina: "border-l-oficina",
		alerta: "border-l-alert",
		cerrado: "border-l-line"
	}[lane];
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
		className: `rounded-2xl border border-line border-l-4 bg-card p-3 ${border}`,
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "flex flex-wrap items-start justify-between gap-2",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm text-muted",
						children: [row.mes, row.fecha].filter(Boolean).join(" · ")
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
						className: "font-bold",
						children: row.cliente || "Sin cliente"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm",
						children: row.producto
					})
				] }), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
					className: "flex flex-col items-end gap-1",
					children: [row.volvio ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: lane === "cerrado" ? "cerrado" : lane,
						children: row.volvio
					}) : null, row.seguimiento ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
						tone: lane === "alerta" ? "alerta" : "oficina",
						children: row.seguimiento
					}) : null]
				})]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-2 text-sm text-muted",
				children: [
					row.sku,
					row.logistica,
					row.pedido
				].filter(Boolean).join(" · ")
			}),
			row.piezas ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
				className: "mt-2 text-sm",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
					className: "font-bold",
					children: "Piezas: "
				}), row.piezas]
			}) : null,
			row.motivo ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "mt-1 text-sm",
				children: row.motivo
			}) : null,
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
				className: "mt-3 grid gap-2 sm:grid-cols-2",
				children: [row.notaOficina ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Note, {
					tone: "oficina",
					title: "Nota de oficina",
					text: row.notaOficina
				}) : null, row.notaDeposito ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Note, {
					tone: "deposito",
					title: "Nota de depósito",
					text: row.notaDeposito
				}) : null]
			})
		]
	});
}
function Note({ tone, title, text }) {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: `rounded-xl px-3 py-2 ${tone === "oficina" ? "bg-oficina-soft" : "bg-deposito-soft"}`,
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "text-xs font-bold uppercase",
			children: title
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
			className: "text-sm",
			children: text
		})]
	});
}
function ArmadosView({ rows, facets, query, facet, only, limit, onQuery, onFacet, onOnly, onMore }) {
	const filtered = rows.filter((row) => {
		if (only && row.entrega.toUpperCase() === "ENTREGADO") return false;
		if (facet !== "todos" && row.fecha !== facet) return false;
		return matches(query, [
			row.venta,
			row.mueble,
			row.estado,
			row.entrega
		]);
	});
	const shown = filtered.slice(0, limit);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
				value: query,
				onChange: onQuery,
				placeholder: "Venta o mueble"
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Chips, {
				active: facet,
				onPick: onFacet,
				items: [{
					id: "todos",
					label: "Todas las fechas"
				}, ...facets.slice(0, 10)]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
				className: "flex min-h-11 items-center gap-2 text-sm font-bold",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
					type: "checkbox",
					checked: only,
					onChange: (event) => onOnly(event.target.checked)
				}), "Solo sin entregar"]
			}),
			shown.map((row, index) => {
				const done = row.entrega.toUpperCase() === "ENTREGADO";
				return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
					className: `rounded-2xl border border-line border-l-4 bg-card p-3 ${done ? "border-l-line" : "border-l-deposito"}`,
					children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-start justify-between gap-2",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("p", {
							className: "text-sm text-muted",
							children: [
								"Venta ",
								row.venta,
								" · ",
								titleDay(row.fecha)
							]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
							className: "font-bold",
							children: row.mueble
						})] }), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
							tone: done ? "cerrado" : "deposito",
							children: row.entrega || row.estado || "Sin estado"
						})]
					}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "mt-2 flex gap-2",
						children: [row.estado ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
							tone: "oficina",
							children: row.estado
						}) : null, row.separado ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Pill, {
							tone: "deposito",
							children: row.separado === "SI" ? "Separado" : row.separado
						}) : null]
					})]
				}, `${row.venta}-${index}`);
			}),
			shown.length < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: "Ver más"
			}) : null
		]
	});
}
function FlexView({ query, onQuery, chazki, neez }) {
	const left = chazki.filter((row) => matches(query, [row.sku, row.nombre]));
	const right = neez.filter((row) => matches(query, [row.sku, row.nombre]));
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
			value: query,
			onChange: onQuery,
			placeholder: "SKU o mueble"
		}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
			className: "grid gap-4 md:grid-cols-2",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SkuColumn, {
				title: "Saca Chazki",
				tone: "deposito",
				rows: left
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)(SkuColumn, {
				title: "Saca Neez",
				tone: "oficina",
				rows: right
			})]
		})]
	});
}
function SkuColumn({ title, tone, rows }) {
	const border = tone === "deposito" ? "border-l-deposito" : "border-l-oficina";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
		className: "flex flex-col gap-2",
		children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
			className: "text-lg font-bold",
			children: title
		}), rows.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Empty, { text: "Sin productos." }) : rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
			className: `rounded-xl border border-line border-l-4 bg-card px-3 py-2 ${border}`,
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm font-bold text-muted",
				children: row.sku
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "font-bold",
				children: row.nombre
			})]
		}, `${title}-${row.sku}-${row.nombre}`))]
	});
}
function ReservaView({ rows, query, limit, onQuery, onMore }) {
	const filtered = rows.filter((row) => matches(query, [
		row.producto,
		row.cantidad,
		row.venta,
		row.canal,
		row.fecha
	]));
	const shown = filtered.slice(0, limit);
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
		className: "flex flex-col gap-3",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "rounded-xl bg-oficina-soft px-3 py-2 text-sm",
				children: "La hoja original mezcla notas y números. Acá quedan solo las filas con producto."
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsx)(SearchField, {
				value: query,
				onChange: onQuery,
				placeholder: "Producto o venta"
			}),
			shown.map((row, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
				className: "rounded-2xl border border-line border-l-4 border-l-oficina bg-card p-3",
				children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", {
					className: "font-bold",
					children: row.producto
				}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
					className: "text-sm text-muted",
					children: [
						row.cantidad && `Cant. ${row.cantidad}`,
						row.fecha,
						row.venta && `Venta ${row.venta}`,
						row.canal
					].filter(Boolean).join(" · ")
				})]
			}, `${row.producto}-${index}`)),
			shown.length < filtered.length ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
				type: "button",
				className: "min-h-11 rounded-xl bg-deposito font-bold text-paper",
				onClick: onMore,
				children: "Ver más"
			}) : null
		]
	});
}
function ClavelesView({ note, rows }) {
	if (rows.length === 0) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Empty, { text: note || "CLAVELES no tiene datos usables." });
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
		className: "flex flex-col gap-2",
		children: rows.map((row) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("article", {
			className: "rounded-xl border border-line bg-card px-3 py-2",
			children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "font-bold",
				children: row.nombre
			}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
				className: "text-sm text-muted",
				children: row.sku
			})]
		}, `${row.sku}-${row.nombre}`))
	});
}
function Home() {
	const initial = Route.useLoaderData();
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(DepotApp, { initial });
}
//#endregion
export { Home as component, redirectToLoginIfRequired as n, isLoginRequired as t };
