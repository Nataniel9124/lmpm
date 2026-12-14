import { createServerFn } from "@tanstack/react-start";
import type { SheetOverride } from "./marks.ts";

export const fetchOverrides = createServerFn({ method: "POST" }).handler(async (): Promise<SheetOverride[]> => {
  const { listOverrides } = await import("./overrides.server.ts");
  return listOverrides();
});

export const saveOverride = createServerFn({ method: "POST" })
  .validator((input: SheetOverride) => input)
  .handler(async ({ data }) => {
    const { saveOverride: save } = await import("./overrides.server.ts");
    await save(data);
    return { ok: true as const };
  });

export const clearOverride = createServerFn({ method: "POST" })
  .validator((input: { rowKey: string }) => input)
  .handler(async ({ data }) => {
    const { clearOverride: clear } = await import("./overrides.server.ts");
    await clear(data.rowKey);
    return { ok: true as const };
  });
