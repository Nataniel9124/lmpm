import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject, type TouchEvent as ReactTouchEvent } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import {
  Archive,
  Bell,
  BookOpen,
  Boxes,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Hammer,
  History,
  Package,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Truck,
  Undo2,
  UserRound,
  X,
} from "lucide-react";
import { redirectToLoginIfRequired, useRefetchWhenConnectorReady } from "@/lib/app-data";
import { catchUpSheet, fetchPresence, fetchSheet, fetchSummary, sendPresence, updateArmado } from "@/lib/workbook.functions";
import { EnviosBoard, type EnviosSheetSyncStatus } from "@/components/envios-board";
import { AppSidebar, AppSidebarDrawer, type AppNavId, type UiTheme } from "@/components/app-sidebar";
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
import { armadoNotificationFromEvent, dismissNotification, notificationEventId, readDismissedNotificationIds, readNotifications, syncNotifications, writeNotifications, type AppNotification } from "@/lib/notifications";
import { dayArrowVisibilityForSwipe, shouldDismissNotificationSwipe } from "@/lib/ui-gestures";

type NavId = AppNavId;

const PRESENCE_TTL_MS = 45_000;
const LIVE_STATE_TTL_MS = 2 * 60_000;
const USER_INACTIVITY_TIMEOUT_MS = 15 * 60_000;

const THEME_STORAGE_KEY = "lmpm-ui-theme";

