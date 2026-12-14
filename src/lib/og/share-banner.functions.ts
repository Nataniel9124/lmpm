import { createServerFn } from "@tanstack/react-start";

export const fetchShareBanner = createServerFn({ method: "GET" }).handler(async () => {
  const { shareBannerUrl } = await import("./share-banner.server");
  return { xBanner: shareBannerUrl() };
});
