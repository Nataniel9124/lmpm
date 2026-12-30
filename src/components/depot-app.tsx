import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  Archive,
  Bell,
  BookOpen,
  Boxes,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  Hammer,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  RefreshCw,
  RotateCcw,
  Search,
  Sprout,
  Tag,
  Truck,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import { redirectToLoginIfRequired, useRefetchWhenConnectorReady } from "@/lib/app-data";
import { catchUpSheet, fetchPresence, fetchSheet, fetchSummary, sendPresence, updateArmado } from "@/lib/workbook.functions";
import { EnviosBoard, type EnviosSheetSyncStatus } from "@/components/envios-board";
import { dailyPresenceDay, isNameValidForDailySession } from "@/lib/daily-presence";
import { envioIdentityKey, envioKey } from "@/lib/marks";
import { armadoFechaTimestamp, isOpenCaso, laneOf, stockHasDiff, todayArmadoDay } from "@/lib/parse-workbook";
import type {
  Armado,
  Caso,
  Envio,
  Meta,
  Precio,
  Reserva,
  SheetId,
  SheetPayload,
  SkuItem,
  StockRow,
  SummaryResult,
  PresenceUser,
} from "@/lib/workbook-types";
import type { LiveState } from "@/lib/firebase-sync";
import { getAuthorizedGoogleIdToken, getFirebaseAuth, isAuthorizedGoogleUser, signInWithGoogle } from "@/lib/firebase.runtime";
import { armadoNotificationFromEvent, dismissNotification, notificationDayLabel, notificationEventId, readDismissedNotificationIds, readNotifications, readSnoozedNotificationIds, restoreSnoozedNotification, snoozeNotification, syncNotifications, writeNotifications, type AppNotification } from "@/lib/notifications";

type NavId = "tablero" | "ayuda" | SheetId;
type Mode = "deposito" | "oficina";

const PRESENCE_TTL_MS = 45_000;
const LIVE_STATE_TTL_MS = 2 * 60_000;
const USER_INACTIVITY_TIMEOUT_MS = 15 * 60_000;

const NAV: { id: SheetId; name: string; group: Mode; hidden?: boolean }[] = [
  { id: "envios", name: "ENVIOS INTERIOR", group: "deposito" },
  { id: "armados", name: "MUEBLES ARMADOS", group: "deposito" },
  { id: "precios", name: "LISTA DE PRECIOS", group: "oficina" },
];

const ICONS: Record<SheetId, typeof Truck> = {
  envios: Truck,
  stock: Boxes,
  armados: Hammer,
  flex: Package,
  devoluciones: Undo2,
  precios: Tag,
  reclamar: CalendarClock,
  historico: Archive,
  reserva: CalendarClock,
  claveles: Sprout,
};

function titleDay(value: string) {
  const small = new Set(["de", "del"]);
  return value
    .toLocaleLowerCase("es-AR")
    .split(/\s+/)
    .filter(Boolean)
    .map((word, index) =>
      index > 0 && small.has(word) ? word : word.charAt(0).toLocaleUpperCase("es-AR") + word.slice(1),
    )
    .join(" ");
}

function stamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function presenceTimestamp(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value !== null && "toMillis" in value && typeof value.toMillis === "function") {
    try {
      const timestamp = value.toMillis();
      return Number.isFinite(timestamp) ? timestamp : null;
    } catch {
      return null;
    }
  }
  return null;
}

function matches(query: string, parts: Array<string | undefined>) {
  const needle = query.trim().toLocaleLowerCase("es");
  if (!needle) return true;
  return parts.join(" ").toLocaleLowerCase("es").includes(needle);
}

function normalizedIdentity(value: string | null | undefined) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleUpperCase("es-AR");
}

function firebaseTimestampMillis(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value !== null && "toMillis" in value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  return 0;
}

function applyLiveStateOverlay(page: SheetPayload, states: Map<string, LiveState> | undefined) {
  if (page.sheet !== "envios" || !page.day || !states?.size) return page;
  let changed = false;
  const rows = page.rows.map((row) => {
    const envio = row as Envio;
    let state = states.get(envioIdentityKey(envio));
    if (!state) {
      const legacyMatches = [...states.values()].filter((candidate) => normalizedIdentity(candidate.day) === normalizedIdentity(envio.day)
        && normalizedIdentity(candidate.trans) === normalizedIdentity(envio.trans)
        && normalizedIdentity(candidate.cliente) === normalizedIdentity(envio.cliente)
        && normalizedIdentity(candidate.mueble) === normalizedIdentity(envio.mueble)
        && normalizedIdentity(candidate.venta) === normalizedIdentity(envio.venta));
      if (legacyMatches.length === 1) state = legacyMatches[0];
    }
    const stateTime = firebaseTimestampMillis(state?.updatedAt ?? state?.createdAt);
    const dirty = state?.dirty === true || state?.status === "pendiente" || state?.status === "procesando" || state?.status === "conflicto" || state?.status === "fallido";
    if (!state || (state.status !== "confirmado" && !dirty) || state.day !== envio.day || normalizedIdentity(state.trans) !== normalizedIdentity(envio.trans)
      || normalizedIdentity(state.cliente) !== normalizedIdentity(envio.cliente)
      || normalizedIdentity(state.mueble) !== normalizedIdentity(envio.mueble)
      || normalizedIdentity(state.venta) !== normalizedIdentity(envio.venta)
      || (!dirty && envio.marcaHoja === "cancelado" && state.color !== "cancelado" && state.color !== null)
      || (!dirty && stateTime > 0 && Date.now() - stateTime > LIVE_STATE_TTL_MS)) return row;
    changed = true;
    return {
      ...envio,
      marcaHoja: state.color,
      etiquetadoHoja: state.tagged,
      statusChangedBy: state.statusChangedBy ?? null,
      statusChangedAt: firebaseTimestampMillis(state.statusChangedAt) || null,
      taggedChangedBy: state.taggedChangedBy ?? null,
      taggedChangedAt: firebaseTimestampMillis(state.taggedChangedAt) || null,
      sheetRevision: state.sheetRevision,
      liveStateId: state.stateId,
      liveRevision: state.revision,
      liveStatus: state.status,
      liveDirty: dirty,
      liveBaseColor: state.baseColor ?? null,
      liveBaseTagged: state.baseTagged ?? false,
      liveBaseSheetRevision: state.baseSheetRevision ?? state.sheetRevision,
      liveConflictColor: state.conflictColor ?? null,
      liveConflictTagged: state.conflictTagged,
      liveConflictHasState: state.conflictHasState === true,
      liveConflictSheetRevision: state.conflictSheetRevision,
      liveConflictMessage: state.conflictMessage ?? null,
    };
  });
  return changed ? { ...page, rows } : page;
}