function readUiTheme(): UiTheme {
  if (typeof window === "undefined") return "light";
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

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
      // Documentos legacy largos (stateId ...|ROW:n|REV:r): puede haber
      // varias revisiones guardadas para la misma fila. Antes se exigía
      // exactamente 1 match y con varias no se aplicaba ninguno (o se
      // aplicaba una revisión vieja); ahora se elige la más nueva por
      // updatedAt/createdAt y, a igualdad, por revision.
      const legacyMatches = [...states.values()].filter((candidate) => normalizedIdentity(candidate.day) === normalizedIdentity(envio.day)
        && normalizedIdentity(candidate.trans) === normalizedIdentity(envio.trans)
        && normalizedIdentity(candidate.cliente) === normalizedIdentity(envio.cliente)
        && normalizedIdentity(candidate.mueble) === normalizedIdentity(envio.mueble)
        && normalizedIdentity(candidate.venta) === normalizedIdentity(envio.venta));
      if (legacyMatches.length) {
        state = legacyMatches.reduce((best, candidate) => {
          const bestTime = firebaseTimestampMillis(best.updatedAt ?? best.createdAt);
          const candTime = firebaseTimestampMillis(candidate.updatedAt ?? candidate.createdAt);
          if (candTime !== bestTime) return candTime > bestTime ? candidate : best;
          return (candidate.revision ?? 0) >= (best.revision ?? 0) ? candidate : best;
        }, legacyMatches[0]!);
      }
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
      marcaHoja: typeof state.color === "string" && state.color ? state.color : null,
      etiquetadoHoja: state.tagged === true,
      statusChangedBy: state.statusChangedBy ?? null,
      statusChangedAt: firebaseTimestampMillis(state.statusChangedAt) || null,
      taggedChangedBy: state.taggedChangedBy ?? null,
      taggedChangedAt: firebaseTimestampMillis(state.taggedChangedAt) || null,
      sheetRevision: state.sheetRevision,
      liveStateId: state.stateId,
      liveRevision: state.revision,
      liveStatus: state.status,
      liveDirty: dirty,
      liveBaseColor: typeof state.baseColor === "string" && state.baseColor ? state.baseColor : null,
      liveBaseTagged: state.baseTagged === true,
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
    document.documentElement.dataset.theme = readUiTheme();
  }, []);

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
  const [theme, setTheme] = useState<UiTheme>(() => readUiTheme());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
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
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [recentHistoryOpen, setRecentHistoryOpen] = useState(false);
  const [sheetSyncStatus, setSheetSyncStatus] = useState<EnviosSheetSyncStatus | null>(null);
  const sheetSyncActionRef = useRef<(() => void) | null>(null);
  const pendingHeaderSyncRef = useRef(false);
  // Modo revisión de pendientes: oculto por defecto; se abre manteniendo
  // pulsado el botón Sincronizar ~1,5 s (ver handlers en el botón del header).
  const [reviewMode, setReviewMode] = useState(false);
  const syncHoldTimerRef = useRef<number | null>(null);
  const syncHoldTriggeredRef = useRef(false);
  const [syncHoldArmed, setSyncHoldArmed] = useState(false);
  const syncHoldPointerIdRef = useRef<number | null>(null);
  const registerSheetSyncAction = useCallback((action: (() => void) | null) => {
    sheetSyncActionRef.current = action;
  }, []);
  const reviewModeRef = useRef(false);
  const handleReviewModeChange = useCallback((open: boolean) => {
    reviewModeRef.current = open;
    setReviewMode(open);
  }, []);
  useEffect(() => () => {
    if (syncHoldTimerRef.current !== null) window.clearTimeout(syncHoldTimerRef.current);
  }, []);
  function toggleReviewMode() {
    const next = !reviewModeRef.current;
    handleReviewModeChange(next);
    if (next && nav !== "envios") openNav("envios");
    if (next) window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function armSyncHold() {
    if (syncHoldTimerRef.current !== null) window.clearTimeout(syncHoldTimerRef.current);
    syncHoldTriggeredRef.current = false;
    setSyncHoldArmed(true);
    syncHoldTimerRef.current = window.setTimeout(() => {
      syncHoldTimerRef.current = null;
      syncHoldTriggeredRef.current = true;
      setSyncHoldArmed(false);
      // Vibración háptica breve al cumplirse el tiempo: confirma sin
      // mirar la pantalla que la revisión se activó. navigator.vibrate
      // existe en Android/Chromium; en iOS y escritorio no hace nada.
      try { navigator.vibrate?.(35); } catch { /* sin soporte: ignorar */ }
      toggleReviewMode();
    }, 1500);
  }
  function cancelSyncHold() {
    if (syncHoldTimerRef.current !== null) {
      window.clearTimeout(syncHoldTimerRef.current);
      syncHoldTimerRef.current = null;
    }
    setSyncHoldArmed(false);
    syncHoldPointerIdRef.current = null;
  }
  function endSyncHold() {
    const wasArmed = syncHoldTimerRef.current !== null;
    cancelSyncHold();
    // Si la pulsación larga ya disparó, el click que sigue al soltar debe
    // consumirse; si fue un toque corto, no se marca nada y el click
    // sincroniza normal. La marca se limpia sola por seguridad.
    if (!wasArmed) {
      window.setTimeout(() => { syncHoldTriggeredRef.current = false; }, 600);
    }
  }
  function startSyncHoldPointer(event: React.PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    syncHoldPointerIdRef.current = event.pointerId;
    armSyncHold();
  }
  function endSyncHoldPointer(event: React.PointerEvent<HTMLButtonElement>) {
    if (syncHoldPointerIdRef.current !== null && event.pointerId !== syncHoldPointerIdRef.current) return;
    endSyncHold();
  }
  function startSyncHoldTouch(event: React.TouchEvent<HTMLButtonElement>) {
    // Algunos navegadores móviles no emiten Pointer Events de forma fiable
    // en botones; Touch Events cubre ese caso. Si ambos llegan, armSyncHold
    // reinicia el timer (mismo efecto) y el click se consume una sola vez.
    if (event.touches.length !== 1) return;
    armSyncHold();
  }
  function endSyncHoldTouch() {
    endSyncHold();
  }
  const sheetSyncLabel = nav !== "envios"
    ? "Ir a Envíos y sincronizar los cambios pendientes con Google Sheets"
    : !sheetSyncStatus || !sheetSyncStatus.ready
      ? "Cargando el estado de sincronización de Google Sheets"
    : sheetSyncStatus.syncing
      ? "Sincronizando con Google Sheets"
      : sheetSyncStatus.pendingCount > 0
        ? `Sincronizar con Google Sheets: ${sheetSyncStatus.pendingCount} cambio(s) pendiente(s)`
        : sheetSyncStatus.conflictCount > 0
          ? `${sheetSyncStatus.conflictCount} conflicto(s) de Sheets requieren resolución antes de sincronizar`
          : "Google Sheets sincronizado; no hay cambios pendientes";
  const sheetSyncTone = !sheetSyncStatus
    ? "border-emerald-700 bg-emerald-600 text-white"
    : !sheetSyncStatus.ready
      ? "border-line bg-card/95 text-ink"
    : sheetSyncStatus.syncing
      ? "border-orange-600 bg-orange-400 text-ink"
      : sheetSyncStatus.pendingCount > 0 || sheetSyncStatus.conflictCount > 0
        ? "border-amber-500 bg-amber-300 text-ink"
        : "border-emerald-700 bg-emerald-600 text-white";
  const notificationButtonRef = useRef<HTMLButtonElement | null>(null);
  const notificationPanelRef = useRef<HTMLDivElement | null>(null);
  const presenceSession = useRef<string>("");
  const lastUserActivityRef = useRef(Date.now());
  const isRealtimeActiveRef = useRef(true);
  const presenceExpiredRef = useRef(false);
  const pullRefreshBusyRef = useRef(false);
  const notificationSnapshotsRef = useRef(new Map<string, Envio[]>());
  const notificationOriginsRef = useRef(new Map<string, string>());
  const dismissedNotificationIdsRef = useRef(readDismissedNotificationIds());
  const knownNotificationIdsRef = useRef(new Set(notifications.map((item) => item.id)));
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

  const addNotificationsToBell = useCallback((incoming: AppNotification[]) => {
    const fresh: AppNotification[] = [];
    for (const item of incoming) {
      if (knownNotificationIdsRef.current.has(item.id) || dismissedNotificationIdsRef.current.has(item.id)) continue;
      knownNotificationIdsRef.current.add(item.id);
      fresh.push(item);
    }
    if (!fresh.length) return;
    setNotifications((current) => {
      const currentIds = new Set(current.map((item) => item.id));
      const additions = fresh.filter((item) => !currentIds.has(item.id));
      if (!additions.length) return current;
      const next = [...additions, ...current].slice(0, 100);
      writeNotifications(next);
      return next;
    });
  }, []);

  const dismissOneNotification = useCallback((id: string) => {
    dismissedNotificationIdsRef.current.add(id);
    dismissNotification(id);
    setNotifications((current) => {
      if (!current.some((item) => item.id === id)) return current;
      const next = current.filter((item) => item.id !== id);
      writeNotifications(next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // El tema se mantiene en memoria si el navegador bloquea el almacenamiento local.
    }
  }, [theme]);

  useEffect(() => {
    if (nav !== "envios" || !pendingHeaderSyncRef.current || !sheetSyncStatus?.ready || sheetSyncStatus.syncing) return;
    const action = sheetSyncActionRef.current;
    if (!action) return;
    pendingHeaderSyncRef.current = false;
    action();
  }, [nav, sheetSyncStatus]);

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

    addNotificationsToBell(result.notifications.filter((item) =>
      item.originSessionId !== presenceSession.current && !notificationOriginsRef.current.has(item.id),
    ));
  }, [addNotificationsToBell]);

  const consumeArmadoEvents = useCallback((events: Array<{ id?: string; day?: string; values?: unknown; row?: unknown; kind?: string }>) => {
    const incoming = events
      .filter((event) => event.kind === "armado")
      .map((event) => armadoNotificationFromEvent(event))
      .filter((item): item is AppNotification => item !== null);
    if (!incoming.length) return;
    void import("@/lib/firebase-sync").then((firebase) => Promise.all(incoming.map((item) => firebase.publishNotification(item))))
      .catch((error) => console.error("No se pudieron publicar avisos de Muebles Armados en Firebase", error));
    addNotificationsToBell(incoming);
  }, [addNotificationsToBell]);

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
      unsubscribe = firebase.listenNotifications((remoteItems) => {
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
        const external = incoming.filter((item) => item.originSessionId !== presenceSession.current);
        addNotificationsToBell(external);
      }, (error) => {
        console.error("No se pudo escuchar las notificaciones de Firebase", error);
      });
    }).catch((error) => console.error("No se pudo iniciar el listener de notificaciones", error));
    return () => {
      stopped = true;
      unsubscribe();
    };
  }, [addNotificationsToBell, isRealtimeActive, presenceName]);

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
      if (target instanceof Element && target.closest("input, select, textarea, [contenteditable='true'], [role='dialog'], .armados-day-selector")) return;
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

  function requestHeaderSync() {
    setNotificationsOpen(false);
    setRecentHistoryOpen(false);
    pendingHeaderSyncRef.current = true;
    if (nav !== "envios") openNav("envios");
    else if (sheetSyncStatus?.ready && !sheetSyncStatus.syncing && sheetSyncActionRef.current) {
      pendingHeaderSyncRef.current = false;
      sheetSyncActionRef.current();
    }
  }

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
      <div className="mx-auto flex max-w-[1500px]">
        <AppSidebar
          current={nav}
          counts={summary.counts}
          fileUrl={meta.fileUrl}
          userName={presenceName || googleIdentity.displayName}
          userEmail={googleIdentity.email}
          theme={theme}
          onThemeChange={setTheme}
          onOpen={openNav}
          onSignOut={onSignOut}
          collapsed={sidebarCollapsed}
        />
        <div className="min-w-0 flex-1">
          <header className="app-header sticky top-0 z-20 px-3 py-2.5 sm:px-4">
            <div className="app-header-layout">
              <div className="app-header-brand-group">
                <button
                  type="button"
                  className="app-logo-toggle"
                  onClick={() => {
                    if (window.matchMedia("(min-width: 768px)").matches) setSidebarCollapsed((value) => !value);
                    else setMenuOpen((value) => !value);
                  }}
                  aria-label="Abrir o alternar la navegación LMPM"
                  aria-controls="desktop-navigation mobile-navigation"
                  title="Alternar menú LMPM"
                >
                  <Package className="size-5 shrink-0" aria-hidden="true" />
                  <span className="app-logo-toggle-copy">
                    <ScriptStatusLights status={scriptTaskCount > 0 || syncing || loadingPage || meta.pending ? "updating" : meta.live && meta.script && !meta.scriptError ? "live" : "disconnected"} />
                    <span className="app-logo-toggle-name">LMPM</span>
                  </span>
                </button>
                {stamp(meta.updatedAt) ? <span className="hidden text-xs text-muted xl:inline">Actualizado {stamp(meta.updatedAt)}</span> : null}
              </div>
              <div className="app-header-actions">
                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    if (nav !== "envios") {
                      openNav("envios");
                      setRecentHistoryOpen(true);
                    } else {
                      setRecentHistoryOpen((value) => !value);
                    }
                  }}
                  className={`inline-flex min-h-10 min-w-10 items-center justify-center gap-2 rounded-xl border border-line bg-card px-2 text-sm font-bold sm:min-h-11 sm:px-3 ${nav === "envios" && recentHistoryOpen ? "border-deposito bg-deposito-soft text-deposito" : ""}`}
                  aria-label="Historial de cambios de estado"
                  aria-expanded={nav === "envios" && recentHistoryOpen}
                >
                  <History className="size-5" aria-hidden="true" />
                  <span className="hidden sm:inline">Historial</span>
                </button>
                <button
                  type="button"
                  ref={notificationButtonRef}
                  onClick={() => {
                    setRecentHistoryOpen(false);
                    setNotificationsOpen((value) => !value);
                  }}
                  className="relative inline-flex size-10 items-center justify-center rounded-xl border border-line/80 bg-card/95 sm:size-11"
                  aria-label={`Notificaciones: ${notifications.length} avisos`}
                  aria-expanded={notificationsOpen}
                >
                  <Bell className="size-5" />
                  {notifications.length > 0 ? <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs font-bold text-white">{notifications.length > 99 ? "99+" : notifications.length}</span> : null}
                </button>
                <button
                  type="button"
                  onClick={(event) => {
                    if (syncHoldTriggeredRef.current) {
                      syncHoldTriggeredRef.current = false;
                      event.preventDefault();
                      return;
                    }
                    if (sheetSyncStatus?.syncing) return;
                    requestHeaderSync();
                  }}
                  onPointerDown={startSyncHoldPointer}
                  onPointerUp={endSyncHoldPointer}
                  onPointerLeave={endSyncHoldPointer}
                  onPointerCancel={endSyncHoldPointer}
                  onTouchStart={startSyncHoldTouch}
                  onTouchEnd={endSyncHoldTouch}
                  onTouchCancel={endSyncHoldTouch}
                  onContextMenu={(event) => event.preventDefault()}
                  aria-disabled={Boolean(sheetSyncStatus?.syncing)}
                  className={`relative inline-flex min-h-10 min-w-10 touch-none select-none items-center justify-center gap-2 rounded-xl border px-2 text-sm font-bold shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink sm:min-h-11 sm:px-3 ${reviewMode ? "ring-2 ring-ink ring-offset-2 " : ""}${syncHoldArmed ? "scale-95 bg-ink text-paper " : ""}${sheetSyncTone} ${sheetSyncStatus?.syncing ? "cursor-wait" : ""}`}
                  aria-label={sheetSyncLabel}
                  title={`${sheetSyncLabel}. Mantener pulsado 1,5 segundos para revisar y descartar cambios pendientes.`}
                  aria-busy={Boolean(sheetSyncStatus?.syncing)}
                >
                  <span className="relative inline-flex">
                    <FileSpreadsheet className="size-5" aria-hidden="true" />
                    <RefreshCw className={`absolute -bottom-1 -right-1 size-3 rounded-full bg-card p-[1px] ${sheetSyncStatus?.syncing ? "animate-spin motion-reduce:animate-none" : ""}`} aria-hidden="true" />
                  </span>
                  <span className="hidden md:inline">Sincronizar</span>
                  {sheetSyncStatus && (sheetSyncStatus.pendingCount > 0 || sheetSyncStatus.conflictCount > 0) ? <span className="absolute -right-1 -top-1 min-w-5 rounded-full border border-line bg-card px-1 text-center text-xs font-bold text-ink">{sheetSyncStatus.pendingCount > 0 ? (sheetSyncStatus.pendingCount > 99 ? "99+" : sheetSyncStatus.pendingCount) : "!"}</span> : null}
                </button>
              </div>
            </div>
          </header>
          {notificationsOpen ? <NotificationPanel items={notifications} panelRef={notificationPanelRef} onDelete={dismissOneNotification} /> : null}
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
          <main className="section-canvas px-4 py-4" data-section={nav === "envios" ? "envios" : nav === "armados" ? "armados" : nav === "precios" ? "precios" : "tablero"}>
            {nav === "ayuda" ? (
              <HelpGuide onOpen={openNav} />
            ) : nav === "tablero" ? (
              <Tablero
                summary={summary}
                onOpen={openNav}
                onGuide={() => openNav("ayuda")}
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
                    reviewMode={reviewMode}
                    onReviewModeChange={handleReviewModeChange}
                  />
                </div>
              </div>
            ) : null}
          </main>
        </div>
      </div>
      <AppSidebarDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        current={nav}
        counts={summary.counts}
        fileUrl={meta.fileUrl}
        userName={presenceName || googleIdentity.displayName}
        userEmail={googleIdentity.email}
        theme={theme}
        onThemeChange={setTheme}
        onOpen={openNav}
        onSignOut={onSignOut}
      />
    </div>
  );
}

