import { getRequest } from "@tanstack/react-start/server";
import { resolvePublicHost } from "../../../scripts/grok-pwa-shared.mjs";

/** Absolute X feed card, only on a public host — the same guard as og:image. */
export function shareBannerUrl(): string {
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
