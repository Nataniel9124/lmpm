import { a as getRequest } from "./ssr.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/share-banner.server-DOZVgl3a.js
/** True for Vercel system domains. Envoy rewrites origin Host to these; they SSO-protect `/og.jpg`. */
function isVercelSystemHost(host) {
	return host === "vercel.app" || host.endsWith(".vercel.app") || host === "vercel.com" || host.endsWith(".vercel.com");
}
/** Hostname suitable for absolute og:image URLs. Preview guests (X-Forwarded-Host) are allowed. */
function publicAppHost(hostHeader) {
	const host = String(hostHeader ?? "").split(",")[0].trim().split(":")[0].toLowerCase();
	if (!host || !/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return "";
	if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return "";
	if (isVercelSystemHost(host)) return "";
	return host;
}
/**
* Published apps always use `VITE_PUBLIC_HOSTNAME` (the grok.me host the
* deployer injects). Live preview has no such env, so fall back to the
* request host / X-Forwarded-Host. Never prefer request Host on a published
* app — Envoy rewrites it to `*.vercel.app`.
*/
function resolvePublicHost(hostHeader) {
	return publicAppHost(process.env?.VITE_PUBLIC_HOSTNAME) || publicAppHost(hostHeader);
}
/** Absolute X feed card, only on a public host — the same guard as og:image. */
function shareBannerUrl() {
	let header = "";
	try {
		const request = getRequest();
		header = request?.headers.get("x-forwarded-host") || request?.headers.get("host") || "";
	} catch {
		header = "";
	}
	const host = resolvePublicHost(header);
	return host ? `https://${host}/x-banner.jpg` : "";
}
//#endregion
export { shareBannerUrl };
