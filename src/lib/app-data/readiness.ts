import { createServerFn } from "@tanstack/react-start";
import { requireAuthorizedGoogleToken } from "../google-access.server.ts";

export type ConnectorReadiness = { ready: boolean };

export const getConnectorReadiness = createServerFn({ method: "POST" })
  .validator((input: { authToken: string }) => input)
  .handler(async ({ data }): Promise<ConnectorReadiness> => {
    await requireAuthorizedGoogleToken(data.authToken);
    const { isConnectorTokenReady } = await import("./client.server.ts");
    return { ready: isConnectorTokenReady() };
  });
