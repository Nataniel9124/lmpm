import { n as createServerFn } from "./ssr.mjs";
import { t as createServerRpc } from "./createServerRpc-CN-evIEF.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/share-banner.functions-B9B5o3Uh.js
var fetchShareBanner_createServerFn_handler = createServerRpc({
	id: "651752703655a27e44e9224381a9de7e7de8ff4e3dd425c8d1fa409e795280b8",
	name: "fetchShareBanner",
	filename: "src/lib/og/share-banner.functions.ts"
}, (opts) => fetchShareBanner.__executeServer(opts));
var fetchShareBanner = createServerFn({ method: "GET" }).handler(fetchShareBanner_createServerFn_handler, async () => {
	const { shareBannerUrl } = await import("./share-banner.server-DOZVgl3a.mjs");
	return { xBanner: shareBannerUrl() };
});
//#endregion
export { fetchShareBanner_createServerFn_handler };
