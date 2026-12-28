const PRESENCE_TIME_ZONE = "America/Argentina/Buenos_Aires";

export function dailyPresenceDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: PRESENCE_TIME_ZONE }).format(at);
}

export function isNameValidForDailySession(
  name: string | null | undefined,
  savedDay: string | null | undefined,
  at: Date = new Date(),
): boolean {
  return Boolean(name?.trim()) && savedDay === dailyPresenceDay(at);
}

export function normalizePresenceName(name: string | null | undefined): string {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("es-AR");
}

export function samePresenceName(first: string | null | undefined, second: string | null | undefined): boolean {
  const normalizedFirst = normalizePresenceName(first);
  return Boolean(normalizedFirst) && normalizedFirst === normalizePresenceName(second);
}