function ScriptStatusLights({ status }: { status: "disconnected" | "updating" | "live" }) {
  const names = { disconnected: "desconectado de Apps Script", updating: "actualizando Apps Script", live: "Apps Script en vivo" };
  const colors = { disconnected: "bg-alert", updating: "bg-yellow-400", live: "bg-emerald-600" };
  return <div role="img" aria-label={names[status]} className="app-header-status-lights">
    {(["disconnected", "updating", "live"] as const).map((light) => <span key={light} className={`size-2 rounded-full border border-ink/15 ${light === status ? `${colors[light]} ${light === "updating" ? "animate-pulse motion-reduce:animate-none" : ""}` : "bg-line"}`} />)}
  </div>;
}

function notificationText(item: AppNotification) {
  const product = [item.sku && `SKU ${item.sku}`, item.mueble].filter(Boolean).join(" · ");
  if (item.kind === "armado") {
    return `${product || "Nuevo mueble para armar"}${item.venta ? ` · Venta ${item.venta}` : ""}`;
  }
  if (item.kind === "cancelado") {
    return `Pedido cancelado${product ? ` · ${product}` : ""}${item.venta ? ` · Venta ${item.venta}` : ""}`;
  }
  const noun = item.count === 1 ? "pedido nuevo" : "pedidos nuevos";
  const details = item.count === 1 ? [product, item.venta && `Venta ${item.venta}`].filter(Boolean).join(" · ") : "";
  return [`${item.count} ${noun}`, item.trans || "Sin transporte", details].filter(Boolean).join(" · ");
}