function Pill({ tone, children }: { tone: "deposito" | "oficina" | "alerta" | "cerrado"; children: string }) {
  const toneClass = {
    deposito: "bg-deposito-soft text-deposito",
    oficina: "bg-oficina-soft text-oficina",
    alerta: "bg-alert-soft text-alert",
    cerrado: "bg-closed-soft text-closed",
  }[tone];
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-sm font-bold ${toneClass}`}>{children}</span>;
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-line bg-card px-3">
      <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent py-2 text-base text-ink outline-none placeholder:text-muted"
      />
    </label>
  );
}

function Chips({
  items,
  active,
  onPick,
}: {
  items: { id: string; label: string; count?: number }[];
  active: string;
  onPick: (id: string) => void;
}) {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1">
      {items.map((item) => {
        const on = item.id === active;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onPick(item.id)}
            className={`min-h-11 shrink-0 rounded-full px-3 text-sm font-bold ${on ? "bg-deposito text-paper" : "bg-card text-ink border border-line"}`}
          >
            {item.label}
            {item.count != null ? ` ${item.count}` : ""}
          </button>
        );
      })}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted">{text}</p>;
}

const SUMMARY_CACHE_KEY = "pys-summary-cache-v1";
const PAGE_CACHE_KEY = "pys-page-cache-v1";

function readCachedSummary(initial: SummaryResult): SummaryResult["summary"] {
  if (typeof window === "undefined") return initial.summary;
  try {
    const cached = JSON.parse(window.localStorage.getItem(SUMMARY_CACHE_KEY) || "null") as { summary?: SummaryResult["summary"] } | null;
    return cached?.summary ?? initial.summary;
  } catch {
    return initial.summary;
  }
}

function readCachedMeta(initial: SummaryResult): Meta {
  if (typeof window === "undefined") return initial;
  try {
    const cached = JSON.parse(window.localStorage.getItem(SUMMARY_CACHE_KEY) || "null") as { meta?: Meta } | null;
    return cached?.meta ?? initial;
  } catch {
    return initial;
  }
}

function writeCachedSummary(next: SummaryResult) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SUMMARY_CACHE_KEY, JSON.stringify({ meta: next, summary: next.summary }));
  } catch {
    // localStorage puede estar bloqueado; la app sigue funcionando con el estado vivo.
  }
}

function readCachedPage(sheet: SheetId, day?: string): SheetPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const cache = JSON.parse(window.localStorage.getItem(PAGE_CACHE_KEY) || "{}") as Record<string, SheetPayload>;
    return cache[pageCacheKey(sheet, day)] ?? null;
  } catch {
    return null;
  }
}

function pageCacheKey(sheet: SheetId, day?: string) {
  return `${sheet}:${day ?? ""}`;
}

function writeCachedPage(page: SheetPayload) {
  if (typeof window === "undefined") return;
  try {
    const cache = JSON.parse(window.localStorage.getItem(PAGE_CACHE_KEY) || "{}") as Record<string, SheetPayload>;
    cache[pageCacheKey(page.sheet, page.day)] = page;
    window.localStorage.setItem(PAGE_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // localStorage puede estar bloqueado; la reconciliación sigue siendo viva.
  }
}

type GoogleIdentity = { uid: string; email: string; displayName: string };

export function DepotApp({ initial }: { initial: SummaryResult }) {
  return <GoogleSignInGate initial={initial} />;
}

function GoogleSignInGate({ initial }: { initial: SummaryResult }) {
  const [identity, setIdentity] = useState<GoogleIdentity | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setError("Firebase no está configurado para este sitio. Contactá al administrador.");
      setChecking(false);
      return;
    }
    return onAuthStateChanged(auth, (user: User | null) => {
      if (user && isAuthorizedGoogleUser(user) && user.email) {
        setIdentity({ uid: user.uid, email: user.email.trim(), displayName: user.displayName?.trim() || user.email });
        setError(null);
      } else {
        setIdentity(null);
        if (user && !user.isAnonymous && user.email) {
          setError(!user.emailVerified
            ? "La cuenta Google debe tener el correo verificado."
            : "Esta cuenta Google no está autorizada para ingresar a LMPM.");
          void signOut(auth);
        }
      }
      setChecking(false);
    }, (authError) => {
      console.error("No se pudo revisar la sesión de Google", authError);
      setError("No se pudo verificar la sesión con Google. Recargá e intentá nuevamente.");
      setChecking(false);
    });
  }, []);

  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      const user = await signInWithGoogle();
      if (!user.email) throw new Error("Google no devolvió un correo electrónico.");
      if (!user.emailVerified) {
        await signOut(getFirebaseAuth()!);
        throw new Error("La cuenta Google debe tener el correo verificado.");
      }
      if (!isAuthorizedGoogleUser(user)) {
        await signOut(getFirebaseAuth()!);
        throw new Error("Esta cuenta Google no está autorizada para ingresar a LMPM.");
      }
      setIdentity({ uid: user.uid, email: user.email.trim(), displayName: user.displayName?.trim() || user.email });
    } catch (loginError) {
      console.error("No se pudo iniciar sesión con Google", loginError);
      setError(loginError instanceof Error ? loginError.message : "No se pudo iniciar sesión con Google.");
    } finally {
      setBusy(false);
    }
  };

  if (identity) return <DepotAppContent initial={initial} googleIdentity={identity} onSignOut={() => void signOut(getFirebaseAuth()!)} />;

  return (
    <main className="flex min-h-screen items-center justify-center bg-paper p-4 text-ink">
      <section className="w-full max-w-md rounded-3xl border border-line bg-card p-6 text-center shadow-lg sm:p-8">
        <Brand />
        <h1 className="mt-5 text-2xl font-bold">Ingresá con tu cuenta Google</h1>
        <p className="mt-2 text-sm text-muted">Tu correo verificado identificará los cambios de estado y las acciones sincronizadas.</p>
        {error ? <p className="mt-4 rounded-xl bg-alert-soft p-3 text-sm text-alert" role="alert">{error}</p> : null}
        <button type="button" onClick={() => void login()} disabled={checking || busy} className="mt-5 min-h-12 w-full rounded-xl bg-deposito px-4 font-bold text-paper disabled:opacity-60">
          {checking ? "Verificando sesión…" : busy ? "Conectando con Google…" : "Continuar con Google"}
        </button>
      </section>
    </main>
  );
}

function DepotAppContent({ initial, googleIdentity, onSignOut }: { initial: SummaryResult; googleIdentity: GoogleIdentity; onSignOut: () => void }) {
  const summaryFn = useServerFn(fetchSummary);
  const sheetFn = useServerFn(fetchSheet);
  const catchFn = useServerFn(catchUpSheet);
  const presenceFn = useServerFn(fetchPresence);
  const sendPresenceFn = useServerFn(sendPresence);
  const [meta, setMeta] = useState<Meta>(() => readCachedMeta(initial));
  const [summary, setSummary] = useState(() => readCachedSummary(initial));
  const [nav, setNav] = useState<NavId>("tablero");
  const [mode, setMode] = useState<Mode>("deposito");
  const [menuOpen, setMenuOpen] = useState(false);
  const [page, setPage] = useState<SheetPayload | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [day, setDay] = useState<string | undefined>(undefined);
  const [query, setQuery] = useState("");
  const [facet, setFacet] = useState("todos");
  const [only, setOnly] = useState(true);
  const [limit, setLimit] = useState(40);
  const [syncing, setSyncing] = useState(false);
  const [scriptTaskCount, setScriptTaskCount] = useState(0);
  const [transitionLabel, setTransitionLabel] = useState<string | null>(null);
  const [presenceName, setPresenceName] = useState<string | null>(null);
  const [presenceInput, setPresenceInput] = useState("");
  const [editingPresence, setEditingPresence] = useState(false);
  const [presenceAction, setPresenceAction] = useState("cargando la hoja");
  const [_presenceUsers, setPresenceUsers] = useState<PresenceUser[]>([]);
  const [isRealtimeActive, setIsRealtimeActiveState] = useState(true);
  const [notifications, setNotifications] = useState<AppNotification[]>(() => readNotifications());
  const [snoozedNotificationIds, setSnoozedNotificationIds] = useState<Set<string>>(() => readSnoozedNotificationIds());
  const [notificationToast, setNotificationToast] = useState<AppNotification | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [recentHistoryOpen, setRecentHistoryOpen] = useState(false);
  const [sheetSyncStatus, setSheetSyncStatus] = useState<EnviosSheetSyncStatus | null>(null);
  const sheetSyncActionRef = useRef<(() => void) | null>(null);
  const registerSheetSyncAction = useCallback((action: (() => void) | null) => {
    sheetSyncActionRef.current = action;
  }, []);
  const sheetSyncLabel = !sheetSyncStatus || !sheetSyncStatus.ready
    ? "Cargando el estado de sincronización de Google Sheets"
    : sheetSyncStatus.syncing
      ? "Sincronizando con Google Sheets"
      : sheetSyncStatus.pendingCount > 0
        ? `Sincronizar con Google Sheets: ${sheetSyncStatus.pendingCount} cambio(s) pendiente(s)`
        : sheetSyncStatus.conflictCount > 0
          ? `${sheetSyncStatus.conflictCount} conflicto(s) de Sheets requieren resolución antes de sincronizar`
          : "Google Sheets sincronizado; no hay cambios pendientes";
  const sheetSyncTone = !sheetSyncStatus || !sheetSyncStatus.ready
    ? "border-line bg-card/95 text-ink"
    : sheetSyncStatus.syncing
      ? "border-orange-600 bg-orange-400 text-ink"
      : sheetSyncStatus.pendingCount > 0 || sheetSyncStatus.conflictCount > 0
        ? "border-amber-500 bg-amber-300 text-ink"
        : "border-emerald-700 bg-emerald-600 text-white";
  const canSyncSheets = Boolean(sheetSyncStatus?.ready && !sheetSyncStatus.syncing && sheetSyncStatus.pendingCount > 0);
  const pendingNotificationCount = notifications.filter((item) => !snoozedNotificationIds.has(item.id)).length;
  const deferredNotificationCount = notifications.length - pendingNotificationCount;
  const notificationButtonRef = useRef<HTMLButtonElement | null>(null);
  const notificationPanelRef = useRef<HTMLDivElement | null>(null);
  const presenceSession = useRef<string>("");
  const lastUserActivityRef = useRef(Date.now());
  const isRealtimeActiveRef = useRef(true);
  const presenceExpiredRef = useRef(false);
  const notificationToastTimerRef = useRef<number | null>(null);
  const pullRefreshBusyRef = useRef(false);
  const notificationSnapshotsRef = useRef(new Map<string, Envio[]>());
  const notificationOriginsRef = useRef(new Map<string, string>());
  const dismissedNotificationIdsRef = useRef(readDismissedNotificationIds());
  const liveStatesByDayRef = useRef(new Map<string, Map<string, LiveState>>());
  const firebasePresenceFailedRef = useRef(false);
  const transitionTimerRef = useRef<number | null>(null);
  const navRef = useRef(nav);
  const dayRef = useRef(day);
  const pageRef = useRef(page);
  const requestRef = useRef(0);
  navRef.current = nav;
  dayRef.current = day;
  pageRef.current = page;
  const setRealtimeActive = useCallback((active: boolean) => {
    isRealtimeActiveRef.current = active;
    setIsRealtimeActiveState(active);
  }, []);
  const onScriptTaskChange = useCallback((delta: 1 | -1) => {
    setScriptTaskCount((current) => Math.max(0, current + delta));
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (notificationButtonRef.current?.contains(target) || notificationPanelRef.current?.contains(target)) return;
      setNotificationsOpen(false);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer, true);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePointer, true);
  }, [notificationsOpen]);

  useEffect(() => {
    if (nav !== "envios") setRecentHistoryOpen(false);
  }, [nav]);

  useEffect(() => {
    const saved = window.localStorage.getItem("pys-presence-name");
    const savedDay = window.localStorage.getItem("pys-presence-name-day");
    const savedAt = Number(window.localStorage.getItem("pys-presence-name-at") || 0);
    const now = Date.now();
    const validSavedName = isNameValidForDailySession(saved, savedDay, new Date(now)) ? saved : googleIdentity.displayName;
    if (validSavedName) {
      lastUserActivityRef.current = Number.isFinite(savedAt) && savedAt > 0 && savedAt <= now ? savedAt : now;
      presenceExpiredRef.current = false;
      setRealtimeActive(document.visibilityState === "visible" && now - lastUserActivityRef.current < USER_INACTIVITY_TIMEOUT_MS);
      setPresenceName(validSavedName);
      setPresenceInput(validSavedName);
      window.localStorage.setItem("pys-presence-name", validSavedName);
      window.localStorage.setItem("pys-presence-name-at", String(lastUserActivityRef.current));
    } else {
      presenceExpiredRef.current = true;
      setRealtimeActive(false);
      window.localStorage.removeItem("pys-presence-name");
      window.localStorage.removeItem("pys-presence-name-day");
      window.localStorage.removeItem("pys-presence-name-at");
      window.sessionStorage.removeItem("pys-presence-name");
    }
    const existing = window.sessionStorage.getItem("pys-presence-session");
    const session = existing || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    presenceSession.current = session;
    window.sessionStorage.setItem("pys-presence-session", session);
  }, [googleIdentity.displayName, setRealtimeActive]);

  useEffect(() => {
    const expireNameAfterDayChange = () => {
      if (!presenceName || window.localStorage.getItem("pys-presence-name-day") === dailyPresenceDay()) return;
      presenceExpiredRef.current = true;
      setRealtimeActive(false);
      window.localStorage.removeItem("pys-presence-name");
      window.localStorage.removeItem("pys-presence-name-day");
      window.localStorage.removeItem("pys-presence-name-at");
      window.sessionStorage.removeItem("pys-presence-name");
      setPresenceName(null);
      setPresenceInput("");
      setPresenceUsers([]);
      setPresenceAction("inactivo");
      setEditingPresence(false);
    };
    const timer = window.setInterval(expireNameAfterDayChange, 30_000);
    document.addEventListener("visibilitychange", expireNameAfterDayChange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", expireNameAfterDayChange);
    };
  }, [presenceName, setRealtimeActive]);

  const recordActivity = useCallback((action: string) => setPresenceAction(action), []);
  const expirePresence = useCallback(() => {
    setRealtimeActive(false);
    setPresenceUsers([]);
    setPresenceAction("inactivo");
  }, [setRealtimeActive]);

  const consumeNotifications = useCallback((nextPage: SheetPayload) => {
    if (nextPage.sheet !== "envios") return;
    const dayKey = nextPage.day ?? "";
    const nextRows = nextPage.rows as Envio[];
    const previousRows = notificationSnapshotsRef.current.get(dayKey) ?? null;
    notificationSnapshotsRef.current.set(dayKey, nextRows);
    const result = syncNotifications(previousRows, nextRows);
    if (result.baseline || result.notifications.length === 0) return;

    void import("@/lib/firebase-sync").then((firebase) => {
      return Promise.all(result.notifications.map((item) => {
        const row = nextRows.find((candidate) => notificationEventId(item.kind, candidate) === item.id);
        const originSessionId = row ? notificationOriginsRef.current.get(envioKey(row)) : undefined;
        return firebase.publishNotification(originSessionId ? { ...item, originSessionId } : item);
      }));
    }).catch((error) => console.error("No se pudieron publicar notificaciones en Firebase", error));

    setNotifications((current) => {
      const known = new Set(current.map((item) => item.id));
      const fresh = result.notifications.filter((item) =>
        !known.has(item.id)
        && !dismissedNotificationIdsRef.current.has(item.id)
        && item.originSessionId !== presenceSession.current
        && !notificationOriginsRef.current.has(item.id),
      );
      if (fresh.length === 0) return current;
      const next = [...fresh, ...current].slice(0, 100);
      writeNotifications(next);
      return next;
    });

    const first = result.notifications.find((item) =>
      item.originSessionId !== presenceSession.current && !notificationOriginsRef.current.has(item.id),
    );
    if (!first) return;
    setNotificationToast(first);
    if (notificationToastTimerRef.current !== null) window.clearTimeout(notificationToastTimerRef.current);
    notificationToastTimerRef.current = window.setTimeout(() => setNotificationToast(null), 5000);
  }, []);

  const consumeArmadoEvents = useCallback((events: Array<{ id?: string; day?: string; values?: unknown; row?: unknown; kind?: string }>) => {
    const incoming = events
      .filter((event) => event.kind === "armado")
      .map((event) => armadoNotificationFromEvent(event))
      .filter((item): item is AppNotification => item !== null);
    if (!incoming.length) return;
    void import("@/lib/firebase-sync").then((firebase) => Promise.all(incoming.map((item) => firebase.publishNotification(item))))
      .catch((error) => console.error("No se pudieron publicar avisos de Muebles Armados en Firebase", error));
    const known = new Set(notifications.map((item) => item.id));
    const fresh = incoming.filter((item) => !known.has(item.id) && !dismissedNotificationIdsRef.current.has(item.id));
    if (!fresh.length) return;
    setNotifications((current) => {
      const currentIds = new Set(current.map((item) => item.id));
      const additions = fresh.filter((item) => !currentIds.has(item.id));
      if (!additions.length) return current;
      const next = [...additions, ...current].slice(0, 100);
      writeNotifications(next);
      return next;
    });
    if (fresh.length) {
      setNotificationToast(fresh[0]);
      if (notificationToastTimerRef.current !== null) window.clearTimeout(notificationToastTimerRef.current);
      notificationToastTimerRef.current = window.setTimeout(() => setNotificationToast(null), 5000);
    }
  }, [notifications]);

  useEffect(() => {
    if (!presenceName) return;
    const markActivity = () => {
      lastUserActivityRef.current = Date.now();
      window.localStorage.setItem("pys-presence-name-at", String(lastUserActivityRef.current));
      if (document.visibilityState === "visible" && !presenceExpiredRef.current) {
        setRealtimeActive(true);
      }
    };
    const activityEvents = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    activityEvents.forEach((event) => window.addEventListener(event, markActivity, { passive: true }));
    const inactivityTimer = window.setInterval(() => {
      if (!isRealtimeActiveRef.current) return;
      if (Date.now() - lastUserActivityRef.current < USER_INACTIVITY_TIMEOUT_MS) return;
      expirePresence();
    }, 5000);
    return () => {
      activityEvents.forEach((event) => window.removeEventListener(event, markActivity));
      window.clearInterval(inactivityTimer);
    };
  }, [expirePresence, presenceName, setRealtimeActive]);

  useEffect(() => {
    if (!presenceName || !isRealtimeActive) return;
    let stopped = false;
    const beat = async () => {
      if (!firebasePresenceFailedRef.current) {
        try {
          const firebase = await import("@/lib/firebase-sync");
          const published = await firebase.publishPresence({
            sessionId: presenceSession.current,
            name: presenceName,
            email: googleIdentity.email,
            action: presenceAction as "viendo un transporte" | "viendo muebles repetidos" | "haciendo un cambio de estado" | "confirmando rotulación" | "inactivo",
            day: dayRef.current ?? "",
            transport: facet === "todos" ? null : facet,
          });
          if (published) {
            return;
          }
        } catch {
          firebasePresenceFailedRef.current = true;
        }
      }
      const authToken = await getAuthorizedGoogleIdToken();
      const result = await sendPresenceFn({ data: { sessionId: presenceSession.current, name: presenceName, action: presenceAction, authToken } });
      if (stopped) return;
      if (!result.ok) return;
      const active = await presenceFn({ data: { authToken } });
      if (!stopped) {
        const now = Date.now();
        setPresenceUsers(active.filter((user) =>
          user.sessionId !== presenceSession.current
          && user.action !== "inactivo"
          && Number.isFinite(user.updatedAt)
          && now - user.updatedAt <= PRESENCE_TTL_MS,
        ));
      }
    };
    void beat();
    const timer = window.setInterval(() => void beat(), 5000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      void import("@/lib/firebase-sync").then((firebase) => {
        return firebase.removePresence(presenceSession.current);
      }).catch(() => undefined);
    };
  }, [facet, googleIdentity.email, isRealtimeActive, presenceAction, presenceFn, presenceName, sendPresenceFn]);

  useEffect(() => {
    if (!presenceName || !isRealtimeActive) return;
    firebasePresenceFailedRef.current = false;
    let stopped = false;
    let unsubscribe: () => void = () => undefined;
    void import("@/lib/firebase-sync").then((firebase) => {
      if (stopped) return;
      unsubscribe = firebase.listenPresence(
        (users) => {
          firebasePresenceFailedRef.current = false;
          const now = Date.now();
          setPresenceUsers(users
            .filter((user) => user.sessionId !== presenceSession.current && user.action !== "inactivo")
            .flatMap((user) => {
              const updatedAt = presenceTimestamp(user.updatedAt);
              if (updatedAt === null || now - updatedAt > PRESENCE_TTL_MS) return [];
              return [{
                sessionId: user.sessionId,
                name: user.name,
                action: user.action,
                updatedAt,
              }];
            }));
        },
        () => {
          firebasePresenceFailedRef.current = true;
        },
      );
    }).catch(() => {
      firebasePresenceFailedRef.current = true;
    });
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [isRealtimeActive, presenceName]);

  useEffect(() => {
    if (!presenceName || !isRealtimeActive) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setPresenceUsers((users) => users.filter((user) => now - user.updatedAt <= PRESENCE_TTL_MS));
    }, 5000);
    return () => window.clearInterval(timer);
  }, [isRealtimeActive, presenceName]);

  useEffect(() => {
    if (!presenceName || !isRealtimeActive) return;
    let stopped = false;
    let unsubscribe: () => void = () => undefined;
    void import("@/lib/firebase-sync").then((firebase) => {
      if (stopped) return;
      unsubscribe = firebase.listenNotifications((remoteItems, initial) => {
        if (stopped) return;
        const incoming = remoteItems.map((item) => ({
          id: item.id,
          kind: item.kind,
          day: item.day,
          trans: item.trans,
          count: item.count,
          sku: item.sku,
          mueble: item.mueble,
          venta: item.venta,
            createdAt: item.createdAt,
            read: item.read,
            originSessionId: item.originSessionId,
          } satisfies AppNotification));
        let fresh: AppNotification[] = [];
        setNotifications((current) => {
          const known = new Set(current.map((item) => item.id));
          fresh = incoming.filter((item) =>
            !known.has(item.id)
            && !dismissedNotificationIdsRef.current.has(item.id)
            && item.originSessionId !== presenceSession.current,
          );
          if (fresh.length === 0) return current;
          const next = [...fresh, ...current].slice(0, 100);
          writeNotifications(next);
          return next;
        });
        if (!initial && fresh.length > 0) {
          const first = fresh[0];
          setNotificationToast(first);
          if (notificationToastTimerRef.current !== null) window.clearTimeout(notificationToastTimerRef.current);
          notificationToastTimerRef.current = window.setTimeout(() => setNotificationToast(null), 5000);
        }
      }, (error) => {
        console.error("No se pudo escuchar las notificaciones de Firebase", error);
      });
    }).catch((error) => console.error("No se pudo iniciar el listener de notificaciones", error));
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [isRealtimeActive, presenceName]);

  function confirmPresenceName() {
    const clean = presenceInput.trim().replace(/\s+/g, " ").slice(0, 40);
    if (!clean) return;
    const now = Date.now();
    presenceExpiredRef.current = false;
    window.localStorage.setItem("pys-presence-name", clean);
    window.localStorage.setItem("pys-presence-name-day", dailyPresenceDay(new Date(now)));
    window.localStorage.setItem("pys-presence-name-at", String(now));
    window.sessionStorage.setItem("pys-presence-name", clean);
    lastUserActivityRef.current = now;
    setRealtimeActive(document.visibilityState === "visible");
    setPresenceName(clean);
    setPresenceInput(clean);
    setEditingPresence(false);
  }

  const showTransition = useCallback((label: string) => {
    if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current);
    setTransitionLabel(label);
  }, []);

  const finishTransition = useCallback(() => {
    if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current);
    transitionTimerRef.current = window.setTimeout(() => setTransitionLabel(null), 180);
  }, []);

  const refresh = useCallback(async (fresh = false) => {
    const gen = ++requestRef.current;
      const requestedDay = dayRef.current;
      const current = navRef.current;
      if (current === "ayuda") return;
      setMeta((value) => ({ ...value, pending: true }));
    try {
      const authToken = await getAuthorizedGoogleIdToken();
      if (current !== "tablero") {
        const loaded = await sheetFn({
          data: { sheet: current, day: current === "envios" || current === "armados" ? requestedDay : undefined, fresh, authToken },
        });
        if (gen !== requestRef.current) return;
        const nextPage = applyLiveStateOverlay(loaded.page, liveStatesByDayRef.current.get(loaded.page.day ?? ""));
        setMeta(loaded);
        setPage(nextPage);
        consumeNotifications(nextPage);
        writeCachedPage(nextPage);
        setLoadingPage(false);
        finishTransition();
        return;
      }
      const next = await summaryFn({ data: { fresh, wait: true, authToken } });
      if (gen !== requestRef.current) return;
      setMeta(next);
      setSummary(next.summary);
      writeCachedSummary(next);
      finishTransition();
    } catch {
      if (gen !== requestRef.current) return;
      setMeta((value) => ({
        ...value,
        pending: false,
        scriptError: "La conexión se cortó antes de recibir la hoja. Deslizá hacia abajo para reintentar.",
      }));
      setLoadingPage(false);
      finishTransition();
    }
  }, [consumeNotifications, finishTransition, sheetFn, summaryFn]);

  useEffect(() => {
    let startY: number | null = null;
    let startX = 0;
    let tracking = false;
    const atTop = () => (document.scrollingElement?.scrollTop ?? window.scrollY) <= 0;

    const onTouchStart = (event: TouchEvent) => {
      tracking = false;
      startY = null;
      if (event.touches.length !== 1 || !atTop() || navRef.current === "ayuda" || pullRefreshBusyRef.current) return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, select, textarea, [contenteditable='true'], [role='dialog']")) return;
      startY = event.touches[0].clientY;
      startX = event.touches[0].clientX;
      tracking = true;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!tracking || startY === null) return;
      if (event.touches.length !== 1 || !atTop()) {
        tracking = false;
        return;
      }
      const touch = event.touches[0];
      const deltaY = touch.clientY - startY;
      const deltaX = touch.clientX - startX;
      if (deltaY <= 0 || Math.abs(deltaX) > Math.max(12, deltaY)) {
        tracking = false;
        return;
      }
      if (deltaY > 8) event.preventDefault();
      if (deltaY < 76 || pullRefreshBusyRef.current) return;

      tracking = false;
      pullRefreshBusyRef.current = true;
      setSyncing(true);
      void refresh(true).finally(() => {
        pullRefreshBusyRef.current = false;
        setSyncing(false);
      });
    };

    const onTouchEnd = () => {
      tracking = false;
      startY = null;
    };

    document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
    document.addEventListener("touchmove", onTouchMove, { passive: false, capture: true });
    document.addEventListener("touchend", onTouchEnd, { passive: true, capture: true });
    document.addEventListener("touchcancel", onTouchEnd, { passive: true, capture: true });
    return () => {
      document.removeEventListener("touchstart", onTouchStart, true);
      document.removeEventListener("touchmove", onTouchMove, true);
      document.removeEventListener("touchend", onTouchEnd, true);
      document.removeEventListener("touchcancel", onTouchEnd, true);
    };
  }, [refresh]);

  useEffect(() => () => {
    if (transitionTimerRef.current !== null) window.clearTimeout(transitionTimerRef.current);
    if (notificationToastTimerRef.current !== null) window.clearTimeout(notificationToastTimerRef.current);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const pendingRef = useRef(meta.pending);
  pendingRef.current = meta.pending;
  const syncVersionRef = useRef(meta.syncVersion);
  syncVersionRef.current = meta.syncVersion;

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        setRealtimeActive(false);
        return;
      }
      if (presenceExpiredRef.current) {
        setRealtimeActive(false);
        return;
      }
      const now = Date.now();
      if (presenceName && now - lastUserActivityRef.current >= USER_INACTIVITY_TIMEOUT_MS) {
        expirePresence();
        return;
      }
      if (presenceName) {
        lastUserActivityRef.current = now;
        window.localStorage.setItem("pys-presence-name-at", String(now));
      }
      setRealtimeActive(true);
      if (presenceName) void refresh(false);
    };
    document.addEventListener("visibilitychange", onVisibility);
    if (document.visibilityState === "hidden") setRealtimeActive(false);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [expirePresence, presenceName, refresh, setRealtimeActive]);

  useEffect(() => {
    if (!isRealtimeActive || !presenceName) return;
    let stopped = false;
    let polling = false;
    let timer: number | null = null;
    const schedule = (delay: number) => {
      if (stopped || !isRealtimeActiveRef.current || document.visibilityState === "hidden") return;
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => void poll(), delay);
    };
    const poll = async () => {
      if (stopped || !isRealtimeActiveRef.current || polling || document.visibilityState === "hidden") return;
      polling = true;
      try {
        const authToken = await getAuthorizedGoogleIdToken();
        const result = await catchFn({ data: { since: syncVersionRef.current, authToken } });
        if (stopped) return;
        if (result.events?.length) consumeArmadoEvents(result.events);
        if (result.version) {
          syncVersionRef.current = result.version;
          setMeta((value) => ({ ...value, syncVersion: result.version }));
        }
        if (result.changed && document.visibilityState === "visible") {
          const currentDay = dayRef.current;
          const affectsVisiblePage = result.events?.some((event) =>
            navRef.current !== "envios" || !event.day || event.day === currentDay,
          ) ?? false;
          if (affectsVisiblePage) await refresh(true);
        }
      } catch {
        // El próximo sondeo reintentará los fallos transitorios sin generar un bucle rápido.
      } finally {
        polling = false;
        schedule(10_000);
      }
    };
    schedule(1500);
    return () => {
      stopped = true;
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [catchFn, consumeArmadoEvents, isRealtimeActive, presenceName, refresh]);

  useEffect(() => {
    if (!presenceName || !isRealtimeActive) return;
    let stopped = false;
    let unsubscribe: () => void = () => undefined;
    const liveDay = day ?? page?.day ?? "";
    if (!liveDay) return;
    void import("@/lib/firebase-sync").then((firebase) => {
      if (stopped) return;
      unsubscribe = firebase.listenLiveStates(liveDay, (states) => {
        if (stopped) return;
        const visible = states.filter((state) => {
          if (state.day !== liveDay) return false;
          if (state.originSessionId === presenceSession.current && state.color === "cancelado") {
            notificationOriginsRef.current.set(state.rowKey, presenceSession.current);
            notificationOriginsRef.current.set(notificationEventId("cancelado", state as unknown as Envio), presenceSession.current);
          }
          return true;
        });
        const byRowKey = new Map(visible.map((state) => [state.rowKey, state]));
        liveStatesByDayRef.current.set(liveDay, byRowKey);
        if (visible.some((state) => state.status === "fallido")) {
          void refresh(true);
        }
        if (navRef.current !== "envios") return;
        setPage((current) => {
          if (!current || current.sheet !== "envios" || current.day !== liveDay || navRef.current !== "envios") return current;
          return applyLiveStateOverlay(current, byRowKey);
        });
      }, (error) => {
        console.error("No se pudo escuchar lmpm_live_state en Firebase", error);
      });
    }).catch((error) => console.error("No se pudo iniciar lmpm_live_state", error));
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [day, isRealtimeActive, page?.day, presenceName, refresh]);

  useRefetchWhenConnectorReady(meta.pending, refresh);

  useEffect(() => {
    const saved = window.localStorage.getItem("pys-modo");
    if (saved === "oficina" || saved === "deposito") setMode(saved);
  }, []);

  useEffect(() => {
    if (nav === "tablero") {
      if (pageRef.current) void refresh(false);
      return;
    }
    if (nav === "ayuda") {
      setLoadingPage(false);
      setTransitionLabel(null);
      return;
    }
    const gen = ++requestRef.current;
    let cancel = false;
    const requestedDay = nav === "envios" || nav === "armados" ? day : undefined;
    // Envíos es la operación crítica: no mostramos una copia local antigua como
    // si fuera el estado confirmado de Google Sheets. Las demás pestañas pueden
    // seguir usando caché para una navegación rápida.
    const cached = nav === "envios" ? null : readCachedPage(nav, requestedDay);
    if (cached) {
      setPage(applyLiveStateOverlay(cached, liveStatesByDayRef.current.get(cached.day ?? "")));
      setLoadingPage(false);
    } else if (nav === "envios" && pageRef.current?.day !== day) {
      setPage(null);
      setLoadingPage(true);
    } else if (pageRef.current?.sheet !== nav) {
      setPage(null);
      setLoadingPage(true);
    }
    if (cached) setTransitionLabel(null);
    else showTransition(nav === "envios" ? "Actualizando envíos…" : "Actualizando listado…");
    void getAuthorizedGoogleIdToken().then((authToken) => sheetFn({ data: { sheet: nav, day: requestedDay, authToken } })).then((loaded) => {
      if (cancel || gen !== requestRef.current) return;
      const nextPage = applyLiveStateOverlay(loaded.page, liveStatesByDayRef.current.get(loaded.page.day ?? ""));
      setMeta(loaded);
      setPage(nextPage);
      consumeNotifications(nextPage);
      writeCachedPage(nextPage);
      setLoadingPage(false);
      finishTransition();
    }).catch(() => {
      if (cancel || gen !== requestRef.current) return;
      setMeta((value) => ({ ...value, pending: false, scriptError: "No se pudo cargar este día. Tocá el día nuevamente para reintentar." }));
      setLoadingPage(false);
      finishTransition();
    });
    return () => {
      cancel = true;
    };
  }, [consumeNotifications, day, finishTransition, nav, refresh, sheetFn, showTransition]);

  function openNav(next: NavId) {
    setNav(next);
    setMenuOpen(false);
    setQuery("");
    setFacet("todos");
    setOnly(next === "stock" || next === "devoluciones" || next === "armados");
    setLimit(next === "envios" ? 80 : 40);
    if (next !== nav || (next !== "envios" && next !== "armados")) setDay(undefined);
  }

  function changeMode(next: Mode) {
    setMode(next);
    window.localStorage.setItem("pys-modo", next);
  }

  const ordered = useMemo(() => {
    const first = NAV.filter((item) => item.group === mode);
    const second = NAV.filter((item) => item.group !== mode);
    return [...first, ...second];
  }, [mode]);

  const activeName = nav === "tablero" ? "Tablero" : nav === "ayuda" ? "Guía de ayuda" : (NAV.find((item) => item.id === nav)?.name ?? "");

  return (
    <div className="min-h-screen overscroll-y-contain bg-paper text-ink">
      {!presenceName || editingPresence ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-paper/95 p-4">
          <form className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 shadow-lg" onSubmit={(event) => { event.preventDefault(); confirmPresenceName(); }}>
            <p className="text-lg font-bold">{presenceName ? "Cambiar nombre" : "Identificá tu sesión"}</p>
            <p className="mt-1 text-sm text-muted">El nombre se conserva en este dispositivo y permite mostrar quién está usando la app.</p>
            <input autoFocus value={presenceInput} onChange={(event) => setPresenceInput(event.target.value)} placeholder="Nombre" className="mt-4 min-h-11 w-full rounded-xl border border-line bg-paper px-3 outline-none" maxLength={40} />
            <button type="submit" className="mt-3 min-h-11 w-full rounded-xl bg-deposito font-bold text-paper">Ingresar</button>
            {presenceName ? <button type="button" className="mt-2 min-h-11 w-full rounded-xl border border-line font-bold" onClick={() => setEditingPresence(false)}>Cancelar</button> : null}
          </form>
        </div>
      ) : null}
      <div className="mx-auto flex max-w-6xl">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-card p-4 md:flex">
          <Brand />
          <ModeSwitch mode={mode} onChange={changeMode} />
          <NavList current={nav} items={ordered} counts={summary.counts} onOpen={openNav} />
        </aside>
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-deposito/30 bg-deposito/50 px-4 py-3 backdrop-blur-lg">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                className="inline-flex size-10 items-center justify-center rounded-xl border border-line/80 bg-card/95 md:hidden"
                onClick={() => setMenuOpen(true)}
                aria-label="Abrir hojas"
              >
                <Menu className="size-5" />
              </button>
              <div className="hidden min-w-0 flex-1 md:block">
                <p className="truncate text-xs font-bold tracking-wide text-muted uppercase">
                  {mode === "deposito" ? "Depósito" : "Oficina"}
                </p>
                <h1 className="truncate text-xl font-bold">{activeName}</h1>
              </div>
              <div className="relative flex items-center gap-1 sm:gap-2">
                {nav === "envios" ? <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    setRecentHistoryOpen((value) => !value);
                  }}
                  className={`inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-xl border border-line/80 bg-card/95 px-2 text-sm font-bold sm:min-h-11 sm:px-3 ${recentHistoryOpen ? "!border-deposito !bg-deposito-soft text-deposito" : ""}`}
                  aria-label="Historial de cambios de estado"
                  aria-expanded={recentHistoryOpen}
                >
                  <History className="size-5" aria-hidden="true" />
                  <span className="hidden sm:inline">Historial</span>
                </button> : null}
                {nav === "envios" ? <button
                  type="button"
                  onClick={() => sheetSyncActionRef.current?.()}
                  disabled={!canSyncSheets}
                  className={`relative inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-xl border px-2 text-sm font-bold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink sm:min-h-11 ${sheetSyncTone} disabled:cursor-not-allowed`}
                  aria-label={sheetSyncLabel}
                  title={sheetSyncLabel}
                  aria-busy={Boolean(sheetSyncStatus?.syncing)}
                >
                  <span className="relative inline-flex">
                    <FileSpreadsheet className="size-5" aria-hidden="true" />
                    <RefreshCw className={`absolute -bottom-1 -right-1 size-3 rounded-full bg-card p-[1px] ${sheetSyncStatus?.syncing ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
                  </span>
                  <span className="hidden lg:inline">Sheets</span>
                  {sheetSyncStatus && (sheetSyncStatus.pendingCount > 0 || sheetSyncStatus.conflictCount > 0) ? <span className="absolute -right-1 -top-1 min-w-5 rounded-full border border-line bg-card px-1 text-center text-xs font-bold text-ink">{sheetSyncStatus.pendingCount > 0 ? (sheetSyncStatus.pendingCount > 99 ? "99+" : sheetSyncStatus.pendingCount) : "!"}</span> : null}
                </button> : null}
                <button
                  type="button"
                  ref={notificationButtonRef}
                  onClick={() => {
                    setRecentHistoryOpen(false);
                    setNotificationsOpen((value) => !value);
                  }}
                  className="relative inline-flex size-10 items-center justify-center rounded-xl border border-line/80 bg-card/95 sm:size-11"
                  aria-label={`Notificaciones: ${pendingNotificationCount} pendientes y ${deferredNotificationCount} guardadas para después`}
                  aria-expanded={notificationsOpen}
                >
                  <Bell className="size-5" />
                  {notifications.length > 0 ? <span className={`absolute -right-1 -top-1 min-w-5 rounded-full px-1 text-center text-xs font-bold ${pendingNotificationCount > 0 ? "bg-red-600 text-white" : "bg-amber-300 text-ink"}`}>{notifications.length > 99 ? "99+" : notifications.length}</span> : null}
                </button>
                <button type="button" onClick={onSignOut} className="inline-flex size-10 items-center justify-center rounded-xl border border-line/80 bg-card/95 sm:size-11" aria-label="Cerrar sesión de Google" title={googleIdentity.email}>
                  <LogOut className="size-4" aria-hidden="true" />
                </button>
              </div>
              {nav !== "ayuda" ? <a
                href={meta.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-10 min-w-10 items-center justify-center gap-1 rounded-xl bg-deposito px-2 text-sm font-bold text-paper sm:min-h-11 sm:px-3"
              >
                <span className="hidden sm:inline">Ver hoja</span>
                <ExternalLink className="size-4" aria-hidden="true" />
              </a> : null}
            </div>
            <div className="mt-2 flex min-h-5 items-center justify-between gap-3">
              <ScriptStatusLights status={scriptTaskCount > 0 || syncing || loadingPage || meta.pending ? "updating" : meta.live && meta.script && !meta.scriptError ? "live" : "disconnected"} />
              {stamp(meta.updatedAt) ? <span className="text-xs text-muted">Actualizado {stamp(meta.updatedAt)}</span> : null}
            </div>
          </header>
          {notificationsOpen ? <NotificationPanel items={notifications} snoozedIds={snoozedNotificationIds} panelRef={notificationPanelRef} onSnooze={(id) => setSnoozedNotificationIds(snoozeNotification(id))} onRestore={(id) => setSnoozedNotificationIds(restoreSnoozedNotification(id))} onDelete={(id) => {
            dismissedNotificationIdsRef.current.add(id);
            setSnoozedNotificationIds(restoreSnoozedNotification(id));
            dismissNotification(id);
            setNotifications((current) => {
              const next = current.filter((item) => item.id !== id);
              writeNotifications(next);
              return next;
            });
          }} /> : null}
          {notificationToast ? <NotificationToast item={notificationToast} /> : null}
          {meta.scriptError ? <p className="px-4 pt-3 text-sm text-alert">{meta.scriptError}</p> : null}
          {meta.loginUrl ? (
            <div className="px-4 pt-4">
              <button
                type="button"
                className="min-h-11 rounded-xl bg-ink px-4 font-bold text-paper"
                onClick={() =>
                  redirectToLoginIfRequired({
                    ok: false,
                    data: null,
                    loginRequired: true,
                    loginUrl: meta.loginUrl,
                  })
                }
              >
                Continuar con Grok
              </button>
            </div>
          ) : null}
          <main className="px-4 py-4">
            {nav === "ayuda" ? (
              <HelpGuide onOpen={openNav} />
            ) : nav === "tablero" ? (
              <Tablero
                summary={summary}
                mode={mode}
                onOpen={openNav}
              />
            ) : loadingPage && (!page || page.sheet !== nav) ? (
              <p className="text-sm text-muted">Cargando este listado…</p>
            ) : page && page.sheet === nav ? (
              <div className="relative">
                {transitionLabel ? (
                  <div className="pointer-events-auto fixed inset-0 z-40 flex items-start justify-center bg-paper/35 pt-28 backdrop-blur-[1px]" aria-live="polite" role="status">
                    <div className="inline-flex items-center gap-2 rounded-full border border-deposito/30 bg-card/95 px-4 py-2 text-sm font-bold text-deposito shadow-md backdrop-blur">
                      <RefreshCw className="size-4 animate-spin" aria-hidden="true" />
                      {transitionLabel}
                    </div>
                  </div>
                ) : null}
                <div className={`relative transition-opacity duration-200 ${recentHistoryOpen ? "z-50" : ""} ${transitionLabel ? "opacity-55" : "opacity-100"}`}>
                  <SheetBody
                    page={page}
                    query={query}
                    facet={facet}
                    only={only}
                    limit={limit}
                    onQuery={setQuery}
                    onFacet={(value) => {
                      showTransition(page.sheet === "envios" ? "Actualizando transporte…" : "Actualizando filtro…");
                      if (page.sheet === "envios") recordActivity(value === "todos" ? "viendo todos los transportes" : `viendo transporte ${value.split(" · ")[0]}`);
                      setFacet(value);
                      window.setTimeout(finishTransition, 180);
                    }}
                    onOnly={setOnly}
                    onMore={() => setLimit((value) => value + 40)}
                    onDay={(next) => {
                      showTransition("Actualizando día…");
                      setDay(next);
                      setFacet("todos");
                      setLimit(40);
                    }}
                    selectedDay={day}
                    onRefresh={(fresh) => void refresh(Boolean(fresh))}
                    onScriptTaskChange={onScriptTaskChange}
                    onActivity={recordActivity}
                    recentHistoryOpen={recentHistoryOpen}
                    onRecentHistoryOpenChange={setRecentHistoryOpen}
                    actorEmail={googleIdentity.email}
                    onSyncStatusChange={setSheetSyncStatus}
                    registerSyncAction={registerSheetSyncAction}
                  />
                </div>
              </div>
            ) : null}
          </main>
        </div>
      </div>
      {menuOpen ? (
        <div className="fixed inset-0 z-30 bg-ink/40 md:hidden" onClick={() => setMenuOpen(false)}>
          <div
            className="flex h-full w-72 flex-col gap-4 overflow-y-auto bg-card p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <Brand />
              <button type="button" className="inline-flex size-11 items-center justify-center" onClick={() => setMenuOpen(false)} aria-label="Cerrar">
                <X className="size-5" />
              </button>
            </div>
            <ModeSwitch mode={mode} onChange={changeMode} />
            <NavList current={nav} items={ordered} counts={summary.counts} onOpen={openNav} />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ScriptStatusLights({ status }: { status: "disconnected" | "updating" | "live" }) {
  const names = { disconnected: "desconectado de Apps Script", updating: "actualizando Apps Script", live: "Apps Script en vivo" };
  const colors = { disconnected: "bg-alert", updating: "bg-yellow-400", live: "bg-emerald-600" };
  return <div role="img" aria-label={names[status]} className="inline-flex items-center gap-1.5">
    {(["disconnected", "updating", "live"] as const).map((light) => <span key={light} className={`size-3 rounded-full border border-ink/15 ${light === status ? `${colors[light]} ${light === "updating" ? "animate-pulse motion-reduce:animate-none" : ""}` : "bg-line"}`} />)}
  </div>;
}

function notificationText(item: AppNotification) {
  const when = notificationDayLabel(item.day);
  if (item.kind === "armado") {
    const product = [item.sku && `SKU ${item.sku}`, item.mueble].filter(Boolean).join(" · ") || "mueble nuevo";
    return `Nuevo mueble para armar: ${product}${item.venta ? ` · Venta ${item.venta}` : ""} · despacho ${when}.`;
  }
  if (item.kind === "cancelado") {
    const product = [item.sku, item.mueble].filter(Boolean).join(" — ") || "mueble sin descripción";
    return `Cancelado: ${product}. Transporte ${item.trans || "sin transporte"} · ${when}.`;
  }
  const noun = item.count === 1 ? "pedido nuevo" : "pedidos nuevos";
  return `Se cargaron ${item.count} ${noun} para ${item.trans || "sin transporte"} · ${when}.`;
}

function NotificationPanel({ items, snoozedIds, onDelete, onSnooze, onRestore, panelRef }: { items: AppNotification[]; snoozedIds: Set<string>; onDelete: (id: string) => void; onSnooze: (id: string) => void; onRestore: (id: string) => void; panelRef: RefObject<HTMLDivElement | null> }) {
  const pending = items.filter((item) => !snoozedIds.has(item.id));
  const deferred = items.filter((item) => snoozedIds.has(item.id));
  return (
    <div ref={panelRef} className="fixed left-2 right-2 top-20 z-[60] max-h-[calc(100vh-6rem)] overflow-y-auto rounded-2xl border border-line bg-card p-2 shadow-xl sm:left-auto sm:right-4 sm:top-24 sm:w-[22rem]">
      <div className="flex items-center justify-between gap-2 px-2 py-1">
        <p className="font-bold">Notificaciones</p>
        {pending.length ? <span className="rounded-full bg-deposito-soft px-2 py-0.5 text-xs font-bold text-deposito">{pending.length} nueva(s)</span> : null}
      </div>
      {pending.length ? <div className="flex max-h-80 flex-col gap-2 overflow-y-auto p-1">
        {pending.map((item) => <NotificationCard key={item.id} item={item} deferred={false} onDelete={onDelete} onSnooze={onSnooze} onRestore={onRestore} />)}
      </div> : <p className="px-2 py-3 text-center text-sm text-muted">{items.length ? "No hay notificaciones pendientes." : "No hay notificaciones."}</p>}
      {deferred.length ? <details className="mt-2 rounded-xl border border-line bg-paper/70">
        <summary className="cursor-pointer px-3 py-2 text-sm font-bold">Guardadas para ver después ({deferred.length})</summary>
        <div className="flex max-h-80 flex-col gap-2 overflow-y-auto p-2 pt-0">
          {deferred.map((item) => <NotificationCard key={item.id} item={item} deferred onDelete={onDelete} onSnooze={onSnooze} onRestore={onRestore} />)}
        </div>
      </details> : null}
    </div>
  );
}

function NotificationCard({ item, deferred, onDelete, onSnooze, onRestore }: { item: AppNotification; deferred: boolean; onDelete: (id: string) => void; onSnooze: (id: string) => void; onRestore: (id: string) => void }) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const color = item.kind === "armado" ? "bg-yellow-300 text-ink" : item.kind === "cancelado" ? "bg-red-600 text-white" : "bg-deposito text-white";
  const actionBg = item.kind === "armado" ? "bg-white/70 text-ink" : "bg-white/20 text-white";
  function end(dx: number) {
    start.current = null;
    setOffset(0);
    if (dx <= -72 && !deferred) onSnooze(item.id);
    else if (dx >= 72) onDelete(item.id);
  }
  return <div className="relative overflow-hidden rounded-xl" style={{ touchAction: "pan-y" }} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" || (event.target instanceof Element && event.target.closest("button"))) return;
    start.current = { x: event.clientX, y: event.clientY };
  }} onPointerMove={(event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const dx = event.clientX - start.current.x;
    const dy = event.clientY - start.current.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) { start.current = null; return; }
    if (Math.abs(dx) > 8) { event.preventDefault(); setOffset(Math.max(-110, Math.min(110, dx))); }
  }} onPointerUp={(event: ReactPointerEvent<HTMLDivElement>) => { if (start.current) end(event.clientX - start.current.x); }} onPointerCancel={() => { start.current = null; setOffset(0); }}>
    <div className="absolute inset-y-0 left-0 flex w-28 items-center gap-1 rounded-l-xl bg-red-700 pl-2 text-xs font-bold text-white" aria-hidden="true"><X className="size-4 shrink-0" />Eliminar</div>
    <div className="absolute inset-y-0 right-0 flex w-32 items-center justify-end gap-1 rounded-r-xl bg-amber-300 pr-2 text-xs font-bold text-ink" aria-hidden="true">{deferred ? "Ya guardada" : "Ver después"}<Clock className="size-4 shrink-0" /></div>
    <article className={`relative flex min-h-16 items-center gap-2 rounded-xl px-3 py-2 text-sm font-bold ${color}`} style={{ transform: `translateX(${offset}px)`, transition: offset ? "none" : "transform 160ms ease-out" }}>
      <p className="min-w-0 flex-1">{notificationText(item)}</p>
      <button type="button" onClick={() => (deferred ? onRestore : onSnooze)(item.id)} className={`grid size-10 shrink-0 place-items-center rounded-lg ${actionBg}`} aria-label={deferred ? "Volver a notificaciones pendientes" : "Guardar notificación para después"} title={deferred ? "Volver a pendientes" : "Guardar para después"}>{deferred ? <RotateCcw className="size-5" /> : <Clock className="size-5" />}</button>
      <button type="button" onClick={() => onDelete(item.id)} className={`grid size-10 shrink-0 place-items-center rounded-lg ${actionBg}`} aria-label="Eliminar notificación" title="Eliminar"><X className="size-5" /></button>
    </article>
  </div>;
}

