import { createRootRoute, HeadContent, Outlet, Scripts } from "@tanstack/react-router";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import { fetchShareBanner } from "@/lib/og/share-banner.functions";
import appCss from "../styles.css?url";

export const Route = createRootRoute({
  loader: () => fetchShareBanner(),
  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "PRECIOS Y STOCK" },
      { name: "apple-mobile-web-app-title", content: "PRECIOS Y STOCK" },
      { name: "theme-color", content: "#1f4d3a" },
      ...(loaderData?.xBanner ? [{ property: "x:game:image", content: loaderData.xBanner }] : []),
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/__grok/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/__grok/icon-180.png" },
      { rel: "apple-touch-startup-image", href: "/og.jpg" },
    ],
  }),
  component: () => (
    <html lang="es" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          <Outlet />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