function notificationKindLabel(kind: AppNotification["kind"]) {
  return kind === "armado" ? "MUEBLES ARMADOS" : kind === "cancelado" ? "CANCELADOS" : "ENVIOS";
}

function notificationTime(item: AppNotification) {
  const date = new Date(item.createdAt);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit" }).format(date);
}

function NotificationPanel({ items, onDelete, panelRef }: { items: AppNotification[]; onDelete: (id: string) => void; panelRef: RefObject<HTMLDivElement | null> }) {
  return (
    <div ref={panelRef} className="notification-panel" role="dialog" aria-label="Notificaciones">
      <div className="notification-panel-header">
        <div className="notification-panel-heading">
          <p className="font-bold">Notificaciones</p>
          <span className="notification-panel-count" aria-label={`${items.length} avisos`}>{items.length > 99 ? "99+" : items.length}</span>
        </div>
      </div>
      <div className="notification-list">
        {items.length ? items.map((item) => <NotificationGestureCard key={item.id} item={item} onDelete={onDelete} />)
          : <p className="notification-empty">No hay notificaciones por ahora.</p>}
      </div>
    </div>
  );
}

function NotificationGestureCard({ item, onDelete }: {
  item: AppNotification;
  onDelete: (id: string) => void;
}) {
  const start = useRef<{ x: number; y: number; width: number; pointerId: number } | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  function resetGesture() {
    start.current = null;
    setDragging(false);
    setOffset(0);
  }
  function finishGesture(dx: number) {
    const gesture = start.current;
    start.current = null;
    setDragging(false);
    if (!gesture || !shouldDismissNotificationSwipe(dx, gesture.width)) {
      setOffset(0);
      return;
    }
    const direction = dx < 0 ? -1 : 1;
    setOffset(direction * (window.innerWidth || gesture.width));
    window.setTimeout(() => onDelete(item.id), 210);
  }
  return <div className="notification-gesture" role="group" aria-label="Deslizá a la izquierda o a la derecha para eliminar esta notificación" style={{ touchAction: "pan-y" }} onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
    if ((event.pointerType === "mouse" && event.button !== 0) || (event.target instanceof Element && event.target.closest("button"))) return;
    start.current = { x: event.clientX, y: event.clientY, width: event.currentTarget.getBoundingClientRect().width, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }} onPointerMove={(event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = start.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10) { resetGesture(); return; }
    if (Math.abs(dx) > 8) {
      setDragging(true);
      setOffset(Math.max(-gesture.width, Math.min(gesture.width, dx)));
    }
  }} onPointerUp={(event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = start.current;
    if (gesture?.pointerId === event.pointerId) finishGesture(event.clientX - gesture.x);
  }} onPointerCancel={resetGesture}>
    <div className="notification-swipe-feedback notification-swipe-feedback-delete" aria-hidden="true"><Trash2 className="size-4" /><Trash2 className="size-4" /></div>
    <article className={`notification-card notification-tone-${item.kind} ${dragging ? "notification-card-dragging" : ""}`} style={{ transform: `translateX(${offset}px)` }}>
      <div className="notification-card-main">
        <span className="notification-type-icon" aria-hidden="true">{item.kind === "armado" ? <Hammer className="size-4" /> : item.kind === "nuevo" ? <Truck className="size-4" /> : <X className="size-4" />}</span>
        <div className="min-w-0 flex-1">
          <p className="notification-type-label">{notificationKindLabel(item.kind)}</p>
          <p className="notification-message">{notificationText(item)}</p>
        </div>
        {notificationTime(item) ? <time className="notification-time" dateTime={item.createdAt}>{notificationTime(item)}</time> : null}
      </div>
    </article>
  </div>;
}

