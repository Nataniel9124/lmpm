import { r as markById } from "./marks-BlFNLCrD.mjs";
import { t as getSql } from "./db-CVwpwzO_.mjs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
//#region node_modules/.nitro/vite/services/ssr/assets/script-sync.server-D26j4rrx.js
var KEY = "apps_script_url";
var CACHE_KEY = "apps_script_export";
var FILE = "/tmp/precios-apps-script-url.txt";
var CACHE_FILE = "/tmp/precios-live-export.txt";
var fingerprint = "";
var textCache = "";
var cachedAt = 0;
var checkedAt = 0;
var readGen = 0;
var readingGen = 0;
var reading = null;
var checking = false;
var supportsMove = false;
var lastError = "";
var lastErrorAt = 0;
var hydrating = null;
function resetScriptCache() {
	readGen += 1;
	fingerprint = "";
	textCache = "";
	cachedAt = 0;
	checkedAt = 0;
	reading = null;
	checking = false;
	supportsMove = false;
	lastError = "";
	lastErrorAt = 0;
}
async function getScriptUrl() {
	try {
		const rows = await (await getSql())`select value from app_config where key = ${KEY}`;
		if (rows[0]?.value) return rows[0].value;
	} catch {}
	try {
		return scriptUrl(await readFile(FILE, "utf8"));
	} catch {
		return null;
	}
}
async function storeScriptUrl(raw) {
	const url = scriptUrl(raw);
	if (!url) return {
		ok: false,
		error: "La URL tiene que ser la de la aplicación web y terminar en /exec. No pegues la del editor ni la que termina en /dev."
	};
	const ping = await pull(`${url}?ping=1`);
	if (!ping.ok) return {
		ok: false,
		error: googleMessage(ping.error, "")
	};
	const checked = readScriptAnswer(ping.text);
	if (!checked.ok) return checked;
	await (await getSql())`
    insert into app_config (key, value) values (${KEY}, ${url})
    on conflict (key) do update set value = excluded.value
  `;
	await mkdir("/tmp", { recursive: true });
	await writeFile(FILE, url);
	resetScriptCache();
	return { ok: true };
}
function scriptUrl(raw) {
	try {
		const url = new URL(raw.trim().replace(/\/+$/, ""));
		if (url.protocol !== "https:" || url.hostname !== "script.google.com") return null;
		if (!/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname)) return null;
		url.search = "";
		url.hash = "";
		return url.toString();
	} catch {
		return null;
	}
}
async function readScriptText(fresh = false) {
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
		revalidate();
		return {
			ok: true,
			text: textCache
		};
	}
	if (lastError && Date.now() - lastErrorAt < 12e3) return {
		ok: false,
		error: lastError
	};
	if (!reading || readingGen !== readGen) startRead();
	return null;
}
function revalidate() {
	if (checking || reading || Date.now() - checkedAt < 3e4) return;
	checkedAt = Date.now();
	checking = true;
	startRead().finally(() => {
		checking = false;
	});
}
function cachedScriptText() {
	return textCache;
}
async function pullFastUpdate() {
	const url = await getScriptUrl();
	if (!url || !textCache.includes("--- Sheet:")) return { kind: "skip" };
	if (checking || reading) return { kind: "same" };
	if (!fingerprint || Date.now() - checkedAt < 8e3) return { kind: "same" };
	checking = true;
	checkedAt = Date.now();
	try {
		const ping = await pull(`${url}?ping=1`);
		if (!ping.ok) return { kind: "same" };
		let parsed;
		try {
			parsed = JSON.parse(ping.text);
		} catch {
			return { kind: "same" };
		}
		const next = String(parsed.fingerprint ?? "");
		if (fingerprint === "loaded") {
			if (next) fingerprint = next;
			return { kind: "same" };
		}
		if (!parsed.fast) {
			if (!next || next === fingerprint) return { kind: "same" };
			return (await readOnce(readGen))?.ok ? { kind: "full" } : { kind: "same" };
		}
		if (next && next === fingerprint) return { kind: "same" };
		const tail = await pull(`${url}?tail=1`);
		if (!tail.ok || !tail.text.trim().startsWith("{")) return { kind: "same" };
		const body = JSON.parse(tail.text);
		fingerprint = String(body.fingerprint ?? next);
		return {
			kind: "tail",
			rows: body.rows ?? [],
			events: body.events ?? []
		};
	} catch {
		return { kind: "same" };
	} finally {
		checking = false;
	}
}
function startRead() {
	const gen = readGen;
	let run;
	run = (async () => {
		const result = await readOnce(gen);
		if (gen !== readGen) return readScriptText();
		return result;
	})();
	reading = run;
	readingGen = gen;
	run.finally(() => {
		if (reading === run) reading = null;
	});
	return run;
}
async function readOnce(gen) {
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
			next = String(JSON.parse(ping.text).fingerprint ?? "");
		} catch {
			return fail("Apps Script no respondió el control. Revisá que el acceso sea Cualquier persona.");
		}
		if (fingerprint === "loaded" && Date.now() - cachedAt < 6e4) {
			fingerprint = next || "loaded";
			return {
				ok: true,
				text: textCache
			};
		}
		if (next && next === fingerprint) return {
			ok: true,
			text: textCache
		};
	}
	const full = await pull(url);
	if (gen !== readGen) return null;
	if (!full.ok) return fail(googleMessage(full.error, ""));
	if (!full.text.includes("--- Sheet:")) {
		const answered = readScriptAnswer(full.text);
		if (!answered.ok) return fail(answered.error);
		return fail(googleMessage("", full.text));
	}
	fingerprint = "loaded";
	textCache = full.text;
	cachedAt = Date.now();
	lastError = "";
	persistCache(full.text);
	return {
		ok: true,
		text: full.text
	};
}
function fail(error) {
	lastError = error;
	lastErrorAt = Date.now();
	return {
		ok: false,
		error
	};
}
function hydrateCache() {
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
		} catch {}
		try {
			const value = (await (await getSql())`select value from app_config where key = ${CACHE_KEY}`)[0]?.value ?? "";
			if (value.includes("--- Sheet:")) {
				textCache = value;
				cachedAt = Date.now();
				await mkdir("/tmp", { recursive: true });
				await writeFile(CACHE_FILE, value);
			}
		} catch {}
	})().finally(() => {
		hydrating = null;
	});
	return hydrating;
}
async function persistCache(text) {
	try {
		await mkdir("/tmp", { recursive: true });
		await writeFile(CACHE_FILE, text);
	} catch {}
	try {
		await (await getSql())`
      insert into app_config (key, value) values (${CACHE_KEY}, ${text})
      on conflict (key) do update set value = excluded.value
    `;
	} catch {}
}
async function pull(url) {
	try {
		const response = await fetch(url, {
			redirect: "follow",
			signal: AbortSignal.timeout(45e3)
		});
		const text = await response.text();
		if (!response.ok) return {
			ok: false,
			error: "Apps Script no respondió. Probá de nuevo en un momento."
		};
		return {
			ok: true,
			text
		};
	} catch {
		return {
			ok: false,
			error: "No se pudo llegar a Apps Script."
		};
	}
}
function readScriptAnswer(text) {
	const trimmed = text.trim();
	if (trimmed.startsWith("<")) return {
		ok: false,
		error: googleMessage("", trimmed)
	};
	try {
		const parsed = JSON.parse(trimmed);
		if (parsed.ok === false) return {
			ok: false,
			error: parsed.error || "El script falló al leer la hoja."
		};
		if (parsed.ok === true || typeof parsed.fingerprint === "string") return { ok: true };
	} catch {
		if (trimmed.includes("--- Sheet:")) return { ok: true };
	}
	return {
		ok: false,
		error: googleMessage("", trimmed)
	};
}
function googleMessage(error, body) {
	const blob = `${error}\n${body}`.toLowerCase();
	if (blob.includes("no se pudo llegar") || blob.includes("timed out") || blob.includes("timeout") || blob.includes("exceeded maximum") || blob.includes("tiempo de ejecución")) return "La hoja tardó demasiado y Google cortó la conexión. Publicá de nuevo el código de ahora, que es más liviano.";
	if (blob.includes("accounts.google.com") || blob.includes("servicelogin") || blob.includes("sign in") || blob.includes("iniciar sesión")) return "Google pidió permiso. En la implementación, el acceso tiene que ser Cualquier persona. No abras esa URL en esta pantalla.";
	if (error && !body) return error;
	return "Esa URL no conecta con la hoja. Usá la de la aplicación web, la que termina en /exec, con acceso Cualquier persona.";
}
async function moveSheetRow(from, to) {
	const url = await getScriptUrl();
	if (!url) return {
		ok: false,
		error: "Conectá Apps Script para ordenar la hoja."
	};
	const ready = await ensureMove(url);
	if (!ready.ok) return ready;
	return postScript(url, JSON.stringify({
		action: "move",
		from,
		to
	}), true);
}
async function ensureMove(url) {
	if (supportsMove) return { ok: true };
	const ping = await pull(`${url}?ping=1`);
	if (!ping.ok) return {
		ok: false,
		error: "No se pudo revisar el script de la hoja."
	};
	try {
		supportsMove = JSON.parse(ping.text).move === 1;
	} catch {
		supportsMove = false;
	}
	if (!supportsMove) return {
		ok: false,
		error: "La hoja todavía no reordena filas. En Apps Script: Implementar, Administrar implementaciones, Nueva versión."
	};
	return { ok: true };
}
async function paintSheetRow(input) {
	const url = await getScriptUrl();
	if (!url) return {
		ok: false,
		error: "El color quedó en la app. Conectá Apps Script para pintarlo en la hoja."
	};
	const hex = input.color ? markById(input.color)?.sheet ?? "" : "";
	const posted = await postScript(url, JSON.stringify({
		cliente: input.cliente,
		mueble: input.mueble,
		trans: input.trans,
		venta: input.venta,
		muebleColor: hex,
		nombreColor: input.color === "cancelado" ? hex : input.tagged && hex ? hex : ""
	}));
	if (!posted.ok) return posted;
	resetScriptCache();
	return { ok: true };
}
async function postScript(url, body, strict = false) {
	try {
		const first = await fetch(url, {
			method: "POST",
			redirect: "manual",
			headers: { "Content-Type": "text/plain;charset=utf-8" },
			body,
			signal: AbortSignal.timeout(2e4)
		});
		const location = first.headers.get("location");
		const text = await (location ? await fetch(location, {
			method: "GET",
			redirect: "follow",
			signal: AbortSignal.timeout(2e4)
		}) : first).text();
		return strict ? readMoveResult(text) : readPaintResult(text);
	} catch {
		return {
			ok: false,
			error: strict ? "No se pudo ordenar la hoja. Probá de nuevo." : "No se pudo pintar la hoja. Probá de nuevo."
		};
	}
}
function readMoveResult(text) {
	const trimmed = text.trim();
	const start = trimmed.indexOf("{");
	const end = trimmed.lastIndexOf("}");
	if (start >= 0 && end > start) try {
		const parsed = JSON.parse(trimmed.slice(start, end + 1));
		if (parsed.ok === true && parsed.moved === 1) return { ok: true };
		if (parsed.ok === true && parsed.row) return {
			ok: false,
			error: "Esa versión del script pinta la fila, no la mueve. En Apps Script: Implementar, Administrar implementaciones, Nueva versión."
		};
		if (parsed.ok === true) return { ok: true };
		return {
			ok: false,
			error: parsed.error || "La hoja no movió la fila."
		};
	} catch {}
	return {
		ok: false,
		error: "La hoja no confirmó el orden. Publicá una versión nueva del script."
	};
}
function readPaintResult(text) {
	const trimmed = text.trim();
	const start = trimmed.indexOf("{");
	const end = trimmed.lastIndexOf("}");
	if (start >= 0 && end > start) try {
		const parsed = JSON.parse(trimmed.slice(start, end + 1));
		if (parsed.ok) return { ok: true };
		if (parsed.ok === false) return {
			ok: false,
			error: parsed.error || "No se pudo pintar la fila."
		};
	} catch {}
	const lower = trimmed.toLowerCase();
	if (lower.includes("accounts.google.com") || lower.includes("sign in") || lower.includes("iniciar sesión")) return {
		ok: false,
		error: "Google pidió permiso. La implementación tiene que ser Cualquier persona."
	};
	return { ok: true };
}
//#endregion
export { cachedScriptText, getScriptUrl, moveSheetRow, paintSheetRow, pullFastUpdate, readScriptText, resetScriptCache, storeScriptUrl };
