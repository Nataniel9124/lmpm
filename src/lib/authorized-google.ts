export const AUTHORIZED_GOOGLE_EMAILS = [
  "marianpote@gmail.com",
  "isaitev@gmail.com",
  "aaron.fontana.33@gmail.com",
  "aaron.secundario.33@gmail.com",
  "acostamauroivan@gmail.com",
  "carabajalpablo05@gmail.com",
  "imlmuzzu@gmail.com",
  "joel.mascaro11@gmail.com",
  "lucasperaltarobles@gmail.com",
  "muebleseconomicos101@gmail.com",
  "muebleseconomicos103@gmail.com",
  "raoemiliano5@gmail.com",
  "toby.penalva7@gmail.com",
  "tomidispagna@gmail.com",
] as const;

const authorizedEmails = new Set<string>(AUTHORIZED_GOOGLE_EMAILS);

export function normalizeGoogleEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAuthorizedGoogleEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && authorizedEmails.has(normalizeGoogleEmail(email));
}
