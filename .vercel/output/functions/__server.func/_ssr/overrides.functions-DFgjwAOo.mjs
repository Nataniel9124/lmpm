import { n as createServerFn } from "./ssr.mjs";
import { t as createServerRpc } from "./createServerRpc-CN-evIEF.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/overrides.functions-DFgjwAOo.js
var fetchOverrides_createServerFn_handler = createServerRpc({
	id: "1ef2fd9afe1d3d1232305c20cb862859b66bb62b878bbb06d7fa0e3ffdea9cc0",
	name: "fetchOverrides",
	filename: "src/lib/overrides.functions.ts"
}, (opts) => fetchOverrides.__executeServer(opts));
var fetchOverrides = createServerFn({ method: "POST" }).handler(fetchOverrides_createServerFn_handler, async () => {
	const { listOverrides } = await import("./overrides.server-DCwtworf.mjs");
	return listOverrides();
});
var saveOverride_createServerFn_handler = createServerRpc({
	id: "407f9cb1469da7541e5d7e1d7ae85f9f3c4f0a4f4a3321352e5ee467b7c1283b",
	name: "saveOverride",
	filename: "src/lib/overrides.functions.ts"
}, (opts) => saveOverride.__executeServer(opts));
var saveOverride = createServerFn({ method: "POST" }).validator((input) => input).handler(saveOverride_createServerFn_handler, async ({ data }) => {
	const { saveOverride: save } = await import("./overrides.server-DCwtworf.mjs");
	await save(data);
	return { ok: true };
});
var clearOverride_createServerFn_handler = createServerRpc({
	id: "8f7f34557759b23848f6fe4bed9dd98147bcda50d67834f60a6ea7f6f8792e70",
	name: "clearOverride",
	filename: "src/lib/overrides.functions.ts"
}, (opts) => clearOverride.__executeServer(opts));
var clearOverride = createServerFn({ method: "POST" }).validator((input) => input).handler(clearOverride_createServerFn_handler, async ({ data }) => {
	const { clearOverride: clear } = await import("./overrides.server-DCwtworf.mjs");
	await clear(data.rowKey);
	return { ok: true };
});
//#endregion
export { clearOverride_createServerFn_handler, fetchOverrides_createServerFn_handler, saveOverride_createServerFn_handler };
