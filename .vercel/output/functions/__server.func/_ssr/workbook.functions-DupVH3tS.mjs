import { n as createServerFn } from "./ssr.mjs";
import { t as createServerRpc } from "./createServerRpc-CN-evIEF.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/workbook.functions-DupVH3tS.js
var catchUpSheet_createServerFn_handler = createServerRpc({
	id: "9c8c5e91ed1e57d1d51b9fb340ea5aa0a2abfae60ffb0640af71ee68881ad4fb",
	name: "catchUpSheet",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => catchUpSheet.__executeServer(opts));
var catchUpSheet = createServerFn({ method: "POST" }).handler(catchUpSheet_createServerFn_handler, async () => {
	const { catchUp } = await import("./workbook.server-BtRDklcq.mjs");
	return { changed: await catchUp() };
});
var fetchSummary_createServerFn_handler = createServerRpc({
	id: "6a8ec85c730c68c411b4d15a52e99d9102eb9f8731e159d8b93059dbd4281150",
	name: "fetchSummary",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => fetchSummary.__executeServer(opts));
var fetchSummary = createServerFn({ method: "POST" }).validator((input) => input ?? {}).handler(fetchSummary_createServerFn_handler, async ({ data }) => {
	const { loadSummary } = await import("./workbook.server-BtRDklcq.mjs");
	return loadSummary(Boolean(data.fresh));
});
var fetchSheet_createServerFn_handler = createServerRpc({
	id: "7c274d43fad50900ecdb78ccd738ca52e0f8d070282a28644c435220d0d537ec",
	name: "fetchSheet",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => fetchSheet.__executeServer(opts));
var fetchSheet = createServerFn({ method: "POST" }).validator((input) => input).handler(fetchSheet_createServerFn_handler, async ({ data }) => {
	const { loadSheet } = await import("./workbook.server-BtRDklcq.mjs");
	return loadSheet(data.sheet, data.day);
});
var releaseEnvio_createServerFn_handler = createServerRpc({
	id: "8ff5ba98158e34528229c7b0183300660681ea5c8849cb21fc1e55703de9efdb",
	name: "releaseEnvio",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => releaseEnvio.__executeServer(opts));
var releaseEnvio = createServerFn({ method: "POST" }).validator((input) => input).handler(releaseEnvio_createServerFn_handler, async ({ data }) => {
	const { clearOverride } = await import("./overrides.server-DCwtworf.mjs");
	const { resetScriptCache } = await import("./script-sync.server-D26j4rrx.mjs");
	await clearOverride(data.rowKey);
	resetScriptCache();
	return { ok: true };
});
var moveEnvio_createServerFn_handler = createServerRpc({
	id: "4360c3f919c27016210893db0871b4855f7d831d96d261583cf72af74c63a32f",
	name: "moveEnvio",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => moveEnvio.__executeServer(opts));
var moveEnvio = createServerFn({ method: "POST" }).validator((input) => input).handler(moveEnvio_createServerFn_handler, async ({ data }) => {
	const { moveSheetRow } = await import("./script-sync.server-D26j4rrx.mjs");
	const { shiftEnvioRows } = await import("./workbook.server-BtRDklcq.mjs");
	const moved = await moveSheetRow(data.from, data.to);
	if (moved.ok) shiftEnvioRows(data.from, data.to);
	return moved;
});
var paintEnvio_createServerFn_handler = createServerRpc({
	id: "d6695921861618dcd4a05628f6bcf9b6b3a8b24fa786014c2c033077cb44169f",
	name: "paintEnvio",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => paintEnvio.__executeServer(opts));
var paintEnvio = createServerFn({ method: "POST" }).validator((input) => input).handler(paintEnvio_createServerFn_handler, async ({ data }) => {
	const { paintSheetRow } = await import("./script-sync.server-D26j4rrx.mjs");
	return paintSheetRow(data);
});
var saveScriptUrl_createServerFn_handler = createServerRpc({
	id: "e1945098efcbf35bdb9ac448c37cbd84880910fd2113d6fbac5fa66d2052164f",
	name: "saveScriptUrl",
	filename: "src/lib/workbook.functions.ts"
}, (opts) => saveScriptUrl.__executeServer(opts));
var saveScriptUrl = createServerFn({ method: "POST" }).validator((input) => input).handler(saveScriptUrl_createServerFn_handler, async ({ data }) => {
	const { storeScriptUrl } = await import("./script-sync.server-D26j4rrx.mjs");
	const { forgetLiveCache } = await import("./workbook.server-BtRDklcq.mjs");
	const saved = await storeScriptUrl(data.url);
	forgetLiveCache();
	return saved;
});
//#endregion
export { catchUpSheet_createServerFn_handler, fetchSheet_createServerFn_handler, fetchSummary_createServerFn_handler, moveEnvio_createServerFn_handler, paintEnvio_createServerFn_handler, releaseEnvio_createServerFn_handler, saveScriptUrl_createServerFn_handler };
