import { createRemoteJWKSet, jwtVerify } from "jose";
import { isAuthorizedGoogleEmail } from "./authorized-google.ts";
import { FIREBASE_PROJECT_ID } from "./firebase-config.ts";

const FIREBASE_ISSUER = `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`;
const FIREBASE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"),
);

export type AuthorizedGoogleIdentity = { uid: string; email: string };

/** Fails closed: never trusts client-supplied email or an unsigned Firebase claim. */
export async function requireAuthorizedGoogleToken(token: unknown): Promise<AuthorizedGoogleIdentity> {
  if (typeof token !== "string" || token.length < 100 || token.length > 8192) {
    throw new Error("No autorizado: falta el token de sesión.");
  }
  let payload;
  try {
    ({ payload } = await jwtVerify(token, FIREBASE_JWKS, {
      algorithms: ["RS256"],
      audience: FIREBASE_PROJECT_ID,
      issuer: FIREBASE_ISSUER,
      requiredClaims: ["sub", "iat", "exp", "auth_time", "email"],
    }));
  } catch {
    throw new Error("No autorizado: el token de sesión no es válido o expiró.");
  }

  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  const firebase = payload.firebase as { sign_in_provider?: unknown } | undefined;
  if (
    typeof payload.sub !== "string" ||
    payload.sub.length === 0 ||
    payload.email_verified !== true ||
    firebase?.sign_in_provider !== "google.com" ||
    !isAuthorizedGoogleEmail(email)
  ) {
    throw new Error("No autorizado: esta cuenta Google no tiene acceso a LMPM.");
  }

  return { uid: payload.sub, email };
}
