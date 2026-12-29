import { createServerFn } from "@tanstack/react-start";
import type { SheetOverride } from "./marks.ts";
import { requireAuthorizedGoogleToken } from "./google-access.server.ts";

type AuthData<T extends object> = T & { authToken: string };

export const fetchOverrides = createServerFn({ method: "POST" })
  .validator((input: { authToken: string }) => input)
  .handler(async ({ data }): Promise<SheetOverride[]> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { listOverrides } = await import("./overrides.server.ts");
    return listOverrides();
  });

export const saveOverride = createServerFn({ method: "POST" })
  .validator((input: AuthData<SheetOverride>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { authToken: _authToken, ...override } = data;
    const { saveOverride: save } = await import("./overrides.server.ts");
    await save(override);
    return { ok: true as const };
  });

export const clearOverride = createServerFn({ method: "POST" })
  .validator((input: AuthData<{ rowKey: string }>) => input)
  .handler(async ({ data }) => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { clearOverride: clear } = await import("./overrides.server.ts");
    await clear(data.rowKey);
    return { ok: true as const };
  });