function NotificationToast({ item }: { item: AppNotification }) {
  return (
    <div
      className={`pointer-events-none fixed left-2 right-2 top-20 z-[60] mx-auto w-auto max-w-xl rounded-xl px-4 py-3 text-center text-sm font-bold shadow-lg sm:left-4 sm:right-4 sm:top-24 ${item.kind === "armado" ? "bg-yellow-300 text-ink" : item.kind === "cancelado" ? "bg-red-600 text-white" : "bg-deposito text-white"}`}
      role="status"
      aria-live="polite"
    >
      {notificationText(item)}
    </div>
  );
}

function Brand() {
  return (
    <div>
      <p className="text-lg font-bold leading-tight">PRECIOS Y STOCK</p>
      <p className="text-sm text-muted">La misma hoja, más clara</p>
    </div>
  );
}

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  return (
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-paper p-1">
      {(["deposito", "oficina"] as const).map((item) => (
        <button
          key={item}
          type="button"
          onClick={() => onChange(item)}
          className={`min-h-11 rounded-lg text-sm font-bold ${mode === item ? "bg-deposito text-paper" : "text-muted"}`}
        >
          {item === "deposito" ? "Depósito" : "Oficina"}
        </button>
      ))}
    </div>
  );
}

function NavList({
  current,
  items,
  counts,
  onOpen,
}: {
  current: NavId;
  items: typeof NAV;
  counts: SummaryResult["summary"]["counts"];
  onOpen: (id: NavId) => void;
}) {
  let lastGroup: Mode | "" = "";
  return (
    <nav className="flex flex-col gap-1">
      <button
        type="button"
        onClick={() => onOpen("tablero")}
        className={`flex min-h-11 items-center gap-2 rounded-xl px-3 text-left text-sm font-bold ${current === "tablero" ? "bg-deposito text-paper" : "hover:bg-paper"}`}
      >
        <LayoutDashboard className="size-4 shrink-0" aria-hidden="true" />
        Tablero
      </button>
      {items.map((item) => {
        const showHead = item.group !== lastGroup;
        lastGroup = item.group;
        const Icon = ICONS[item.id];
        const badge =
          item.id === "envios"
            ? counts.enviosUltimoDia
            : item.id === "stock"
              ? counts.diferencias
              : item.id === "devoluciones"
                ? counts.abiertas
                : item.id === "armados"
                  ? counts.armadosPendientes
                  : undefined;
        return (
          <div key={item.id}>
            {showHead ? (
              <p className="px-3 pt-3 pb-1 text-xs font-bold tracking-wide text-muted uppercase">
                {item.group === "deposito" ? "Movimiento de depósito" : "Administrativo"}
              </p>
            ) : null}
            <button
              type="button"
              onClick={() => onOpen(item.id)}
              className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-bold ${current === item.id ? "bg-deposito text-paper" : "hover:bg-paper"}`}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 leading-tight">{item.name}</span>
              {badge != null ? <span className={current === item.id ? "text-paper" : "text-oficina"}>{badge}</span> : null}
            </button>
            {item.hidden ? <p className="px-3 text-xs text-muted">Oculta en la hoja</p> : null}
          </div>
        );
      })}
      <div className="mt-3 border-t border-line pt-3">
        <button
          type="button"
          onClick={() => onOpen("ayuda")}
          className={`flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-sm font-bold ${current === "ayuda" ? "bg-deposito text-paper" : "hover:bg-paper"}`}
        >
          <BookOpen className="size-4 shrink-0" aria-hidden="true" />
          Guía de ayuda
        </button>
      </div>
    </nav>
  );
}

function HelpGuide({ onOpen }: { onOpen: (id: NavId) => void }) {
  return (
    <article className="mx-auto flex max-w-4xl flex-col gap-5 rounded-3xl border border-line bg-card p-4 shadow-sm sm:p-7">
      <header className="overflow-hidden rounded-2xl bg-deposito p-5 text-paper sm:p-7">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-white/75">LMPM · ayuda rápida</p>
        <h2 className="mt-2 text-2xl font-bold sm:text-3xl">Guía simple para usar la app</h2>
        <p className="mt-2 max-w-2xl text-sm text-white/90 sm:text-base">Encontrá pedidos, marcá avances y consultá quién hizo los últimos cambios. Esta guía se abre aquí mismo y podés volver a ella cuando quieras.</p>
      </header>

      <section className="rounded-2xl border border-oficina/30 bg-oficina-soft p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold"><UserRound className="size-5" aria-hidden="true" /> 1. Tu nombre y la actividad</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
          <li>Al entrar, iniciá sesión con tu cuenta Google. El correo verificado identifica tus cambios; el nombre visible puede guardarse en este dispositivo durante el día.</li>
          <li>Al comenzar un nuevo día, la app vuelve a pedir el nombre.</li>
          <li>Después de 15 minutos sin actividad, dejás de aparecer como activo y se pausa la sincronización en vivo. Cuando volvés a usar la app, se reactiva sin pedirte el nombre otra vez.</li>
        </ul>
      </section>

      <section className="rounded-2xl border border-deposito/20 bg-deposito-soft p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold"><Truck className="size-5" aria-hidden="true" /> 2. Envíos Interior</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
          <li>Elegí un día en la franja. Usá las flechas para ir a días y semanas anteriores o siguientes.</li>
          <li>Buscá por cliente, mueble o número; también podés filtrar por transporte o por estado.</li>
          <li>Tocá un pedido para abrir las opciones. Elegí la marca de estado, activá o quitá el etiquetado, o usá “REESTABLECER” para borrar la marca.</li>
          <li>El número de bultos aparece en cada pedido. En la lista de un transporte, el tilde permite marcar el despacho.</li>
          <li>Para ver autoría, mantené apretado un pedido por un segundo. En computadora también podés hacer clic derecho.</li>
        </ol>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          <HelpColor color="bg-swatch-incompleto" label="Azul: incompleto en el pallet" />
          <HelpColor color="bg-swatch-completo" label="Fucsia: completo en el pallet" />
          <HelpColor color="bg-swatch-separado" label="Verde: separado" />
          <HelpColor color="bg-swatch-bajar" label="Amarillo: hay que bajar" />
          <HelpColor color="bg-swatch-control1" label="Naranja: primer control" />
          <HelpColor color="bg-swatch-control2" label="Celeste: segundo control" />
          <HelpColor color="bg-swatch-cancelado" label="Rojo: cancelado" />
        </div>
        <div className="mt-4 rounded-xl border border-white/70 bg-white/80 p-3 text-sm leading-relaxed">
          <p className="font-bold">Sobre el informe de cambios</p>
          <p className="mt-1">El informe separa quién cambió el estado y quién etiquetó usando el correo de la cuenta Google autenticada. Los cambios antiguos pueden seguir mostrando el nombre que se ingresó antes de esta actualización.</p>
        </div>
      </section>

      <section className="rounded-2xl border border-armado/40 bg-armado/15 p-4 sm:p-5">
        <h3 className="flex items-center gap-2 text-lg font-bold"><Hammer className="size-5" aria-hidden="true" /> 3. Muebles Armados</h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-relaxed">
          <li>Elegí la fecha en la franja y usá las flechas para moverte entre fechas cargadas.</li>
          <li>“Desarmados” incluye también los muebles “En proceso”. Usá los botones para filtrar todos, armados, desarmados o separados.</li>
          <li>El orden es: primero marcá “Separado: Sí”; después podés elegir “En proceso” o “Armado”. Si está en proceso o armado, el dato de separado queda bloqueado para evitar pasos fuera de orden.</li>
        </ol>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <HelpColor color="border border-line bg-white" label="Blanco: desarmado" />
          <HelpColor color="bg-en-proceso" label="Amarillo: en proceso" />
          <HelpColor color="bg-armado" label="Verde: armado" />
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-line bg-paper p-4">
          <h3 className="font-bold">¿No ves un cambio?</h3>
          <p className="mt-1 text-sm leading-relaxed">Revisá la conexión y tocá el botón de actualizar (la flecha circular). Si aparece un aviso de error, comprobá el pedido en la hoja antes de repetir el cambio.</p>
        </div>
        <div className="rounded-2xl border border-line bg-paper p-4">
          <h3 className="font-bold">Un consejo</h3>
          <p className="mt-1 text-sm leading-relaxed">Cada persona debe usar su propia cuenta Google. No compartan una misma sesión si necesitan distinguir quién hizo cada cambio.</p>
        </div>
      </section>

      <footer className="flex flex-wrap gap-2 border-t border-line pt-4">
        <button type="button" onClick={() => onOpen("envios")} className="min-h-11 rounded-xl bg-deposito px-4 text-sm font-bold text-paper">Ir a Envíos Interior</button>
        <button type="button" onClick={() => onOpen("armados")} className="min-h-11 rounded-xl border border-line bg-card px-4 text-sm font-bold">Ir a Muebles Armados</button>
      </footer>
    </article>
  );
}

function HelpColor({ color, label }: { color: string; label: string }) {
  return <div className="flex items-center gap-2 rounded-xl border border-line/70 bg-white/75 px-3 py-2 text-sm"><span className={`size-4 shrink-0 rounded-sm ${color}`} aria-hidden="true" /><span>{label}</span></div>;
}

function Tablero({
  summary,
  mode,
  onOpen,
}: {
  summary: SummaryResult["summary"];
  mode: Mode;
  onOpen: (id: NavId) => void;
}) {
  const cards =
    mode === "deposito"
      ? [
          { id: "envios" as const, label: "Envíos de hoy", value: summary.counts.enviosUltimoDia, hint: titleDay(summary.ultimoDia) },
          { id: "armados" as const, label: "Armados sin entregar", value: summary.counts.armadosPendientes, hint: `${summary.counts.armados} en la hoja` },
        ]
      : [
          { id: "precios" as const, label: "Precios cargados", value: summary.counts.precios, hint: "Lista local" },
        ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onOpen(card.id)}
            className="rounded-2xl border border-line bg-card p-4 text-left"
          >
            <p className="text-sm text-muted">{card.label}</p>
            <p className="text-4xl font-bold">{card.value}</p>
            <p className="text-sm text-muted">{card.hint}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

function Legend({ tone, title, text }: { tone: "deposito" | "oficina"; title: string; text: string }) {
  const klass = tone === "deposito" ? "border-deposito bg-deposito-soft" : "border-oficina bg-oficina-soft";
  return (
    <div className={`rounded-xl border-l-4 px-3 py-2 ${klass}`}>
      <p className="font-bold">{title}</p>
      <p className="text-sm text-ink">{text}</p>
    </div>
  );
}

function SheetBody(props: {
  page: SheetPayload;
  query: string;
  facet: string;
  only: boolean;
  limit: number;
  onQuery: (value: string) => void;
  onFacet: (value: string) => void;
  onOnly: (value: boolean) => void;
  onMore: () => void;
  onDay: (day: string) => void;
  onRefresh: (fresh?: boolean) => void;
  onScriptTaskChange: (delta: 1 | -1) => void;
  onActivity: (action: string) => void;
  selectedDay?: string;
  recentHistoryOpen: boolean;
  onRecentHistoryOpenChange: (open: boolean) => void;
  actorEmail: string;
  onSyncStatusChange: (status: EnviosSheetSyncStatus | null) => void;
  registerSyncAction: (action: (() => void) | null) => void;
}) {
  const { page } = props;
  if (page.sheet === "envios") {
    return (
      <EnviosBoard
        page={page}
        query={props.query}
        facet={props.facet}
        limit={props.limit}
        onQuery={props.onQuery}
        onFacet={props.onFacet}
        onMore={props.onMore}
        onDay={props.onDay}
        onRefresh={props.onRefresh}
        onScriptTaskChange={props.onScriptTaskChange}
        selectedDay={props.selectedDay}
        onActivity={props.onActivity}
        recentHistoryOpen={props.recentHistoryOpen}
        onRecentHistoryOpenChange={props.onRecentHistoryOpenChange}
        actorEmail={props.actorEmail}
        onSyncStatusChange={props.onSyncStatusChange}
        registerSyncAction={props.registerSyncAction}
      />
    );
  }
  if (page.sheet === "stock") return <StockView {...props} rows={page.rows as StockRow[]} />;
  if (page.sheet === "precios") return <PreciosView {...props} rows={page.rows as Precio[]} facets={page.facets ?? []} />;
  if (page.sheet === "devoluciones" || page.sheet === "historico" || page.sheet === "reclamar") {
    return <CasosView {...props} rows={page.rows as Caso[]} facets={page.facets ?? []} kind={page.sheet} />;
  }
  if (page.sheet === "armados") return (
    <ArmadosView
      rows={page.rows as Armado[]}
      days={page.days ?? []}
      query={props.query}
      limit={props.limit}
      onQuery={props.onQuery}
      onDay={props.onDay}
      onMore={props.onMore}
      onRefresh={props.onRefresh}
      selectedDay={props.selectedDay}
      currentDay={page.day}
      armadosSummary={page.armadosSummary}
    />
  );
  if (page.sheet === "flex") return <FlexView query={props.query} onQuery={props.onQuery} chazki={page.chazki ?? []} neez={page.neez ?? []} />;
  if (page.sheet === "reserva") return <ReservaView {...props} rows={page.rows as Reserva[]} />;
  return <ClavelesView note={page.note ?? ""} rows={page.rows as SkuItem[]} />;
}

function EnvioCard({ row }: { row: Envio }) {
  const pending = row.estado.toUpperCase() === "PENDIENTE" || row.estado.toUpperCase() === "SIN ESTADO";
  return (
    <article className={`rounded-2xl border border-line border-l-4 bg-card p-3 ${pending ? "border-l-deposito" : "border-l-oficina"}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-bold">{row.cliente || "Sin cliente"}</h3>
        <Pill tone={pending ? "deposito" : "oficina"}>{row.estado}</Pill>
      </div>
      <p className="mt-1 text-sm">{row.mueble}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Pill tone="oficina">{row.trans}</Pill>
        {row.grupo !== "General" ? <Pill tone="deposito">{row.grupo}</Pill> : null}
        {row.viaje ? <Pill tone="alerta">{row.viaje}</Pill> : null}
      </div>
      {row.venta ? <p className="mt-2 text-sm text-muted">Venta {row.venta}</p> : null}
    </article>
  );
}

function StockView({
  rows,
  query,
  only,
  limit,
  onQuery,
  onOnly,
  onMore,
}: {
  rows: StockRow[];
  query: string;
  only: boolean;
  limit: number;
  onQuery: (value: string) => void;
  onOnly: (value: boolean) => void;
  onMore: () => void;
}) {
  const filtered = rows.filter((row) => (only ? stockHasDiff(row) : true) && matches(query, [row.sku, row.articulo]));
  const shown = filtered.slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <SearchField value={query} onChange={onQuery} placeholder="SKU o nombre del mueble" />
      <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={only} onChange={(event) => onOnly(event.target.checked)} />
        Solo con diferencia
      </label>
      <p className="text-sm text-muted">{filtered.length} productos</p>
      {shown.map((row) => <StockCard key={row.sku || row.articulo} row={row} />)}
      {shown.length < filtered.length ? <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>Ver más</button> : null}
    </div>
  );
}

function StockCard({ row }: { row: StockRow }) {
  const diff = stockHasDiff(row);
  return (
    <article className={`rounded-2xl border border-line border-l-4 bg-card p-3 ${diff ? "border-l-alert" : "border-l-deposito"}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-sm font-bold text-muted">{row.sku}</p>
          <h3 className="font-bold">{row.articulo}</h3>
        </div>
        <Pill tone={diff ? "alerta" : "deposito"}>{diff ? `Dif. ${row.diferencia}` : "Coincide"}</Pill>
      </div>
      <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
        <Count label="Caja 1" value={row.caja1 || "—"} />
        <Count label="Caja 2" value={row.caja2 || "—"} />
        <Count label="Total" value={row.total || "—"} />
        <Count label="Ecom" value={row.ecom || "—"} />
      </dl>
    </article>
  );
}

function Count({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-paper px-1 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-bold">{value}</dd>
    </div>
  );
}

function PreciosView({
  rows,
  facets,
  query,
  facet,
  limit,
  onQuery,
  onFacet,
  onMore,
}: {
  rows: Precio[];
  facets: { id: string; label: string; count: number }[];
  query: string;
  facet: string;
  limit: number;
  onQuery: (value: string) => void;
  onFacet: (value: string) => void;
  onMore: () => void;
}) {
  const filtered = rows.filter((row) => (facet === "todos" || row.color === facet || (facet === "Sin color" && !row.color)) && matches(query, [row.sku, row.articulo, row.familia, row.color]));
  const shown = filtered.slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <SearchField value={query} onChange={onQuery} placeholder="Buscar mueble, color o SKU" />
      <Chips active={facet} onPick={onFacet} items={[{ id: "todos", label: "Todos" }, ...facets.slice(0, 12)]} />
      <p className="text-sm text-muted">{filtered.length} precios</p>
      {shown.map((row) => (
        <article key={`${row.sku}-${row.articulo}`} className="rounded-2xl border border-line border-l-4 border-l-oficina bg-card p-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-muted">{row.sku || "Sin SKU"}</p>
              <h3 className="font-bold">{row.familia || row.articulo}</h3>
            </div>
            <p className="shrink-0 text-lg font-bold">{row.pvp}</p>
          </div>
          {row.color ? <div className="mt-2"><Pill tone="deposito">{row.color}</Pill></div> : null}
        </article>
      ))}
      {shown.length < filtered.length ? <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>Ver más</button> : null}
    </div>
  );
}

function CasosView({
  rows,
  facets,
  kind,
  query,
  facet,
  only,
  limit,
  onQuery,
  onFacet,
  onOnly,
  onMore,
}: {
  rows: Caso[];
  facets: { id: string; label: string; count: number }[];
  kind: "devoluciones" | "historico" | "reclamar";
  query: string;
  facet: string;
  only: boolean;
  limit: number;
  onQuery: (value: string) => void;
  onFacet: (value: string) => void;
  onOnly: (value: boolean) => void;
  onMore: () => void;
}) {
  const filtered = rows.filter((row) => {
    if (kind !== "historico" && only && !isOpenCaso(row)) return false;
    if (facet !== "todos" && row.mes !== facet) return false;
    return matches(query, [row.cliente, row.sku, row.producto, row.pedido, row.volvio, row.seguimiento]);
  });
  const shown = filtered.slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <SearchField value={query} onChange={onQuery} placeholder="Cliente, SKU o pedido" />
      {facets.length > 0 ? <Chips active={facet} onPick={onFacet} items={[{ id: "todos", label: "Todos los meses" }, ...facets]} /> : null}
      {kind !== "historico" ? (
        <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
          <input type="checkbox" checked={only} onChange={(event) => onOnly(event.target.checked)} />
          Solo abiertos
        </label>
      ) : null}
      {shown.length === 0 ? <Empty text="No hay casos con ese filtro." /> : shown.map((row, index) => <CasoCard key={`${row.pedido}-${index}`} row={row} />)}
      {shown.length < filtered.length ? <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>Ver más</button> : null}
    </div>
  );
}

function CasoCard({ row }: { row: Caso }) {
  const lane = laneOf(row.volvio, row.seguimiento);
  const border = { deposito: "border-l-deposito", oficina: "border-l-oficina", alerta: "border-l-alert", cerrado: "border-l-line" }[lane];
  return (
    <article className={`rounded-2xl border border-line border-l-4 bg-card p-3 ${border}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-sm text-muted">{[row.mes, row.fecha].filter(Boolean).join(" · ")}</p>
          <h3 className="font-bold">{row.cliente || "Sin cliente"}</h3>
          <p className="text-sm">{row.producto}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {row.volvio ? <Pill tone={lane === "cerrado" ? "cerrado" : lane}>{row.volvio}</Pill> : null}
          {row.seguimiento ? <Pill tone={lane === "alerta" ? "alerta" : "oficina"}>{row.seguimiento}</Pill> : null}
        </div>
      </div>
      <p className="mt-2 text-sm text-muted">{[row.sku, row.logistica, row.pedido].filter(Boolean).join(" · ")}</p>
      {row.piezas ? <p className="mt-2 text-sm"><span className="font-bold">Piezas: </span>{row.piezas}</p> : null}
      {row.motivo ? <p className="mt-1 text-sm">{row.motivo}</p> : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {row.notaOficina ? <Note tone="oficina" title="Nota de oficina" text={row.notaOficina} /> : null}
        {row.notaDeposito ? <Note tone="deposito" title="Nota de depósito" text={row.notaDeposito} /> : null}
      </div>
    </article>
  );
}

function Note({ tone, title, text }: { tone: "oficina" | "deposito"; title: string; text: string }) {
  const klass = tone === "oficina" ? "bg-oficina-soft" : "bg-deposito-soft";
  return (
    <div className={`rounded-xl px-3 py-2 ${klass}`}>
      <p className="text-xs font-bold uppercase">{title}</p>
      <p className="text-sm">{text}</p>
    </div>
  );
}

function ArmadosView({
  rows,
  days,
  query,
  limit,
  onQuery,
  onDay,
  onMore,
  onRefresh,
  selectedDay,
  currentDay,
  armadosSummary,
}: {
  rows: Armado[];
  days: { id: string; label: string; count: number; dispatchCount?: number; unassembledCount?: number }[];
  query: string;
  limit: number;
  onQuery: (value: string) => void;
  onDay: (day: string) => void;
  onMore: () => void;
  onRefresh: (fresh?: boolean) => void;
  selectedDay?: string;
  currentDay?: string;
  armadosSummary?: { desarmadosSinEntregar: number };
}) {
  const update = useServerFn(updateArmado);
  const [statusFilter, setStatusFilter] = useState("todos");
  const [draft, setDraft] = useState<Record<string, { separado: string; estado: string }>>({});
  const [saving, setSaving] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const draftRef = useRef(draft);
  const revisionsRef = useRef(new Map<string, number>());
  const confirmedValuesRef = useRef(new Map<string, { separado: string; estado: string }>());
  const queuesRef = useRef(new Map<string, Promise<void>>());

  const keyOf = (row: Armado) => row.sheetRow ? `row:${row.sheetRow}` : `venta:${row.venta}|sku:${row.sku}|mueble:${row.mueble}`;
  const availableDates = useMemo(() => [...days].sort((a, b) => armadoFechaTimestamp(a.id) - armadoFechaTimestamp(b.id)), [days]);
  const chosen = selectedDay || currentDay || todayArmadoDay(availableDates.map((item) => item.id));
  const selectedIndex = availableDates.findIndex((item) => item.id === chosen);
  const previousDate = selectedIndex > 0 ? availableDates[selectedIndex - 1] : undefined;
  const followingDate = selectedIndex >= 0 ? availableDates[selectedIndex + 1] : undefined;
  const selectedFacet = availableDates.find((item) => item.id === chosen);
  const dispatchCount = selectedFacet?.dispatchCount ?? rows.filter((row) => !/^ENTREGADO$/i.test(row.entrega.trim())).length;
  const dayRailRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const selected = dayRailRef.current?.querySelector<HTMLElement>("[data-current='true']");
    selected?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [chosen]);

  useEffect(() => {
    const next = { ...draftRef.current };
    let changed = false;
    for (const row of rows) {
      const key = keyOf(row);
      const local = next[key];
      if (local && local.separado === row.separado && local.estado === row.estado) {
        delete next[key];
        changed = true;
      }
    }
    if (changed) {
      draftRef.current = next;
      setDraft(next);
    }
  }, [rows]);

  const viewed = rows.map((row) => ({ ...row, ...(draft[keyOf(row)] ?? {}) }));
  const effectiveState = (row: Pick<Armado, "separado" | "estado">) => {
    const separado = row.separado.trim().toLocaleUpperCase("es");
    const estado = row.estado.trim().toLocaleUpperCase("es");
    if (separado !== "SI") return "DESARMADO";
    if (!estado || estado === "DESARMADO") return "DESARMADO";
    return estado === "ARMADO" || estado === "EN PROCESO" ? estado : "";
  };
  const filtered = viewed.filter((row) => {
    const state = effectiveState(row);
    if (statusFilter === "armados" && state !== "ARMADO") return false;
    if (statusFilter === "desarmados" && state !== "DESARMADO") return false;
    if (statusFilter === "separados" && (row.separado.trim().toLocaleUpperCase("es") !== "SI" || state === "ARMADO")) return false;
    return matches(query, [row.venta, row.sku, row.mueble, state, row.entrega, row.separado, row.fecha]);
  });
  const shown = filtered.slice(0, limit);

  function goPrevious() {
    if (previousDate) onDay(previousDate.id);
  }
  function goFollowing() {
    if (followingDate) onDay(followingDate.id);
  }

  async function persist(row: Armado, patch: { separado?: string; estado?: string }) {
    const key = keyOf(row);
    const previous = draftRef.current[key] ?? { separado: row.separado, estado: row.estado };
    const next = {
      separado: patch.separado ?? (previous.separado.trim().toLocaleUpperCase("es") === "SI" ? "SI" : "NO"),
      estado: patch.separado === "NO" ? "" : patch.estado ?? previous.estado,
    };
    draftRef.current = { ...draftRef.current, [key]: next };
    setDraft(draftRef.current);
    const previousRevision = revisionsRef.current.get(key) ?? 0;
    const revision = Math.max(Date.now() * 1000, previousRevision + 1);
    revisionsRef.current.set(key, revision);
    if (!confirmedValuesRef.current.has(key)) {
      confirmedValuesRef.current.set(key, { separado: row.separado, estado: row.estado });
    }
    setSaving((current) => new Set(current).add(key));
    setNotice(null);
    const rollbackLatest = (message: string) => {
      if (revisionsRef.current.get(key) !== revision) return;
      const confirmed = confirmedValuesRef.current.get(key) ?? previous;
      draftRef.current = { ...draftRef.current, [key]: confirmed };
      setDraft(draftRef.current);
      setNotice(message);
      onRefresh(true);
    };
    const previousTask = queuesRef.current.get(key) ?? Promise.resolve();
    const task = previousTask.catch(() => undefined).then(async () => {
      try {
        const result = await update({
          data: {
            row: row.sheetRow,
            venta: row.venta,
            sku: row.sku,
            mueble: row.mueble,
            separado: next.separado,
            estado: next.estado,
            authToken: await getAuthorizedGoogleIdToken(),
          },
        });
        if (!result.ok) {
          rollbackLatest(result.error);
          return;
        }
        confirmedValuesRef.current.set(key, next);
        if (revisionsRef.current.get(key) === revision) onRefresh(true);
      } catch {
        rollbackLatest("No se pudo guardar el cambio de armado. Se restauró el último estado confirmado.");
      }
    });
    queuesRef.current.set(key, task);
    try {
      await task;
    } finally {
      if (queuesRef.current.get(key) === task) queuesRef.current.delete(key);
      if (revisionsRef.current.get(key) === revision) {
        setSaving((current) => {
          const nextSaving = new Set(current);
          nextSaving.delete(key);
          return nextSaving;
        });
      }
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!previousDate} onClick={goPrevious} aria-label="Día anterior">
          <ChevronLeft className="size-5" />
        </button>
        <div ref={dayRailRef} className="flex min-w-0 flex-1 gap-2 overflow-x-auto" aria-label="Fechas de muebles armados">
          {availableDates.map((item) => (
            <button key={item.id} type="button" onClick={() => onDay(item.id)} className={`shrink-0 rounded-xl px-3 py-2 text-left ${item.id === chosen ? "bg-deposito text-paper" : "border border-line bg-card"}`} data-current={item.id === chosen ? "true" : undefined}>
              <span className="block whitespace-nowrap text-sm font-bold">{titleDay(item.label)}</span>
              <span className={`block whitespace-nowrap text-xs ${item.id === chosen ? "text-paper" : "text-muted"}`}>{item.unassembledCount == null ? "—" : item.unassembledCount} desarmados</span>
            </button>
          ))}
        </div>
        <button type="button" className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!followingDate} onClick={goFollowing} aria-label="Día siguiente">
          <ChevronRight className="size-5" />
        </button>
      </div>

      <section className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-line border-l-4 border-l-desarmado bg-card p-3">
          <p className="text-xs font-bold text-muted">DESARMADOS SIN ENTREGAR</p>
          <p className="mt-1 text-3xl font-bold">{armadosSummary?.desarmadosSinEntregar ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-line border-l-4 border-l-deposito bg-card p-3">
          <p className="text-xs font-bold text-muted">A DESPACHAR · {titleDay(chosen)}</p>
          <p className="mt-1 text-3xl font-bold">{dispatchCount}</p>
        </div>
      </section>

      <SearchField value={query} onChange={onQuery} placeholder="Venta, SKU o mueble" />
      <div className="flex flex-wrap gap-2">
        {[
          { id: "todos", label: "Todos" },
          { id: "armados", label: "ARMADOS" },
          { id: "desarmados", label: "DESARMADOS" },
          { id: "separados", label: "SEPARADOS" },
        ].map((item) => (
          <button key={item.id} type="button" onClick={() => setStatusFilter(item.id)} className={`min-h-9 rounded-full px-2.5 text-xs font-bold ${statusFilter === item.id ? "bg-deposito text-paper" : "border border-line bg-card"}`}>
            {item.label}
          </button>
        ))}
      </div>

      {notice ? <p className="rounded-xl bg-alert-soft px-3 py-2 text-sm text-alert">{notice}</p> : null}
      {shown.map((row) => {
        const key = keyOf(row);
        const separado = row.separado.trim().toLocaleUpperCase("es") === "SI" ? "SI" : "NO";
        const estado = row.estado.trim().toLocaleUpperCase("es");
        const state = effectiveState(row);
        const cardClass = state === "DESARMADO" ? "border-line bg-card" : state === "EN PROCESO" ? "border-en-proceso bg-en-proceso" : state === "ARMADO" ? "border-armado bg-armado" : "border-line bg-card";
        const stateClass = state === "ARMADO" ? "bg-armado text-ink" : state === "EN PROCESO" ? "bg-en-proceso text-ink" : state === "DESARMADO" ? "border border-line bg-card text-muted" : "border border-line bg-card text-muted";
        const stateValue = separado === "SI" && ["ARMADO", "DESARMADO", "EN PROCESO"].includes(estado) ? estado : "DESARMADO";
        return (
          <article key={key} aria-busy={saving.has(key)} className={`rounded-xl border p-2.5 ${cardClass}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs text-muted">Venta {row.venta || "Sin venta"}{row.sku ? ` · SKU ${row.sku}` : ""}</p>
                <h3 className="text-sm font-bold leading-snug">{row.mueble || "Sin mueble"}</h3>
                <p className="mt-0.5 text-xs text-muted">{titleDay(row.fecha) || "Sin fecha"}</p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${separado === "SI" ? "bg-deposito-soft text-deposito" : "bg-paper text-muted"}`}>{state === "DESARMADO" ? `Separado: ${separado || "NO"}` : `Separado: ${separado} · bloqueado`}</span>
                  <span className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${stateClass}`}>{state || "—"}</span>
                </div>
              </div>
              <span className={`inline-flex min-h-8 items-center rounded-full px-2.5 text-sm font-bold ${/^ENTREGADO$/i.test(row.entrega.trim()) ? "bg-card text-ink" : /^PENDIENTE$/i.test(row.entrega.trim()) ? "bg-pendiente text-ink" : "border border-line bg-card text-ink"}`}>
                {row.entrega || "Sin entrega"}
              </span>
            </div>

            <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {state === "DESARMADO" ? <label className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-bold">
                <span>SEPARADO</span>
                <select value={separado} onChange={(event) => void persist(row, { separado: event.target.value })} className="max-w-28 rounded-md bg-paper px-2 py-1.5 text-xs outline-none">
                  <option value="NO">NO</option>
                  <option value="SI">SI</option>
                </select>
              </label> : <div className="flex min-h-9 items-center justify-between rounded-lg border border-line bg-card/70 px-2.5 text-xs text-muted"><span>SEPARADO</span><span>Bloqueado</span></div>}
              <label className="flex min-h-9 items-center justify-between gap-2 rounded-lg border border-line bg-card px-2.5 text-xs font-bold">
                <span>ESTADO</span>
                <select value={stateValue} onChange={(event) => void persist(row, { estado: event.target.value })} className="max-w-36 rounded-md bg-paper px-2 py-1.5 text-xs outline-none">
                  <option value="DESARMADO" disabled={separado !== "SI"}>{separado === "SI" ? "Automático: DESARMADO" : "DESARMADO"}</option>
                  <option value="EN PROCESO" disabled={separado !== "SI"}>EN PROCESO</option>
                  <option value="ARMADO" disabled={separado !== "SI"}>ARMADO</option>
                </select>
              </label>
            </div>
            {row.urgente ? <p className="mt-2 text-sm font-bold text-alert">Urgente: {row.urgente}</p> : null}
          </article>
        );
      })}
      {shown.length === 0 ? <Empty text="No hay muebles armados con ese filtro." /> : null}
      {shown.length < filtered.length ? <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>Ver más</button> : null}
    </div>
  );
}
function FlexView({
  query,
  onQuery,
  chazki,
  neez,
}: {
  query: string;
  onQuery: (value: string) => void;
  chazki: SkuItem[];
  neez: SkuItem[];
}) {
  const left = chazki.filter((row) => matches(query, [row.sku, row.nombre]));
  const right = neez.filter((row) => matches(query, [row.sku, row.nombre]));
  return (
    <div className="flex flex-col gap-3">
      <SearchField value={query} onChange={onQuery} placeholder="SKU o mueble" />
      <div className="grid gap-4 md:grid-cols-2">
        <SkuColumn title="Saca Chazki" tone="deposito" rows={left} />
        <SkuColumn title="Saca Neez" tone="oficina" rows={right} />
      </div>
    </div>
  );
}

function SkuColumn({ title, tone, rows }: { title: string; tone: "deposito" | "oficina"; rows: SkuItem[] }) {
  const border = tone === "deposito" ? "border-l-deposito" : "border-l-oficina";
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">{title}</h2>
      {rows.length === 0 ? <Empty text="Sin productos." /> : rows.map((row) => (
        <article key={`${title}-${row.sku}-${row.nombre}`} className={`rounded-xl border border-line border-l-4 bg-card px-3 py-2 ${border}`}>
          <p className="text-sm font-bold text-muted">{row.sku}</p>
          <p className="font-bold">{row.nombre}</p>
        </article>
      ))}
    </section>
  );
}

function ReservaView({
  rows,
  query,
  limit,
  onQuery,
  onMore,
}: {
  rows: Reserva[];
  query: string;
  limit: number;
  onQuery: (value: string) => void;
  onMore: () => void;
}) {
  const filtered = rows.filter((row) => matches(query, [row.producto, row.cantidad, row.venta, row.canal, row.fecha]));
  const shown = filtered.slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <p className="rounded-xl bg-oficina-soft px-3 py-2 text-sm">La hoja original mezcla notas y números. Acá quedan solo las filas con producto.</p>
      <SearchField value={query} onChange={onQuery} placeholder="Producto o venta" />
      {shown.map((row, index) => (
        <article key={`${row.producto}-${index}`} className="rounded-2xl border border-line border-l-4 border-l-oficina bg-card p-3">
          <h3 className="font-bold">{row.producto}</h3>
          <p className="text-sm text-muted">{[row.cantidad && `Cant. ${row.cantidad}`, row.fecha, row.venta && `Venta ${row.venta}`, row.canal].filter(Boolean).join(" · ")}</p>
        </article>
      ))}
      {shown.length < filtered.length ? <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>Ver más</button> : null}
    </div>
  );
}

function ClavelesView({ note, rows }: { note: string; rows: SkuItem[] }) {
  if (rows.length === 0) return <Empty text={note || "CLAVELES no tiene datos usables."} />;
  return (
    <div className="flex flex-col gap-2">
      {rows.map((row) => (
        <article key={`${row.sku}-${row.nombre}`} className="rounded-xl border border-line bg-card px-3 py-2">
          <p className="font-bold">{row.nombre}</p>
          <p className="text-sm text-muted">{row.sku}</p>
        </article>
      ))}
    </div>
  );
}