function Brand() {
  return (
    <div className="app-brand" aria-label="LMPM, Lo mismo, pero mejor">
      <span className="app-brand-icon" aria-hidden="true"><Package className="size-5" /></span>
      <span className="app-brand-copy min-w-0">
        <span className="block text-lg font-bold leading-tight">LMPM</span>
        <span className="block text-sm text-muted">Lo mismo, pero mejor</span>
      </span>
    </div>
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
  onOpen,
  onGuide,
}: {
  summary: SummaryResult["summary"];
  onOpen: (id: NavId) => void;
  onGuide: () => void;
}) {
  const featured: { id: NavId; label: string; value: number; hint: string; icon: typeof Truck }[] = [
    { id: "envios", label: "Envíos de hoy", value: summary.counts.enviosUltimoDia, hint: summary.ultimoDia ? titleDay(summary.ultimoDia) : "Sin fecha de referencia", icon: Truck },
    { id: "armados", label: "Muebles armados sin entregar", value: summary.counts.armadosPendientes, hint: `${summary.counts.armados.toLocaleString("es-AR")} en la hoja`, icon: Hammer },
    { id: "precios", label: "Precios cargados", value: summary.counts.precios, hint: "Registros en la lista de precios", icon: Tag },
  ];
  const overview: { id: NavId; label: string; value: number; hint: string; icon: typeof Truck }[] = [
    { id: "stock", label: "Stock", value: summary.counts.stock, hint: "registros de inventario", icon: Boxes },
    { id: "stock", label: "Diferencias de stock", value: summary.counts.diferencias, hint: "para revisar", icon: Boxes },
    { id: "devoluciones", label: "Devoluciones", value: summary.counts.devoluciones, hint: `${summary.counts.abiertas.toLocaleString("es-AR")} abiertas`, icon: Undo2 },
    { id: "devoluciones", label: "Casos abiertos", value: summary.counts.abiertas, hint: "devoluciones en seguimiento", icon: CalendarClock },
    { id: "armados", label: "Muebles armados", value: summary.counts.armados, hint: "registros en la hoja", icon: Hammer },
    { id: "reclamar", label: "Reclamos", value: summary.counts.reclamar, hint: "casos en seguimiento", icon: CalendarClock },
    { id: "historico", label: "Histórico", value: summary.counts.historico, hint: "registros anteriores", icon: Archive },
    { id: "reserva", label: "Reservas", value: summary.counts.reserva, hint: "registros disponibles", icon: CalendarClock },
    { id: "flex", label: "Flex", value: summary.counts.flex, hint: "productos en el listado", icon: Package },
  ];
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-7">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">LMPM · Resumen operativo</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Tablero</h1>
        </div>
        <button type="button" onClick={onGuide} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line bg-card px-3 text-sm font-semibold text-ink shadow-sm">
          <BookOpen className="size-4" aria-hidden="true" /> Guía de ayuda
        </button>
      </header>

      <section aria-label="Indicadores principales" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {featured.map((card) => {
          const Icon = card.icon;
          return <button key={card.id} type="button" onClick={() => onOpen(card.id)} className="dashboard-card group min-h-36 p-4 text-left sm:p-5">
            <span className="flex items-start justify-between gap-3">
              <span className="text-sm font-semibold text-muted">{card.label}</span>
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-deposito-soft text-deposito"><Icon className="size-5" aria-hidden="true" /></span>
            </span>
            <span className="mt-3 block text-3xl font-bold tracking-tight tabular-nums sm:text-4xl">{card.value.toLocaleString("es-AR")}</span>
            <span className="mt-1 block text-sm text-muted">{card.hint}</span>
          </button>;
        })}
      </section>

      <section aria-label="Totales generales">
        <h2 className="mb-3 text-lg font-bold">Totales generales</h2>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {overview.map((card) => {
            const Icon = card.icon;
            return <button key={`${card.id}-${card.label}`} type="button" onClick={() => onOpen(card.id)} className="dashboard-card flex min-h-24 items-center gap-3 p-3.5 text-left">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-paper text-muted"><Icon className="size-5" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-muted">{card.label}</span>
                <span className="mt-0.5 block text-2xl font-bold tabular-nums">{card.value.toLocaleString("es-AR")}</span>
                <span className="block truncate text-xs text-muted">{card.hint}</span>
              </span>
            </button>;
          })}
        </div>
      </section>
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
  reviewMode: boolean;
  onReviewModeChange: (open: boolean) => void;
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
        reviewMode={props.reviewMode}
        onReviewModeChange={props.onReviewModeChange}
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
  const [showDayArrows, setShowDayArrows] = useState(false);
  const dayTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) setShowDayArrows(true);
  }, []);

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

  function startDayTouch(event: ReactTouchEvent<HTMLButtonElement>) {
    const touch = event.touches[0];
    if (touch) dayTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }

  function moveDayTouch(event: ReactTouchEvent<HTMLButtonElement>) {
    const start = dayTouchStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    const visibility = dayArrowVisibilityForSwipe(touch.clientX - start.x, touch.clientY - start.y);
    if (visibility === null) return;
    setShowDayArrows(visibility);
    dayTouchStartRef.current = null;
  }

  function finishDayTouch() {
    dayTouchStartRef.current = null;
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
      <div className={`armados-day-selector flex items-center gap-2 ${showDayArrows ? "has-day-arrows" : ""}`}>
        <button type="button" className="armados-day-nav grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!previousDate} onClick={goPrevious} aria-label="Día anterior">
          <ChevronLeft className="size-5" />
        </button>
        <div ref={dayRailRef} className="flex min-w-0 flex-1 gap-2 overflow-x-auto" aria-label="Fechas de muebles armados">
          {availableDates.map((item) => (
            <button key={item.id} type="button" onClick={() => onDay(item.id)} onTouchStart={startDayTouch} onTouchMove={moveDayTouch} onTouchEnd={finishDayTouch} onTouchCancel={finishDayTouch} className={`shrink-0 rounded-xl px-3 py-2 text-left ${item.id === chosen ? "bg-deposito text-paper" : "border border-line bg-card"}`} data-current={item.id === chosen ? "true" : undefined}>
              <span className="block whitespace-nowrap text-sm font-bold">{titleDay(item.label)}</span>
              <span className={`block whitespace-nowrap text-xs ${item.id === chosen ? "text-paper" : "text-muted"}`}>{item.unassembledCount == null ? "—" : item.unassembledCount} desarmados</span>
            </button>
          ))}
        </div>
        <button type="button" className="armados-day-nav grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!followingDate} onClick={goFollowing} aria-label="Día siguiente">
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
