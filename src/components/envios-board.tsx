import { useServerFn } from "@tanstack/react-start";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Check, Redo2, RotateCcw, StickyNote, Undo2, X } from "lucide-react";
import { armarVuelta as armarVueltaFn, fetchEnvioSnapshot, paintEnvioBatch, saveEnvioNota } from "@/lib/workbook.functions";
import { getAuthorizedGoogleIdToken } from "@/lib/firebase.runtime";
import { MARKS, envioIdentityKey, envioKey, markById } from "@/lib/marks";
import { dayStamp, extractSku, furnitureSkuItems, isPieceOrder, mueblesFromMueble, quantityFromMueble, skuCategoryRank, skuCategorySortLabel, skuKey, todaySheetDay, transporteVista, workWeekDays } from "@/lib/parse-workbook";
import type { Envio, SheetPayload } from "@/lib/workbook-types";
import { compactContextVisibilityAfterScroll } from "@/lib/ui-gestures";
import { listenTransportDispatches, liveStateIdForRow, publishTransportDispatch } from "@/lib/firebase-sync";
import { batchResultSummary, planPendingPaints, type PendingPaintState, type SheetPaintSnapshot } from "@/lib/paint-sync";
import { matchesFrozenFilter, matchesSummaryFilter } from "@/lib/frozen-filter";
import { canRedo as stackCanRedo, canUndo as stackCanUndo, createHistoryStack, popRedoStep, popUndoStep, pushHistoryStep, type HistoryStack } from "@/lib/history-stack";
import { applySwipe, classifySwipe, swipeOffset, type SwipeMemory } from "@/lib/swipe-cycle";
import { armarVueltaButtonLabel, derivedTransportLabel, nextVueltaNumber, vueltaTitle } from "@/lib/vuelta-label";

const ROTULO_KEY = "pys-rotulado";

function latestWorkWeek(days: { id: string; label: string; count: number }[]) {
  const dated = days
    .map((item) => ({ item, stamp: dayStamp(item.id) }))
    .filter((entry) => entry.stamp > 0)
    .sort((a, b) => a.stamp - b.stamp);
  if (!dated.length) return days.slice(-6);
  const anchor = dayStamp(todaySheetDay(dated.map((entry) => entry.item.id)));
  const anchorEntry = dated.find((entry) => entry.stamp === anchor) ?? dated.at(-1)!;
  return workWeekDays(days, anchorEntry.item.id);
}

type Pending = {
  color: string | null;
  tagged: boolean;
  baseColor: string | null;
  baseTagged: boolean;
  baseSheetRevision?: number;
  revision: number;
  operationId?: string;
};

type ViewRow = {
  key: string;
  identityKey: string;
  source: Envio;
  cliente: string;
  mueble: string;
  trans: string;
  estado: string;
  venta: string;
  grupo: string;
  viaje: string;
  vuelta: string;
  marcaHoja: string | null;
  etiquetadoHoja: boolean;
  resalte: string;
  units: number;
  muebles: number;
  color: string | null;
  tagged: boolean;
  sheetRow: number;
  nota: string;
};

type RecentChange = {
  operationId: string;
  rowKey: string;
  day: string;
  cliente: string;
  mueble: string;
  venta: string;
  sheetRow: number;
  beforeColor: string | null;
  beforeTagged: boolean;
  afterColor: string | null;
  afterTagged: boolean;
  status: "pendiente" | "verificando" | "confirmado" | "fallido";
  at: number;
  /** "undo"/"redo" marcan los retrocesos registrados en el historial. */
  kind?: "normal" | "undo" | "redo";
};

export type EnviosSheetSyncStatus = {
  pendingCount: number;
  conflictCount: number;
  syncing: boolean;
  ready: boolean;
};

const RECENT_CHANGES_KEY = "lmpm-recent-state-changes";
const DAY_RAIL_COLLAPSED_KEY = "lmpm-day-rail-collapsed";

function readRecentChanges(): RecentChange[] {
  if (typeof window === "undefined") return [];
  try {
    const value = JSON.parse(window.sessionStorage.getItem(RECENT_CHANGES_KEY) || "[]") as unknown;
    return Array.isArray(value) ? value.filter((item): item is RecentChange => Boolean(item && typeof item === "object" && "operationId" in item && "rowKey" in item)).slice(0, 10) : [];
  } catch {
    return [];
  }
}

export function EnviosBoard({
  page,
  query,
  facet,
  limit,
  onQuery,
  onFacet,
  onMore,
  onDay,
  onRefresh,
  onScriptTaskChange,
  selectedDay,
  onActivity,
  recentHistoryOpen,
  onRecentHistoryOpenChange,
  actorEmail,
  onSyncStatusChange,
  registerSyncAction,
  reviewMode,
  onReviewModeChange,
}: {
  page: SheetPayload;
  query: string;
  facet: string;
  limit: number;
  onQuery: (value: string) => void;
  onFacet: (value: string) => void;
  onMore: () => void;
  onDay: (day: string) => void;
  onRefresh: (fresh?: boolean) => void;
  onScriptTaskChange: (delta: 1 | -1) => void;
  selectedDay?: string;
  onActivity: (action: string) => void;
  recentHistoryOpen: boolean;
  onRecentHistoryOpenChange: (open: boolean) => void;
  actorEmail: string;
  onSyncStatusChange: (status: EnviosSheetSyncStatus | null) => void;
  registerSyncAction: (action: (() => void) | null) => void;
  reviewMode: boolean;
  onReviewModeChange: (open: boolean) => void;
}) {
  const loadEnvioSnapshot = useServerFn(fetchEnvioSnapshot);
  const paintBatch = useServerFn(paintEnvioBatch);
  const saveNota = useServerFn(saveEnvioNota);
  const armarVuelta = useServerFn(armarVueltaFn);
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [summaryFilter, setSummaryFilter] = useState("todos");
  const [frozenKeys, setFrozenKeys] = useState<Set<string> | null>(null);
  const [transportOpen, setTransportOpen] = useState(false);
  const [selectedSku, setSelectedSku] = useState("");
  const [rotulos, setRotulos] = useState<Set<string>>(new Set());
  const [despachos, setDespachos] = useState<Set<string>>(new Set());
  const [categoryOrder, setCategoryOrder] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [auditRow, setAuditRow] = useState<ViewRow | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Todo aviso en esta posición (notice) desaparece solo a los 6 s o con
  // un deslizamiento a cualquier lado: incluye el de descarte y cualquier
  // mensaje similar que se muestre ahí.
  const noticeSwipeRef = useRef<{ startX: number; startY: number } | null>(null);
  const [noticeSwipeOffset, setNoticeSwipeOffset] = useState(0);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  // Igual que el aviso general: el resultado de sincronizar tampoco queda
  // permanente. Desaparece solo a los 6 s o con un deslizamiento lateral.
  const syncFeedbackSwipeRef = useRef<{ startX: number; startY: number } | null>(null);
  const [syncFeedbackOffset, setSyncFeedbackOffset] = useState(0);
  function onSyncFeedbackTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    if (!touch) return;
    syncFeedbackSwipeRef.current = { startX: touch.clientX, startY: touch.clientY };
  }
  function onSyncFeedbackTouchMove(event: React.TouchEvent) {
    const start = syncFeedbackSwipeRef.current;
    if (!start) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) >= Math.abs(dy)) setSyncFeedbackOffset(dx);
  }
  function onSyncFeedbackTouchEnd(event: React.TouchEvent) {
    const start = syncFeedbackSwipeRef.current;
    syncFeedbackSwipeRef.current = null;
    setSyncFeedbackOffset(0);
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) setSyncFeedback(null);
  }
  function onNoticeTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    if (!touch) return;
    noticeSwipeRef.current = { startX: touch.clientX, startY: touch.clientY };
  }
  function onNoticeTouchMove(event: React.TouchEvent) {
    const start = noticeSwipeRef.current;
    if (!start) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) >= Math.abs(dy)) setNoticeSwipeOffset(dx);
  }
  function onNoticeTouchEnd(event: React.TouchEvent) {
    const start = noticeSwipeRef.current;
    noticeSwipeRef.current = null;
    setNoticeSwipeOffset(0);
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) setNotice(null);
  }
  const [recentChanges, setRecentChanges] = useState<RecentChange[]>(() => readRecentChanges());
  const [peekRecentKey, setPeekRecentKey] = useState<string | null>(null);
  const [dayRailCollapsed, setDayRailCollapsed] = useState(false);
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  // Undo/Redo hasta 10 pasos (punto 4). La pila vive en un ref y un
  // contador de versión fuerza el re-render de los botones.
  const historyRef = useRef<HistoryStack>(createHistoryStack());
  const [, setHistoryVersion] = useState(0);
  const refreshHistory = () => setHistoryVersion((value) => value + 1);
  // Memoria de los ciclos de swipe por fila (punto 5): color base de
  // derecha y color previo a naranja de izquierda. Solo de sesión.
  const swipeMemoryRef = useRef(new Map<string, SwipeMemory>());
  const swipeGestureRef = useRef<{ key: string; startX: number; startY: number; pointerId: number } | null>(null);
  const [swipeOffsetKey, setSwipeOffsetKey] = useState<string | null>(null);
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  // Notas guardadas en esta sesión (optimistas) hasta que la hoja las
  // vuelva a traer al sincronizar (punto 6).
  const [notasLocales, setNotasLocales] = useState<Record<string, string>>({});
  const [savingNotaKey, setSavingNotaKey] = useState<string | null>(null);
  // Armar vuelta (punto 7): confirmación rápida + ejecución en Sheets.
  const [confirmArmar, setConfirmArmar] = useState(false);
  const [armandoVuelta, setArmandoVuelta] = useState(false);
  const publishQueueRef = useRef(new Map<string, Promise<number | null>>());
  const publishedRevisionRef = useRef(new Map<string, number>());
  const syncPendingPaintActionRef = useRef<() => void>(() => undefined);
  const [syncingBatch, setSyncingBatch] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);
  useEffect(() => {
    if (!syncFeedback) return;
    const timer = window.setTimeout(() => setSyncFeedback(null), 6000);
    return () => window.clearTimeout(timer);
  }, [syncFeedback]);
  const [resolvingConflicts, setResolvingConflicts] = useState<Set<string>>(new Set());
  const [discardingKeys, setDiscardingKeys] = useState<Set<string>>(new Set());
  const [confirmDiscardKey, setConfirmDiscardKey] = useState<string | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const dayBarRef = useRef<HTMLDivElement | null>(null);
  const filterZoneVisibleRef = useRef(false);
  const [compact, setCompact] = useState(false);
  const [compactBarVisible, setCompactBarVisible] = useState(false);
  const liveRevisionRef = useRef(new Map<string, number>());
  const pendingWriteCountRef = useRef(new Map<string, number>());
  const holdTimerRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);
  const suppressClickRef = useRef(false);

  useEffect(() => {
    setDayRailCollapsed(window.sessionStorage.getItem(DAY_RAIL_COLLAPSED_KEY) === "true");
  }, []);

  function updateRecentChange(change: RecentChange) {
    setRecentChanges((current) => {
      const next = [change, ...current.filter((item) => item.operationId !== change.operationId)].slice(0, 10);
      window.sessionStorage.setItem(RECENT_CHANGES_KEY, JSON.stringify(next));
      return next;
    });
  }

  const currentRail = useMemo(() => latestWorkWeek(page.days ?? []), [page.days]);
  const chosen = selectedDay || page.day || "";
  const chosenWeek = useMemo(() => {
    const indexed = (page.days ?? []).some((item) => item.id === chosen)
      ? page.days ?? []
      : page.day === chosen
        ? [...(page.days ?? []), { id: chosen, label: chosen, count: page.rows.length }]
        : page.days ?? [];
    return chosen ? workWeekDays(indexed, chosen) : [];
  }, [chosen, page.day, page.days, page.rows.length]);
  const previousWeek = useMemo(() => chosen ? workWeekDays(page.days ?? [], chosen, -1) : [], [chosen, page.days]);
  const nextWeek = useMemo(() => chosen ? workWeekDays(page.days ?? [], chosen, 1) : [], [chosen, page.days]);
  const rail = chosenWeek.length ? chosenWeek : currentRail;
  const ready = !selectedDay || selectedDay === page.day;
  const railIndex = Math.max(0, rail.findIndex((item) => item.id === chosen));

  useEffect(() => {
    setRotulos(readFlags(ROTULO_KEY));
  }, []);

  useEffect(() => listenTransportDispatches(chosen, (items) => {
    setDespachos(new Set(items.filter((item) => item.done).map((item) => `${chosen}|${item.transport}`)));
  }, (error) => {
    console.error("No se pudo sincronizar el despacho de transportes", error);
  }), [chosen]);

  useEffect(() => {
    const node = dayBarRef.current;
    if (!node) return;
    const headerBottom = document.querySelector<HTMLElement>(".app-header")?.getBoundingClientRect().bottom ?? 0;
    const topInset = Math.max(0, Math.ceil(headerBottom));
    const observer = new IntersectionObserver(([entry]) => {
      const filterZoneVisible = entry.isIntersecting;
      filterZoneVisibleRef.current = filterZoneVisible;
      setCompact(!filterZoneVisible);
      if (filterZoneVisible) setCompactBarVisible(false);
    }, {
      rootMargin: `${topInset ? `-${topInset}px` : "0px"} 0px 0px 0px`,
      threshold: 0,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = dayBarRef.current;
    if (!node) return;
    const scrollRoot = document.scrollingElement ?? document.documentElement;
    let previousScrollY = scrollRoot.scrollTop || window.scrollY;
    let frameId: number | null = null;
    const onScroll = () => {
      if (frameId !== null) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        const currentScrollY = scrollRoot.scrollTop || window.scrollY;
        const scrollingUp = currentScrollY < previousScrollY;
        setCompactBarVisible((currentlyVisible) => compactContextVisibilityAfterScroll(
          currentlyVisible,
          scrollingUp,
          filterZoneVisibleRef.current,
          currentScrollY,
        ));
        previousScrollY = currentScrollY;
      });
    };
    document.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("scroll", onScroll);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, []);

  useEffect(() => {
    const rail = railRef.current;
    const node = rail?.querySelector<HTMLElement>("[data-current='true']");
    if (!rail || !node) return;
    const railRect = rail.getBoundingClientRect();
    const nodeRect = node.getBoundingClientRect();
    const left = rail.scrollLeft + nodeRect.left - railRect.left - (rail.clientWidth - nodeRect.width) / 2;
    rail.scrollTo({ left: Math.max(0, left), behavior: "smooth" });
  }, [chosen]);

  useEffect(() => {
    setPending((current) => {
      const next = { ...current };
      let changed = false;
      for (const row of page.rows as Envio[]) {
        const key = envioKey(row);
        const local = next[key];
        const publishedRevision = publishedRevisionRef.current.get(envioIdentityKey(row));
        if (!local || publishedRevision === undefined || row.liveRevision === undefined) continue;
        if (row.liveRevision > publishedRevision || (row.liveRevision === publishedRevision && row.marcaHoja === local.color && row.etiquetadoHoja === local.tagged)) {
          delete next[key];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [page.rows]);

  useEffect(() => {
    setSelected(null);
    setSelectedSku("");
  }, [facet]);

  useEffect(() => {
    setSelectedSku("");
    setPeekRecentKey(null);
  }, [chosen]);

  useEffect(() => {
    setPending({});
    liveRevisionRef.current.clear();
    pendingWriteCountRef.current.clear();
    publishedRevisionRef.current.clear();
    publishQueueRef.current.clear();
    swipeMemoryRef.current.clear();
    setConfirmArmar(false);
  }, [chosen]);

  useEffect(() => {
    setSelected(null);
  }, [selectedSku]);

  const viewed = useMemo(() => {
    return (page.rows as Envio[]).map((row) => {
      const key = envioKey(row);
      const local = pending[key];
      const sheetColor = row.marcaHoja ?? null;
      return {
        key,
        identityKey: envioIdentityKey(row),
        source: row,
        cliente: row.cliente,
        mueble: row.mueble,
        trans: row.trans,
        estado: row.estado,
        venta: row.venta,
        grupo: row.grupo,
        viaje: row.viaje,
        vuelta: row.vuelta,
        marcaHoja: sheetColor,
        etiquetadoHoja: row.etiquetadoHoja,
        resalte: row.resalte,
        units: quantityFromMueble(row.mueble),
        muebles: mueblesFromMueble(row.mueble),
        color: local ? local.color : sheetColor,
        tagged: local ? local.tagged : row.etiquetadoHoja,
        sheetRow: row.sheetRow,
        nota: notasLocales[key] ?? row.nota ?? "",
      } satisfies ViewRow;
    });
  }, [page.rows, pending, notasLocales]);

  const repeatedScope = viewed;

  const furnitureOptions = useMemo(() => {
    const options = new Map<string, { sku: string; mueble: string; units: number; markedUnits: number; missingUnits: number; mark: string | null }>();
    for (const row of repeatedScope) {
      if (isPieceOrder(row.mueble)) continue;
      for (const product of furnitureSkuItems(row.mueble)) {
        const sku = skuKey(product.sku);
        const current = options.get(sku);
        if (current) {
          current.units += product.units;
          if (row.color) current.markedUnits += product.units;
          else current.missingUnits += product.units;
        } else {
          options.set(sku, {
            sku: product.sku,
            mueble: product.mueble,
            units: product.units,
            markedUnits: row.color ? product.units : 0,
            missingUnits: row.color ? 0 : product.units,
            mark: row.color,
          });
        }
      }
    }
    return [...options.entries()]
      .filter(([, item]) => item.units >= 2 && item.missingUnits > 0)
      .sort((a, b) => b[1].units - a[1].units || a[1].sku.localeCompare(b[1].sku, "es"));
  }, [repeatedScope]);

  const repeatedCount = furnitureOptions.length;

  const selectedOption = furnitureOptions.find(([sku]) => sku === selectedSku)?.[1];
  useEffect(() => {
    if (selectedSku && !selectedOption) setSelectedSku("");
  }, [selectedSku, selectedOption]);

  const transportScopeKeys = useMemo(() => {
    if (facet === "todos") return null;
    return new Set(
      viewed
        .filter((row) => transporteVista(row) === facet)
        .map((row) => row.key),
    );
  }, [viewed, facet]);

  const filteredScope = useMemo(() => viewed.filter((row) => {
    if (selectedSku && skuKey(extractSku(row.mueble)) !== selectedSku) return false;
    if (transportScopeKeys && !transportScopeKeys.has(row.key)) return false;
    return matchesLoose(query, [row.cliente, row.mueble, row.trans]);
  }), [viewed, selectedSku, transportScopeKeys, query]);
  // Mantener una segunda guarda exacta evita que una transición de estado
  // vuelva a incorporar filas de otro viaje.
  const visibleFiltered = useMemo(
    () => filteredScope.filter((row) => {
      if (facet !== "todos" && transporteVista(row) !== facet) return false;
      if (summaryFilter === "todos") return true;
      if (frozenKeys) return matchesFrozenFilter(row, frozenKeys);
      return matchesSummaryFilter(row, summaryFilter);
    }),
    [filteredScope, facet, summaryFilter, frozenKeys],
  );
  const selectedRows = selectedSku
    ? repeatedScope.filter((row) => !isPieceOrder(row.mueble) && furnitureSkuItems(row.mueble).some((product) => skuKey(product.sku) === selectedSku))
    : [];
  const resultUnits = filteredScope.reduce((total, row) => total + row.units, 0);
  const taggedUnits = filteredScope.filter((row) => row.tagged === true).length;
  const untaggedUnits = filteredScope.filter((row) => row.tagged === false).length;
  const stateCounts = MARKS.map((mark) => ({
    ...mark,
    units: filteredScope.filter((row) => row.color === mark.id).length,
  })).filter((mark) => mark.units > 0);
  const unmarkedUnits = filteredScope.filter((row) => row.color === null).length;

  const truck = facet === "todos" ? "" : facet.split(" · ")[0];
  const transportRows = !truck
    ? []
    : viewed.filter((row) => transportScopeKeys?.has(row.key) ?? false);
  const sheetOrderedTransportRows = transportRows.every((row) => row.sheetRow > 0)
    ? [...transportRows].sort((a, b) => a.sheetRow - b.sheetRow)
    : transportRows;
  const categoryOrderedTransportRows = [...sheetOrderedTransportRows]
    .map((row, index) => ({ row, index, rank: skuCategoryRank(row.mueble), category: skuCategorySortLabel(row.mueble) }))
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER)
      || a.category.localeCompare(b.category, "es", { sensitivity: "base", numeric: true })
      || a.index - b.index)
    .map(({ row }) => row);
  const sequence = categoryOrder ? categoryOrderedTransportRows : sheetOrderedTransportRows;
  const rank = new Map(sequence.map((row, index) => [row.key, index]));
  const sorted = [...visibleFiltered].sort((a, b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  const recentPeekRow = peekRecentKey ? viewed.find((row) => row.key === peekRecentKey) : undefined;
  const shown = peekRecentKey && recentPeekRow ? [recentPeekRow] : sorted.slice(0, limit);
  const packNumbers = new Map(sorted.map((row, index) => [row.key, index + 1]));
  const packing = facet !== "todos";
  const renderScopeKey = [chosen, facet, query, summaryFilter, selectedSku, limit].join("\u001f");

  function toggleFlag(key: string, current: Set<string>, set: (value: Set<string>) => void, storage: string) {
    if (storage === ROTULO_KEY) onActivity("confirmando rotulación");
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set(next);
    writeFlags(storage, next);
  }

  function toggleDispatch(day: string, transport: string) {
    const key = `${day}|${transport}`;
    const nextDone = !despachos.has(key);
    setDespachos((current) => {
      const next = new Set(current);
      if (nextDone) next.add(key);
      else next.delete(key);
      return next;
    });
    const updatedBy = actorEmail.slice(0, 254);
    void publishTransportDispatch({ day, transport, done: nextDone, updatedBy }).then((ok) => {
      if (!ok) throw new Error("No se pudo autenticar Firebase para guardar el despacho.");
    }).catch((error) => {
      console.error("No se pudo guardar el despacho del transporte", error);
      setDespachos((current) => {
        const rollback = new Set(current);
        if (nextDone) rollback.delete(key);
        else rollback.add(key);
        return rollback;
      });
      setNotice("No se pudo sincronizar el despacho entre usuarios. Revisá la conexión e intentá de nuevo.");
    });
  }

  function toggleSummaryFilter(filter: string) {
    if (summaryFilter === filter) {
      setSummaryFilter("todos");
      setFrozenKeys(null);
      return;
    }
    setSummaryFilter(filter);
    setFrozenKeys(new Set(filteredScope.filter((row) => matchesSummaryFilter(row, filter)).map((row) => row.key)));
  }

  async function ejecutarArmarVuelta() {
    if (!puedeArmarVuelta || armandoVuelta) return;
    setArmandoVuelta(true);
    setNotice(null);
    try {
      const authToken = await getAuthorizedGoogleIdToken();
      const result = await armarVuelta({
        data: {
          authToken,
          titulo: proximaVueltaTitulo,
          filas: grupoActual.map((row) => ({
            row: row.sheetRow,
            cliente: row.cliente,
            mueble: row.mueble,
            trans: row.trans,
            venta: row.venta,
            tildada: rotulos.has(row.key),
          })),
        },
      });
      if (!result.ok) {
        setNotice(`No se pudo armar la vuelta: ${result.error}`);
        return;
      }
      setConfirmArmar(false);
      // Los tildes solo sirven para separar la vuelta: una vez armada,
      // se destilda todo el grupo (persisten los de otros días).
      const grupoKeys = new Set(grupoActual.map((row) => row.key));
      setRotulos((current) => {
        const next = new Set(current);
        for (const key of grupoKeys) next.delete(key);
        writeFlags(ROTULO_KEY, next);
        return next;
      });
      const destino = derivedTransportLabel(truck || facet, proximaVueltaN);
      setNotice(`Vuelta armada: ${result.tildadas.length} pedido(s) quedaron y ${result.noTildadas.length} pasaron a “${destino}”. La fila azul ya está en la hoja.`);
      onRefresh(true);
      onFacet(destino);
    } catch (error) {
      setNotice(error instanceof Error && error.message ? `No se pudo armar la vuelta: ${error.message}` : "No se pudo armar la vuelta. Revisá la conexión e intentá de nuevo.");
    } finally {
      setArmandoVuelta(false);
    }
  }

  const frozenActive = summaryFilter !== "todos" && frozenKeys !== null;

  // Punto 7: próxima vuelta según el filtro de transporte activo. El
  // botón vive junto al filtro de ordenamiento y solo aparece dentro de
  // un transporte concreto (no en "Todos").
  const activeVuelta = useMemo(() => {
    if (facet === "todos") return "";
    const row = viewed.find((candidate) => transporteVista(candidate) === facet);
    return row?.vuelta ?? "";
  }, [facet, viewed]);
  const proximaVueltaN = nextVueltaNumber(activeVuelta);
  const proximaVueltaTitulo = vueltaTitle(proximaVueltaN);
  const grupoActual = useMemo(() => {
    if (facet === "todos") return [];
    return viewed
      .filter((row) => transporteVista(row) === facet && row.sheetRow > 0 && !isRetiro(row))
      .sort((a, b) => a.sheetRow - b.sheetRow);
  }, [facet, viewed]);
  const tildadosGrupo = grupoActual.filter((row) => rotulos.has(row.key)).length;
  const puedeArmarVuelta = facet !== "todos" && grupoActual.length >= 2 && tildadosGrupo > 0 && tildadosGrupo < grupoActual.length;

  useEffect(() => {
    setCategoryOrder(false);
  }, [facet, chosen]);

  function bandOf(row: ViewRow) {
    return row.vuelta;
  }
  const active = viewed.find((row) => row.key === selected) ?? null;
  // Pendientes revisables: una entrada por identidad, con el color
  // deseado (app) vs. el de la hoja. Es la misma condición que usa el
  // contador, pero deduplicada y con autor/fecha para poder auditar
  // antes de sincronizar (y descartar lo dudoso sin pintar en Sheets).
  const pendingRows = (() => {
    const byIdentity = new Map<string, ViewRow>();
    for (const row of viewed) {
      const isPending = row.source.liveStatus !== "conflicto" && (
        row.source.liveDirty === true
        || Boolean(pending[row.key] && (row.source.liveStatus !== "confirmado" || row.source.liveRevision !== publishedRevisionRef.current.get(row.identityKey)))
      );
      if (isPending && !byIdentity.has(row.identityKey)) byIdentity.set(row.identityKey, row);
    }
    return [...byIdentity.values()];
  })();
  const syncPendingCount = pendingRows.length;
  const conflictRows = viewed.filter((row) => row.source.liveStatus === "conflicto");

  function remember(row: ViewRow, color: string | null, tagged: boolean) {
    const previousRevision = liveRevisionRef.current.get(row.key) ?? 0;
    const revision = Math.max(Date.now() * 1000, previousRevision + 1);
    const operationId = `${row.identityKey}|LOCAL:${revision}`;
    liveRevisionRef.current.set(row.key, revision);
    const prior = pending[row.key];
    const baseColor = prior?.baseColor ?? (row.source.liveDirty ? row.source.liveBaseColor ?? null : row.marcaHoja);
    const baseTagged = prior?.baseTagged ?? (row.source.liveDirty ? row.source.liveBaseTagged === true : row.etiquetadoHoja);
    const baseSheetRevision = prior?.baseSheetRevision ?? row.source.liveBaseSheetRevision ?? row.source.sheetRevision ?? 0;
    setPending((current) => ({
      ...current,
      [row.key]: { color, tagged, baseColor, baseTagged, baseSheetRevision, revision, operationId },
    }));
    return { revision, operationId, baseColor, baseTagged, baseSheetRevision };
  }

  function persist(row: ViewRow, color: string | null, tagged: boolean, origin: { kind?: "normal" | "undo" | "redo" } = {}) {
    if (isRetiro(row)) return;
    if (row.source.liveStatus === "conflicto") {
      setNotice("Este envío tiene un conflicto con Sheets. Elegí primero si conservar el estado de la app o aceptar el de la hoja.");
      return;
    }
    if (viewed.filter((candidate) => candidate.identityKey === row.identityKey).length !== 1) {
      setNotice("No se distingue de forma única este pedido en Sheets. Revisá cliente, mueble, transporte y venta antes de cambiarlo.");
      return;
    }
    onActivity("haciendo un cambio de estado");
    setSavingKeys((current) => new Set(current).add(row.key));
    pendingWriteCountRef.current.set(row.key, (pendingWriteCountRef.current.get(row.key) ?? 0) + 1);
    setNotice(null);
    setSyncFeedback(null);
    const { revision, operationId, baseColor, baseTagged, baseSheetRevision } = remember(row, color, tagged);
    const stateId = liveStateIdForRow(row.identityKey);
    const actor = actorEmail.trim().slice(0, 254);
    const updatedBy = actor || "usuario";
    const recentChange: RecentChange = {
      operationId,
      rowKey: row.key,
      day: row.source.day,
      cliente: row.cliente,
      mueble: row.mueble,
      venta: row.venta,
      sheetRow: row.sheetRow,
      beforeColor: row.color,
      beforeTagged: row.tagged,
      afterColor: color,
      afterTagged: tagged,
      status: "pendiente",
      at: Date.now(),
      kind: origin.kind ?? "normal",
    };
    updateRecentChange(recentChange);
    // Los cambios normales entran a la pila Undo/Redo; los retrocesos ya
    // movieron el cursor en undoCurrent/redoCurrent y no se duplican.
    if (!origin.kind || origin.kind === "normal") {
      historyRef.current = pushHistoryStep(historyRef.current, {
        operationId,
        rowKey: row.key,
        beforeColor: row.color,
        beforeTagged: row.tagged,
        afterColor: color,
        afterTagged: tagged,
      });
      refreshHistory();
    }
    const changedStatus = row.color !== color;
    const changedTagged = row.tagged !== tagged;
    const priorTask = publishQueueRef.current.get(row.identityKey) ?? Promise.resolve(null);
    const task = priorTask.catch(() => null).then(async () => {
      const firebase = await import("@/lib/firebase-sync");
      const originSessionId = typeof window !== "undefined"
        ? window.sessionStorage.getItem("pys-presence-session")?.slice(0, 160) || undefined
        : undefined;
      return firebase.publishLiveState({
        stateId,
        rowKey: row.identityKey,
        sheetRow: row.sheetRow,
        day: row.source.day,
        cliente: row.cliente,
        mueble: row.mueble,
        trans: row.trans,
        venta: row.venta,
        color,
        tagged,
        status: "pendiente",
        dirty: true,
        baseColor,
        baseTagged,
        baseSheetRevision,
        updatedBy,
        originSessionId,
        sheetRevision: baseSheetRevision,
        ...(changedStatus && actor ? { statusChangedBy: actor, statusChangedAt: Date.now() } : {}),
        ...(changedTagged && actor ? { taggedChangedBy: actor, taggedChangedAt: Date.now() } : {}),
      });
    }).catch((error) => {
      console.error("No se pudo publicar el estado pendiente en Firebase", error);
      return null;
    });
    publishQueueRef.current.set(row.identityKey, task);
    void task.then((publishedRevision) => {
      if (publishedRevision !== null) {
        publishedRevisionRef.current.set(row.identityKey, publishedRevision);
      } else {
        setNotice("No se pudo compartir el estado en tiempo real. El cambio permanece visible en esta sesión; revisá la conexión.");
      }
    }).finally(() => {
      if (publishQueueRef.current.get(row.identityKey) === task) publishQueueRef.current.delete(row.identityKey);
      const remaining = Math.max(0, (pendingWriteCountRef.current.get(row.key) ?? 1) - 1);
      if (remaining > 0) pendingWriteCountRef.current.set(row.key, remaining);
      else {
        pendingWriteCountRef.current.delete(row.key);
        if (liveRevisionRef.current.get(row.key) === revision) {
          onActivity("inactivo");
          setSavingKeys((current) => {
            const next = new Set(current);
            next.delete(row.key);
            return next;
          });
        }
      }
    }).catch(() => undefined);
  }

  async function syncPendingPaints() {
    if (syncingBatch || !ready || syncPendingCount === 0) return;
    setSyncingBatch(true);
    onScriptTaskChange(1);
    setSyncFeedback(null);
    setNotice(null);
    let applied = 0;
    let conflicts = 0;
    let failed = 0;
    let rebased = 0;
    let stage: "publicar" | "snapshot" | "lote" | "confirmar" = "publicar";
    try {
      await Promise.all([...publishQueueRef.current.values()].map((task) => task.catch(() => null)));
      const candidates: PendingPaintState[] = [];
      // Dos clases de pendientes sin revisión CAS publicable:
      //  a) locales de esta sesión que nunca llegaron a Firebase
      //     (`pending` en memoria: se pierde al recargar/cerrar).
      //  b) legacy ya guardados en Firestore por sesiones anteriores pero
      //     sin `revision` (documentos pre-CAS): tras recargar no hay
      //     `pending` local, pero la fila fusionada sí trae liveDirty y el
      //     color deseado (marcaHoja sobrescrito por el overlay). Antes
      //     estos caían en `failed += 1` sin republicarse nunca: el botón
      //     contaba 6 pendientes eternos ("aún no llegaron a Firebase")
      //     aunque ya estaban en Firebase, solo que sin revisión.
      // Ambos se republican abajo con publishLiveState (anterior + 1, o
      // >= 1 si es legacy/nuevo) y entran como candidatos al lote.
      const unpublished: Array<{
        source: Envio;
        identityKey: string;
        stateId: string;
        color: string | null;
        tagged: boolean;
        // Base registrada al momento del cambio (local o del estado vivo).
        // `hasBase` distingue "base = null/false porque así era la hoja"
        // de "el documento legacy nunca guardó base" (undefined): en el
        // segundo caso no se puede comparar contra la hoja fresca y el
        // candidato se arma recién tras el snapshot (ver abajo).
        baseColor: string | null;
        baseTagged: boolean;
        baseSheetRevision: number;
        hasBase: boolean;
      }> = [];
      const sourceRows = page.rows as Envio[];
      for (const source of sourceRows) {
        const rowKey = envioKey(source);
        const local = pending[rowKey];
        const identityKey = envioIdentityKey(source);
        const publishedRevision = publishedRevisionRef.current.get(identityKey);
        const sourceRevision = source.liveRevision;
        const isCurrentPending = source.liveDirty === true || Boolean(local && (source.liveStatus !== "confirmado" || sourceRevision !== publishedRevision));
        if (!isCurrentPending || source.liveStatus === "conflicto") continue;
        const revision = Math.max(sourceRevision ?? 0, publishedRevision ?? 0);
        if (!Number.isSafeInteger(revision) || revision < 1) {
          // Sin revisión: recuperar tanto el pendiente local de esta
          // sesión como el legacy de Firestore (liveStateId presente).
          // Se republica con el color deseado ya fusionado en la fila
          // (local si existe; si no, marcaHoja/etiquetadoHoja del
          // overlay) y la base que traiga el estado vivo.
          // La venta puede venir vacía (envíos sin número de venta): la
          // identidad igual es única por día/cliente/mueble/trans y el
          // script la trata como comodín. No descartar por venta vacía.
          if (!source.day?.trim() || !source.cliente?.trim() || !source.mueble?.trim()) { failed += 1; continue; }
          const recoverColor = local ? local.color : source.marcaHoja;
          const hasBase = Boolean(local) || source.liveBaseColor !== undefined || source.liveBaseTagged !== undefined || source.liveBaseSheetRevision !== undefined;
          unpublished.push({
            source,
            identityKey,
            stateId: source.liveStateId ?? liveStateIdForRow(identityKey),
            color: typeof recoverColor === "string" && recoverColor ? recoverColor : null,
            tagged: (local ? local.tagged : source.etiquetadoHoja) === true,
            baseColor: (() => { const b = local ? local.baseColor : source.liveBaseColor; return typeof b === "string" && b ? b : null; })(),
            baseTagged: (local ? local.baseTagged : source.liveBaseTagged) === true,
            baseSheetRevision: local ? local.baseSheetRevision ?? source.sheetRevision ?? 0 : source.liveBaseSheetRevision ?? source.sheetRevision ?? 0,
            hasBase,
          });
          continue;
        }
        const useLocal = Boolean(local && (sourceRevision === undefined || publishedRevision === undefined || sourceRevision <= publishedRevision));
        const color = useLocal ? local!.color : source.marcaHoja;
        const safeColor = typeof color === "string" && color ? color : null;
        const tagged = (useLocal ? local!.tagged : source.etiquetadoHoja) === true;
        if (!source.day?.trim() || !source.cliente?.trim() || !source.mueble?.trim()) { failed += 1; continue; }
        candidates.push({
          // Si el overlay encontró el documento por fallback legacy, su ID
          // real puede diferir del recalculado: liquidar/pintar contra el
          // documento correcto.
          stateId: source.liveStateId ?? liveStateIdForRow(identityKey),
          rowKey: identityKey,
          day: source.day,
          cliente: source.cliente,
          mueble: source.mueble,
          trans: source.trans?.trim() ? source.trans : "SIN TRANSPORTE",
          venta: source.venta,
          revision,
          color: safeColor,
          tagged,
          baseColor: (() => { const b = useLocal ? local!.baseColor : source.liveBaseColor; return typeof b === "string" && b ? b : null; })(),
          baseTagged: (useLocal ? local!.baseTagged : source.liveBaseTagged) === true,
          baseSheetRevision: useLocal ? local!.baseSheetRevision : source.liveBaseSheetRevision ?? source.sheetRevision ?? 0,
        });
      }
      // Recuperación: republicar pendientes locales sin revisión en Firebase
      // y sumarlos como candidatos con la revisión recién obtenida.
      // Los legacy sin base registrada no se publican todavía: su base se
      // resuelve contra el snapshot fresco más abajo (si la hoja ya tiene
      // el color deseado, se liquida; si no, se republica tomando la hoja
      // actual como base). Publicarlos con base null/false inventada los
      // marcaría como conflicto falso en planPendingPaints.
      const publishErrors: string[] = [];
      const recoveredLegacyNoBase: typeof unpublished = [];
      const recoverable = unpublished.filter((item) => {
        if (item.hasBase) return true;
        recoveredLegacyNoBase.push(item);
        return false;
      });
      if (recoverable.length) {
        stage = "publicar";
        const firebaseRecovery = await import("@/lib/firebase-sync");
        const recoveryActor = actorEmail.trim().slice(0, 254) || "usuario";
        for (const item of recoverable) {
          const source = item.source;
          const published = await firebaseRecovery.publishLiveState({
            stateId: item.stateId,
            rowKey: item.identityKey,
            sheetRow: source.sheetRow,
            day: source.day,
            cliente: source.cliente,
            mueble: source.mueble,
            trans: source.trans?.trim() ? source.trans : "SIN TRANSPORTE",
            venta: source.venta,
            color: item.color,
            tagged: item.tagged,
            status: "pendiente",
            dirty: true,
            baseColor: item.baseColor,
            baseTagged: item.baseTagged,
            baseSheetRevision: item.baseSheetRevision,
            updatedBy: recoveryActor,
            sheetRevision: item.baseSheetRevision,
          }).catch((error) => {
            const code = (error as { code?: unknown })?.code;
            const message = error instanceof Error ? error.message : String(error);
            console.error("No se pudo republicar el estado pendiente en Firebase", code, message, error);
            publishErrors.push(typeof code === "string" && code ? `${code}: ${message}` : message);
            return null;
          });
          if (published === null || !Number.isSafeInteger(published) || published < 1) { failed += 1; continue; }
          publishedRevisionRef.current.set(item.identityKey, published);
          candidates.push({
            stateId: item.stateId,
            rowKey: item.identityKey,
            day: source.day,
            cliente: source.cliente,
            mueble: source.mueble,
            trans: source.trans?.trim() ? source.trans : "SIN TRANSPORTE",
            venta: source.venta,
            revision: published,
            color: item.color,
            tagged: item.tagged,
            baseColor: item.baseColor,
            baseTagged: item.baseTagged,
            baseSheetRevision: item.baseSheetRevision,
          });
        }
      }
      if (!candidates.length && !recoveredLegacyNoBase.length) {
        const detail = publishErrors[0] ? ` Detalle: ${publishErrors[0].slice(0, 240)}` : "";
        setSyncFeedback(failed ? `No se sincronizó: ${failed} estado(s) aún no llegaron a Firebase.${detail}` : "No hay estados pendientes para este día.");
        return;
      }

      const authToken = await getAuthorizedGoogleIdToken();
      stage = "snapshot";
      // Solo el día en pantalla: el snapshot del libro completo hacía
      // cortar a Google por inactividad antes de llegar al lote.
      const snapshotDay = (selectedDay || page.day || "").trim() || undefined;
      const snapshot = await loadEnvioSnapshot({ data: { fresh: true, authToken, ...(snapshotDay ? { day: snapshotDay } : {}) } });
      const sheetRows: SheetPaintSnapshot[] = snapshot.rows.map((row) => ({
        day: row.day, cliente: row.cliente, mueble: row.mueble, trans: row.trans?.trim() ? row.trans : "SIN TRANSPORTE", venta: row.venta,
        sheetRow: row.sheetRow, color: typeof row.marcaHoja === "string" && row.marcaHoja ? row.marcaHoja : null, tagged: row.etiquetadoHoja === true,
        sheetRevision: row.sheetRevision,
      }));
      // Legacy sin base registrada: resolver contra la hoja fresca.
      // - Hoja ya tiene el color deseado -> candidato con base = hoja
      //   (planPendingPaints lo liquida como alreadyApplied).
      // - Hoja distinta -> candidato con base = hoja actual: el lote
      //   pinta el color deseado sin pisar un cambio manual posterior
      //   sin detectar, porque la comparación es contra el snapshot de
      //   este mismo intento. Se republica primero para que exista en
      //   Firebase con revisión CAS (updatedBy = usuario actual: las
      //   reglas exigen updatedBy == email del que escribe; el autor
      //   original queda en statusChangedBy/taggedChangedBy).
      if (recoveredLegacyNoBase.length) {
        stage = "publicar";
        const firebaseRecovery = await import("@/lib/firebase-sync");
        const recoveryActor = actorEmail.trim().slice(0, 254) || "usuario";
        const sheetByIdentity = new Map<string, SheetPaintSnapshot[]>();
        for (const row of sheetRows) {
          const key = envioIdentityKey(row);
          sheetByIdentity.set(key, [...(sheetByIdentity.get(key) ?? []), row]);
        }
        for (const item of recoveredLegacyNoBase) {
          const matches = sheetByIdentity.get(item.identityKey) ?? [];
          if (matches.length !== 1) { failed += 1; continue; }
          const sheet = matches[0]!;
          const published = await firebaseRecovery.publishLiveState({
            stateId: item.stateId,
            rowKey: item.identityKey,
            sheetRow: sheet.sheetRow,
            day: item.source.day,
            cliente: item.source.cliente,
            mueble: item.source.mueble,
            trans: item.source.trans?.trim() ? item.source.trans : "SIN TRANSPORTE",
            venta: item.source.venta,
            color: item.color,
            tagged: item.tagged,
            status: "pendiente",
            dirty: true,
            baseColor: sheet.color,
            baseTagged: sheet.tagged,
            baseSheetRevision: sheet.sheetRevision ?? 0,
            updatedBy: recoveryActor,
            sheetRevision: sheet.sheetRevision ?? 0,
          }).catch((error) => {
            const code = (error as { code?: unknown })?.code;
            const message = error instanceof Error ? error.message : String(error);
            console.error("No se pudo republicar el estado legacy en Firebase", code, message, error);
            publishErrors.push(typeof code === "string" && code ? `${code}: ${message}` : message);
            return null;
          });
          if (published === null || !Number.isSafeInteger(published) || published < 1) { failed += 1; continue; }
          publishedRevisionRef.current.set(item.identityKey, published);
          candidates.push({
            stateId: item.stateId,
            rowKey: item.identityKey,
            day: item.source.day,
            cliente: item.source.cliente,
            mueble: item.source.mueble,
            trans: item.source.trans?.trim() ? item.source.trans : "SIN TRANSPORTE",
            venta: item.source.venta,
            revision: published,
            color: item.color,
            tagged: item.tagged,
            baseColor: sheet.color,
            baseTagged: sheet.tagged,
            baseSheetRevision: sheet.sheetRevision ?? 0,
          });
        }
        if (!candidates.length) {
          const detail = publishErrors[0] ? ` Detalle: ${publishErrors[0].slice(0, 240)}` : "";
          setSyncFeedback(failed ? `No se sincronizó: ${failed} estado(s) aún no llegaron a Firebase.${detail}` : "No hay estados pendientes para este día.");
          return;
        }
      }
      const plan = planPendingPaints(candidates, sheetRows);
      const firebase = await import("@/lib/firebase-sync");
      const actor = actorEmail.trim().slice(0, 254) || "usuario";
      const appliedItems = plan.filter((item) => item.kind === "apply");
      const appliedById = new Map(appliedItems.map((item) => [`${item.state.stateId}|REV:${item.state.revision}`, item.state]));

      for (const item of plan) {
        if (item.kind === "alreadyApplied") {
          const settled = await firebase.settleLiveState(item.state.stateId, item.state.revision, item.row.sheetRevision ?? item.state.baseSheetRevision ?? 0, item.state.color, item.state.tagged, actor);
          if (settled) applied += 1; else failed += 1;
        } else if (item.kind === "conflict") {
          const marked = await firebase.markLiveStateConflict(item.state.stateId, item.state.revision, {
            color: item.row.color, tagged: item.row.tagged, sheetRevision: item.row.sheetRevision,
            message: item.message,
          }, actor);
          if (marked) conflicts += 1; else failed += 1;
        } else if (item.kind === "missing" || item.kind === "ambiguous") {
          const marked = await firebase.markLiveStateConflict(item.state.stateId, item.state.revision, { message: item.message }, actor);
          if (marked) conflicts += 1; else failed += 1;
        }
      }

      // Tramos cortos: el script lee la hoja completa por operación y
      // Google corta la ejecución por inactividad si el lote es grande
      // ("Inactivity Timeout"). De a 5, y cada tramo con recuperación
      // propia: si Google corta uno, se reintenta UNA vez y el resto
      // sigue; un corte ya no aborta toda la sincronización. Los
      // operationId son idempotentes: lo ya pintado no se duplica.
      for (let start = 0; start < appliedItems.length; start += 5) {
        const chunk = appliedItems.slice(start, start + 5);
        stage = "lote";
        const buildBatchData = () => ({
          authToken,
          operations: chunk.map((item) => ({
            operationId: `${item.state.stateId}|REV:${item.state.revision}`,
            row: item.row.sheetRow,
            day: item.state.day,
            cliente: item.state.cliente,
            mueble: item.state.mueble,
            trans: item.state.trans?.trim() ? item.state.trans : "SIN TRANSPORTE",
            venta: item.state.venta,
            color: typeof item.state.color === "string" && item.state.color ? item.state.color : null,
            tagged: item.state.tagged === true,
            expectedColor: typeof item.state.baseColor === "string" && item.state.baseColor ? item.state.baseColor : null,
            expectedTagged: item.state.baseTagged === true,
            beforeColor: typeof item.state.baseColor === "string" && item.state.baseColor ? item.state.baseColor : null,
            beforeTagged: item.state.baseTagged === true,
          })),
        });
        let response: Awaited<ReturnType<typeof paintBatch>> | null = null;
        let batchError: unknown = null;
        for (let attempt = 0; attempt < 2 && !response; attempt++) {
          try {
            response = await paintBatch({ data: buildBatchData() });
          } catch (error) {
            batchError = error;
            console.error("Falló un tramo del lote batch de Envíos; se reintenta el tramo", error);
          }
        }
        if (!response) {
          failed += chunk.length;
          const detail = batchError instanceof Error && batchError.message && !batchError.message.trim().startsWith("<")
            ? ` Detalle: ${batchError.message.slice(0, 200)}`
            : "";
          setSyncFeedback(`No se confirmó un tramo del lote. Los estados siguen pendientes; podés reintentar.${detail}`);
          continue;
        }
        if (!response.ok) {
          failed += chunk.length;
          const detail = response.error && !response.error.trim().startsWith("<") ? ` Detalle: ${response.error.slice(0, 200)}` : "";
          setSyncFeedback(`No se confirmó un tramo del lote. Los estados siguen pendientes; podés reintentar.${detail}`);
          continue;
        }
        stage = "confirmar";
        const batchCounts = batchResultSummary(response.results);
        for (const result of response.results) {
          const state = appliedById.get(result.operationId);
          if (!state) { failed += 1; continue; }
          if (result.status === "applied" && typeof result.revision === "number") {
            const completed = await firebase.completeLiveStateBatch(state.stateId, state.revision, result.revision, state.color, state.tagged, actor);
            if (completed) {
              applied += 1;
              if (completed === "rebased") rebased += 1;
            } else failed += 1;
          } else if (result.status === "conflict" || result.status === "superseded") {
            const marked = await firebase.markLiveStateConflict(state.stateId, state.revision, {
              color: result.color, tagged: result.tagged, sheetRevision: result.revision,
              message: result.error || "Sheets cambió durante el pintado batch.",
            }, actor);
            if (marked) conflicts += 1; else failed += 1;
          } else if (result.status === "notFound") {
            const marked = await firebase.markLiveStateConflict(state.stateId, state.revision, { message: result.error || "El pedido desapareció antes de pintar." }, actor);
            if (marked) conflicts += 1; else failed += 1;
          } else failed += 1;
        }
        if (batchCounts.failed > 0) failed = Math.max(failed, batchCounts.failed);
      }
      setSyncFeedback(`${applied} pintado(s) en Sheets · ${rebased} edición(es) nueva(s) siguen pendientes · ${conflicts} conflicto(s) para resolver · ${failed} pendiente(s) por reintentar.`);
      if (conflicts) setNotice("Se detectaron cambios manuales en Sheets. Ningún estado conflictivo fue sobrescrito; elegí una resolución explícita.");
      onActivity("inactivo");
      onRefresh(true);
    } catch (error) {
      console.error("Falló la sincronización batch de Envíos", error);
      const rawDetail = error instanceof Error ? error.message : "";
      const detail = rawDetail && !rawDetail.trim().startsWith("<") ? ` (${rawDetail.slice(0, 240)})` : "";
      const stageMessage = stage === "snapshot"
        ? "No se pudo leer la hoja para verificar los cambios. Los estados siguen pendientes; podés reintentar."
        : stage === "lote"
          ? "No se confirmó el lote. Los estados siguen pendientes; podés reintentar con el mismo snapshot de estado."
          : stage === "confirmar"
            ? "El lote se envió, pero no se pudo confirmar todo en la app. Los estados siguen pendientes; podés reintentar."
            : "No se pudieron publicar los estados en tiempo real. Revisá la conexión y reintentá.";
      setSyncFeedback(`${stageMessage}${detail}`);
    } finally {
      setSyncingBatch(false);
      onScriptTaskChange(-1);
    }
  }

  syncPendingPaintActionRef.current = () => {
    void syncPendingPaints();
  };

  useEffect(() => {
    registerSyncAction(() => syncPendingPaintActionRef.current());
    return () => registerSyncAction(null);
  }, [registerSyncAction]);

  useEffect(() => {
    onSyncStatusChange({
      pendingCount: ready ? syncPendingCount : 0,
      conflictCount: ready ? conflictRows.length : 0,
      syncing: syncingBatch,
      ready,
    });
  }, [onSyncStatusChange, syncPendingCount, conflictRows.length, syncingBatch, ready]);

  useEffect(() => () => onSyncStatusChange(null), [onSyncStatusChange]);

  async function resolvePaintConflict(row: ViewRow, choice: "app" | "sheet") {
    const stateId = row.source.liveStateId;
    const revision = row.source.liveRevision;
    if (!stateId || !Number.isSafeInteger(revision)) return;
    setResolvingConflicts((current) => new Set(current).add(stateId));
    try {
      const firebase = await import("@/lib/firebase-sync");
      const nextRevision = await firebase.resolveLiveStateConflict(stateId, revision!, choice, actorEmail.trim().slice(0, 254) || "usuario");
      if (nextRevision === null) {
        setNotice("El estado cambió en otro dispositivo; actualizá la vista antes de resolver de nuevo.");
        return;
      }
      publishedRevisionRef.current.set(row.identityKey, nextRevision);
      setNotice(choice === "app" ? "Se conserva el estado compartido de la app y vuelve a quedar pendiente para Sheets." : "Se acepta en Firebase el estado manual de Sheets.");
      onActivity("inactivo");
    } catch (error) {
      console.error("No se pudo resolver el conflicto", error);
      setNotice("No se pudo guardar la resolución. Revisá la conexión e intentá otra vez.");
    } finally {
      setResolvingConflicts((current) => {
        const next = new Set(current);
        if (stateId) next.delete(stateId);
        return next;
      });
    }
  }

  /**
   * Descartar un cambio pendiente dudoso SIN pintar nada en Sheets:
   * Se lee el snapshot fresco de la hoja y se republica el estado vivo
   * con color = hoja actual (base = deseado = hoja), liquidándolo en el
   * acto como alreadyApplied/confirmado. No borra el documento (queda
   * auditable) y no requiere cambio de reglas: usa las transiciones ya
   * permitidas (pendiente/dirty y settle misma revisión). La fila
   * fusionada NO sirve como "hoja actual" porque el overlay ya la
   * sobrescribió con el color deseado.
   */
  async function discardPendingChange(row: ViewRow) {
    const identityKey = row.identityKey;
    setDiscardingKeys((current) => new Set(current).add(identityKey));
    setConfirmDiscardKey(null);
    try {
      const firebase = await import("@/lib/firebase-sync");
      const actor = actorEmail.trim().slice(0, 254) || "usuario";
      const authToken = await getAuthorizedGoogleIdToken();
      const snapshot = await loadEnvioSnapshot({ data: { fresh: true, authToken } });
      const sheetRow = snapshot.rows.find((candidate) => envioIdentityKey(candidate) === identityKey);
      if (!sheetRow) {
        setNotice("No se pudo descartar: el pedido ya no aparece en la lectura fresca de Sheets. Actualizá la vista y revisá el pendiente.");
        return;
      }
      const discardColor = typeof sheetRow.marcaHoja === "string" && sheetRow.marcaHoja ? sheetRow.marcaHoja : null;
      const discardTagged = sheetRow.etiquetadoHoja === true;
      const baseSheetRevision = sheetRow.sheetRevision ?? 0;
      const stateId = row.source.liveStateId ?? liveStateIdForRow(identityKey);
      const published = await firebase.publishLiveState({
        stateId,
        rowKey: identityKey,
        sheetRow: sheetRow.sheetRow,
        day: row.source.day,
        cliente: row.cliente,
        mueble: row.mueble,
        trans: row.source.trans?.trim() ? row.source.trans : "SIN TRANSPORTE",
        venta: row.source.venta,
        color: discardColor,
        tagged: discardTagged,
        status: "pendiente",
        dirty: true,
        baseColor: discardColor,
        baseTagged: discardTagged,
        baseSheetRevision,
        updatedBy: actor,
        sheetRevision: baseSheetRevision,
      });
      if (published === null || !Number.isSafeInteger(published) || published < 1) {
        setNotice("No se pudo descartar el cambio pendiente en Firebase. Revisá la conexión e intentá otra vez.");
        return;
      }
      publishedRevisionRef.current.set(identityKey, published);
      const settled = await firebase.settleLiveState(stateId, published, baseSheetRevision, discardColor, discardTagged, actor);
      if (!settled) {
        setNotice("El descarte quedó publicado pero no se pudo liquidar en Firebase; tocá Sincronizar para completarlo sin pintar en Sheets.");
        return;
      }
      setPending((current) => {
        const next = { ...current };
        delete next[row.key];
        return next;
      });
      setNotice("Cambio pendiente descartado: se conserva el estado actual de la hoja y no se pintó nada en Sheets.");
      onRefresh(true);
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      const message = error instanceof Error ? error.message : String(error);
      console.error("No se pudo descartar el cambio pendiente", code, message, error);
      setNotice(`No se pudo descartar el cambio pendiente${typeof code === "string" && code ? ` (${code}: ${message.slice(0, 160)})` : ""}. Revisá la conexión e intentá otra vez.`);
    } finally {
      setDiscardingKeys((current) => {
        const next = new Set(current);
        next.delete(identityKey);
        return next;
      });
    }
  }

  function open(row: ViewRow) {
    if (isRetiro(row)) return;
    setSelected(row.key);
  }

  function clearHold() {
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
  }

  function holdHandlers(row: ViewRow) {
    return {
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (event.button !== 0 || isRetiro(row)) return;
        clearHold();
        holdTriggeredRef.current = false;
        holdTimerRef.current = window.setTimeout(() => {
          holdTriggeredRef.current = true;
          holdTimerRef.current = null;
        }, 1000);
      },
      onPointerUp: () => {
        clearHold();
        if (holdTriggeredRef.current) {
          holdTriggeredRef.current = false;
          suppressClickRef.current = true;
          setAuditRow(row);
        }
      },
      onPointerCancel: () => {
        clearHold();
        holdTriggeredRef.current = false;
      },
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        if (Math.abs(event.movementX) + Math.abs(event.movementY) > 8) {
          clearHold();
          holdTriggeredRef.current = false;
        }
      },
      onContextMenu: (event: React.MouseEvent<HTMLElement>) => {
        event.preventDefault();
        setAuditRow(row);
      },
    };
  }

  function handleRowClick(row: ViewRow) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    open(row);
  }

  function undoRecentChange(change: RecentChange) {
    const current = viewed.find((row) => row.key === change.rowKey);
    if (!current || change.status !== "confirmado") return;
    if (current.color !== change.afterColor || current.tagged !== change.afterTagged) {
      setNotice("No se puede deshacer: otro cambio modificó este pedido. Actualizá la vista para ver su estado actual.");
      onRefresh(true);
      return;
    }
    persist(current, change.beforeColor, change.beforeTagged);
  }

  // Undo/Redo encadenable hasta 10 pasos (punto 4). El retroceso se
  // registra visualmente en el historial como kind "undo"/"redo".
  function undoCurrent() {
    const { stack, step } = popUndoStep(historyRef.current);
    if (!step) return;
    const current = viewed.find((row) => row.key === step.rowKey);
    if (!current || current.color !== step.afterColor || current.tagged !== step.afterTagged) {
      setNotice("No se puede retroceder: otro cambio modificó este pedido. Actualizá la vista para ver su estado actual.");
      onRefresh(true);
      return;
    }
    historyRef.current = stack;
    refreshHistory();
    persist(current, step.beforeColor, step.beforeTagged, { kind: "undo" });
    setNotice("Cambio retrocedido. Podés rehacerlo con Avanzar en el historial.");
  }

  function redoCurrent() {
    const { stack, step } = popRedoStep(historyRef.current);
    if (!step) return;
    const current = viewed.find((row) => row.key === step.rowKey);
    if (!current || current.color !== step.beforeColor || current.tagged !== step.beforeTagged) {
      setNotice("No se puede avanzar: otro cambio modificó este pedido. Actualizá la vista para ver su estado actual.");
      onRefresh(true);
      return;
    }
    historyRef.current = stack;
    refreshHistory();
    persist(current, step.afterColor, step.afterTagged, { kind: "redo" });
    setNotice("Cambio rehecho.");
  }

  // Guardar nota en la columna F (punto 6): optimista en la UI, escritura
  // directa a Sheets vía Apps Script. Si falla, se revierte lo optimista.
  async function saveRowNota(row: ViewRow, texto: string) {
    const limpia = texto.replace(/\s+/g, " ").trim().slice(0, 500);
    const previous = notasLocales[row.key] ?? row.source.nota ?? "";
    setNotasLocales((current) => ({ ...current, [row.key]: limpia }));
    setSavingNotaKey(row.key);
    try {
      const authToken = await getAuthorizedGoogleIdToken();
      const result = await saveNota({ data: { authToken, row: row.sheetRow, cliente: row.cliente, mueble: row.mueble, trans: row.trans, venta: row.venta, nota: limpia } });
      if (!result.ok) throw new Error(result.error);
      setNotice(limpia ? "Nota guardada en la hoja (columna F)." : "Nota eliminada de la hoja.");
    } catch (error) {
      setNotasLocales((current) => ({ ...current, [row.key]: previous }));
      setNotice(error instanceof Error && error.message ? `No se pudo guardar la nota: ${error.message}` : "No se pudo guardar la nota. Probá de nuevo.");
    } finally {
      setSavingNotaKey(null);
    }
  }

  // Swipe corto lateral (punto 5): Pointer Events con tope y rebote.
  // touch-action: pan-y deja pasar el scroll vertical (el navegador
  // cancela el gesto con pointercancel y no se aplica ningún estado).
  function swipeHandlers(row: ViewRow) {
    const disabled = isRetiro(row) || row.color === "cancelado";
    return {
      style: {
        touchAction: "pan-y" as const,
        ...(swipeOffsetKey === row.key ? { transform: `translateX(${swipeOffsetX}px)` } : {}),
      },
      onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
        if (disabled || event.pointerType === "mouse" && event.button !== 0) return;
        swipeGestureRef.current = { key: row.key, startX: event.clientX, startY: event.clientY, pointerId: event.pointerId };
      },
      onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
        const gesture = swipeGestureRef.current;
        if (!gesture || gesture.key !== row.key || gesture.pointerId !== event.pointerId) return;
        const dx = event.clientX - gesture.startX;
        const dy = event.clientY - gesture.startY;
        if (Math.abs(dx) > Math.abs(dy) * 1.5) {
          setSwipeOffsetKey(row.key);
          setSwipeOffsetX(swipeOffset(dx));
        }
      },
      onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
        const gesture = swipeGestureRef.current;
        swipeGestureRef.current = null;
        setSwipeOffsetKey(null);
        setSwipeOffsetX(0);
        if (!gesture || gesture.key !== row.key || gesture.pointerId !== event.pointerId || disabled) return;
        const direction = classifySwipe(event.clientX - gesture.startX, event.clientY - gesture.startY);
        if (!direction) return;
        suppressClickRef.current = true;
        clearHold();
        const memory = swipeMemoryRef.current.get(row.key) ?? {};
        const result = applySwipe({ color: row.color, tagged: row.tagged }, direction, memory);
        if (!result.changed) return;
        swipeMemoryRef.current.set(row.key, result.memory);
        persist(row, result.state.color, result.state.tagged);
      },
      onPointerCancel: () => {
        swipeGestureRef.current = null;
        setSwipeOffsetKey(null);
        setSwipeOffsetX(0);
      },
    };
  }

  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelected(null);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [selected]);

  const previous = rail[railIndex - 1];
  const following = rail[railIndex + 1];
  const canGoPrevious = Boolean(previous || previousWeek.length);
  const canGoFollowing = Boolean(following || nextWeek.length);
  const dateLabel = shortDay(rail.find((day) => day.id === chosen)?.label || chosen || "Sin día");
  const transportLabel = facet === "todos" ? "Todos" : (page.facets ?? []).find((item) => item.id === facet)?.label ?? "Todos";

  function goPrevious() {
    if (previous) {
      onDay(previous.id);
      return;
    }
    const lastPreviousDay = previousWeek.at(-1);
    if (lastPreviousDay) onDay(lastPreviousDay.id);
  }

  function goFollowing() {
    if (following) {
      onDay(following.id);
      return;
    }
    const firstNextDay = nextWeek[0];
    if (firstNextDay) onDay(firstNextDay.id);
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`${selectedSku ? "hidden" : ""} sticky top-[9.5rem] z-10 h-0 overflow-visible transition-[opacity,transform] duration-500 ease-in-out motion-reduce:transition-none ${compactBarVisible ? "translate-x-0 opacity-100" : "pointer-events-none -translate-x-4 opacity-0"}`}
      >
        <div className="inline-flex items-center rounded-full border border-line bg-card/95 px-4 py-2 shadow-md backdrop-blur">
          <span className="text-sm font-bold">{dateLabel}</span>
          <span className="ml-8 text-sm font-bold text-deposito">{transportLabel}</span>
        </div>
      </div>

      <div className={`flex flex-col gap-3 ${selectedSku ? "hidden" : ""}`}>
      <div ref={dayBarRef} className="flex items-center gap-2">
        {!dayRailCollapsed ? <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!canGoPrevious} onClick={goPrevious} aria-label={previous ? "Día anterior" : "Semana anterior"}>
          <ChevronLeft className="h-5 w-5" />
        </button> : null}
        {dayRailCollapsed ? (
          <button type="button" aria-expanded="false" onClick={() => { setDayRailCollapsed(false); window.sessionStorage.setItem(DAY_RAIL_COLLAPSED_KEY, "false"); }} className="flex min-h-11 min-w-0 flex-1 items-center justify-between rounded-xl border border-line bg-card px-3 text-left font-bold">
            <span className="truncate">{dateLabel} · Tocar para ver otros días</span><ChevronDown className="ml-2 size-4 shrink-0" />
          </button>
        ) : <div ref={railRef} className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
          {rail.map((day) => (
            <button
              key={day.id}
              type="button"
              onClick={() => onDay(day.id)}
              className={`shrink-0 rounded-xl px-3 py-2 text-left ${day.id === chosen ? "bg-deposito text-paper" : "border border-line bg-card"}`}
              data-current={day.id === chosen ? "true" : undefined}
            >
              <span className="block text-sm font-bold">{shortDay(day.label)}</span>
              <span className={`block text-xs ${day.id === chosen ? "text-paper" : "text-muted"}`}>{day.count}</span>
            </button>
          ))}
        </div>}
        {!dayRailCollapsed ? <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!canGoFollowing} onClick={goFollowing} aria-label={following ? "Día siguiente" : "Volver a la semana actual"}>
          <ChevronRight className="h-5 w-5" />
        </button> : null}
        {!dayRailCollapsed ? <button type="button" aria-expanded="true" onClick={() => { setDayRailCollapsed(true); window.sessionStorage.setItem(DAY_RAIL_COLLAPSED_KEY, "true"); }} className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-card" aria-label="Ocultar días"><ChevronUp className="size-4" /></button> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder="Buscar palabras sueltas: mueble, color o número"
          className="min-h-11 min-w-48 flex-1 rounded-xl border border-line bg-card px-3"
        />
        <select
          value={selectedSku}
          onChange={(event) => {
            setSelected(null);
            const next = event.target.value;
            setSelectedSku(next);
            if (next) onActivity(`viendo muebles repetidos: ${next}`);
          }}
          className="min-h-11 max-w-full flex-1 rounded-xl border border-line bg-card px-3 font-bold"
        >
          <option value="">Ver muebles repetidos para separar ({repeatedCount})</option>
          {furnitureOptions.map(([sku, item]) => {
            const mark = markById(item.mark);
            return (
              <option key={sku} value={sku} style={{ backgroundColor: mark?.sheet ?? "#ffffff", color: "#17202a" }}>
                {item.sku} · {item.mueble} — {item.units} mueble{item.units === 1 ? "" : "s"} · {mark?.label ?? "No separado"}
              </option>
            );
          })}
        </select>
      </div>

      <div className="flex items-start gap-2">
        <TransportChip
          active={facet === "todos"}
          label="Todos"
          count={(page.total ?? 0)}
          onClick={() => {
            setTransportOpen(false);
            onFacet("todos");
          }}
        />
        <div className="relative min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={transportOpen}
            onClick={() => setTransportOpen((value) => !value)}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold transition-colors ${transportOpen ? "border-deposito bg-deposito-soft text-deposito" : "border-line bg-card"}`}
          >
            {transportLabel}
            <ChevronDown className={`size-4 transition-transform duration-200 ${transportOpen ? "rotate-180" : ""}`} />
          </button>
          <div className={`grid transition-[grid-template-rows,opacity,margin] duration-300 ease-out ${transportOpen ? "mt-2 grid-rows-[1fr] opacity-100" : "pointer-events-none m-0 grid-rows-[0fr] opacity-0"}`}>
            <div className="min-h-0 overflow-hidden">
              <div className="max-h-64 overflow-y-auto rounded-2xl border border-line/70 bg-card/75 p-2 shadow-sm backdrop-blur-sm">
                <div className="flex flex-wrap gap-2">
                  {(page.facets ?? []).map((item) => (
                    <TransportChip
                      key={item.id}
                      active={facet === item.id}
                      label={item.label}
                      count={item.count}
                      done={despachos.has(`${chosen}|${item.id}`)}
                      onClick={() => {
                        setTransportOpen(false);
                        onFacet(item.id);
                      }}
                      onDone={() => toggleDispatch(chosen, item.id)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" className="flex flex-wrap items-stretch gap-2 rounded-xl border border-line bg-card p-2 text-sm">
        {frozenActive ? (
          <span className="flex min-h-11 items-center gap-1.5 rounded-lg border border-deposito/40 bg-deposito-soft px-2.5 text-xs font-bold text-deposito" title="La lista está congelada: los pedidos no desaparecen al cambiarles el estado. Tocá el filtro otra vez para refrescarla.">
            <span aria-hidden="true">❄</span> Vista congelada · tocá el filtro para actualizar
          </span>
        ) : null}
        <button type="button" aria-pressed={summaryFilter === "todos"} onClick={() => setSummaryFilter("todos")} className={`flex min-h-11 items-center rounded-lg px-3 font-bold transition-colors ${summaryFilter === "todos" ? "bg-deposito text-paper ring-2 ring-deposito ring-offset-1" : "bg-paper"}`}>
          <strong className="mr-1">{filteredScope.length}</strong> Pedidos
        </button>
        <button type="button" aria-label="Filtrar pedidos con más de un bulto" aria-pressed={summaryFilter === "varios-bultos"} onClick={() => toggleSummaryFilter("varios-bultos")} title="Filtrar pedidos con más de un bulto" className={`flex min-h-11 items-center rounded-lg px-3 font-bold transition-colors ${summaryFilter === "varios-bultos" ? "bg-deposito text-paper ring-2 ring-deposito ring-offset-1" : "bg-paper"}`}>
          <strong className="mr-1">{resultUnits}</strong> Bultos
        </button>
        {unmarkedUnits > 0 ? (
          <button type="button" aria-pressed={summaryFilter === "sin"} onClick={() => toggleSummaryFilter("sin")} className={`flex min-h-11 items-center gap-2 rounded-lg border px-3 transition-colors ${summaryFilter === "sin" ? "border-deposito bg-deposito text-paper ring-2 ring-deposito ring-offset-1" : "border-line bg-card"}`}>
            <span className="size-3 shrink-0 rounded-sm bg-line" aria-hidden="true" />
            <span>No separado</span>
            <strong>{unmarkedUnits}</strong>
          </button>
        ) : null}
        {untaggedUnits > 0 ? <button type="button" aria-pressed={summaryFilter === "sin-etiquetar"} onClick={() => toggleSummaryFilter("sin-etiquetar")} className={`flex min-h-11 items-center rounded-lg px-3 font-bold transition-colors ${summaryFilter === "sin-etiquetar" ? "bg-deposito text-paper ring-2 ring-deposito ring-offset-1" : "bg-paper"}`}><strong className="mr-1">{untaggedUnits}</strong> Sin etiquetar</button> : null}
        {taggedUnits > 0 ? <button type="button" aria-pressed={summaryFilter === "etiquetados"} onClick={() => toggleSummaryFilter("etiquetados")} className={`flex min-h-11 items-center rounded-lg px-3 font-bold transition-colors ${summaryFilter === "etiquetados" ? "bg-deposito text-paper ring-2 ring-deposito ring-offset-1" : "bg-deposito-soft"}`}><strong className="mr-1">{taggedUnits}</strong> Etiquetados</button> : null}
        {[...stateCounts].sort((a, b) => (a.id === "separado" ? -1 : b.id === "separado" ? 1 : 0)).map((state) => (
          <button key={state.id} type="button" aria-pressed={summaryFilter === state.id} onClick={() => toggleSummaryFilter(state.id)} className={`filtro-con-estado flex min-h-11 items-center gap-2 rounded-lg px-3 transition-colors ${state.soft} ${summaryFilter === state.id ? "ring-2 ring-deposito ring-offset-1" : ""}`}>
            <span className={`size-3 shrink-0 rounded-sm ${state.swatch}`} aria-hidden="true" />
            <span>{state.label}</span>
            <strong>{state.units}</strong>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {packing ? (
          <button type="button" aria-pressed={categoryOrder} onClick={() => setCategoryOrder((value) => !value)} className={`min-h-11 rounded-xl px-3 font-bold ${categoryOrder ? "bg-deposito text-paper" : "border border-line bg-card"}`}>
              {categoryOrder ? "Orden por categoría: activo" : "Ordenar por categoría"}
          </button>
        ) : null}
        {facet !== "todos" ? (
          <button
            type="button"
            disabled={!puedeArmarVuelta || armandoVuelta}
            onClick={() => puedeArmarVuelta && setConfirmArmar(true)}
            title={puedeArmarVuelta ? `Separa los pedidos tildados de los no tildados y crea “${proximaVueltaTitulo}”` : "Tildá algunos pedidos (PackMark) y dejá al menos uno sin tildar para armar la vuelta"}
            className="min-h-11 rounded-xl border border-deposito bg-deposito-soft px-3 font-bold text-deposito disabled:cursor-not-allowed disabled:opacity-45"
          >
            {armandoVuelta ? "Armando vuelta…" : armarVueltaButtonLabel(proximaVueltaN)}
          </button>
        ) : null}
      </div>
      {confirmArmar && facet !== "todos" ? (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-deposito bg-deposito-soft p-3" role="alertdialog" aria-label="Confirmar armado de vuelta">
          <p className="min-w-56 flex-1 text-sm font-bold">
            Se van a separar {tildadosGrupo} pedido(s) tildado(s) — quedan en “{facet}” — de {grupoActual.length - tildadosGrupo} no tildado(s), que pasan a “{derivedTransportLabel(truck || facet, proximaVueltaN)}”. En la hoja se inserta la fila azul “{proximaVueltaTitulo}” sin borrar nada.
          </p>
          <button type="button" disabled={!puedeArmarVuelta || armandoVuelta} onClick={ejecutarArmarVuelta} className="min-h-11 rounded-xl bg-deposito px-3 font-bold text-paper disabled:cursor-not-allowed disabled:opacity-45">
            {armandoVuelta ? "Armando…" : "Sí, armar vuelta"}
          </button>
          <button type="button" disabled={armandoVuelta} onClick={() => setConfirmArmar(false)} className="min-h-11 rounded-xl border border-line bg-card px-3 font-bold disabled:opacity-45">
            Cancelar
          </button>
        </div>
      ) : null}
      </div>

      {!ready ? <p className="text-sm text-muted">Cargando este día…</p> : null}
      {peekRecentKey && recentPeekRow ? (() => {
        const currentMark = markById(recentPeekRow.color);
        return <section className="rounded-2xl border-2 bg-card p-3 shadow-sm" style={{ borderColor: currentMark?.sheet ?? "#d1d5db" }} aria-live="polite" aria-label="Pedido enfocado">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-bold uppercase tracking-wide text-muted">Vista temporal · solo este pedido</p>
              <p className="mt-1 font-bold">{recentPeekRow.cliente} · {recentPeekRow.mueble}</p>
              {recentPeekRow.venta ? <p className="text-sm text-muted">Venta {recentPeekRow.venta}</p> : null}
            </div>
            <div className="flex items-center gap-2">
              <span className={`rounded-full border px-3 py-1 text-sm font-bold ${currentMark?.soft ?? "bg-paper"} ${currentMark?.ink ?? "text-ink"} ${currentMark ? "filtro-con-estado" : ""}`} style={{ borderColor: currentMark?.sheet ?? "#d1d5db" }}>
                Estado: {currentMark?.label ?? "Sin estado"}{recentPeekRow.tagged ? " · Etiquetado" : ""}
              </span>
              <button type="button" onClick={() => setPeekRecentKey(null)} className="min-h-10 rounded-lg border border-line px-3 text-sm font-bold">Volver al listado</button>
            </div>
          </div>
        </section>;
      })() : null}
      {recentHistoryOpen ? (() => {
        if (!recentChanges[0]) return (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-12 backdrop-blur-sm" onClick={() => onRecentHistoryOpenChange(false)}>
            <section role="dialog" aria-modal="true" aria-labelledby="recent-history-title" className="w-full max-w-2xl rounded-2xl border border-line bg-card p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
              <div className="flex items-center justify-between gap-3">
                <div><p className="text-xs font-bold uppercase tracking-wide text-deposito">Cambios de estado</p><h2 id="recent-history-title" className="text-lg font-bold">Último cambio e historial</h2></div>
                <button type="button" onClick={() => onRecentHistoryOpenChange(false)} aria-label="Cerrar historial" className="grid size-10 place-items-center rounded-lg border border-line"><X className="size-5" /></button>
              </div>
              <p className="mt-4 rounded-xl border border-line bg-paper p-4 text-sm text-muted">Todavía no hay cambios recientes en esta sesión.</p>
            </section>
          </div>
        );
        const latest = recentChanges[0];
        const current = viewed.find((row) => row.key === latest.rowKey);
        const canView = latest.day === chosen && Boolean(current);
        const canUndo = latest.status === "confirmado" && canView && current?.color === latest.afterColor && current.tagged === latest.afterTagged;
        const labelFor = (color: string | null) => markById(color)?.label ?? "Sin estado";
        const latestMark = markById(latest.afterColor);
        return (
          <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/40 px-4 py-12 backdrop-blur-sm" onClick={() => onRecentHistoryOpenChange(false)}>
            <section role="dialog" aria-modal="true" aria-labelledby="recent-history-title" className="w-full max-w-2xl rounded-2xl border border-line bg-card p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
              <div className="mb-3 flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-deposito">Cambios de estado</p>
                  <h2 id="recent-history-title" className="text-lg font-bold">Último cambio e historial</h2>
                </div>
                <button type="button" onClick={() => onRecentHistoryOpenChange(false)} aria-label="Cerrar historial" className="grid size-10 place-items-center rounded-lg border border-line"><X className="size-5" /></button>
              </div>
              <article className="rounded-xl border border-line bg-paper p-3" aria-live="polite">
                <p className="text-xs font-bold uppercase tracking-wide text-deposito">Último cambio · {latest.status === "confirmado" ? "Confirmado" : latest.status === "verificando" ? "Verificando en la hoja…" : latest.status === "fallido" ? "No confirmado" : "Guardando…"}</p>
                <p className="mt-1 font-bold">{latest.cliente} · {latest.mueble}</p>
                <p className="text-sm text-muted">Día {latest.day}{latest.venta ? ` · Venta ${latest.venta}` : ""}{latest.sheetRow ? ` · Fila ${latest.sheetRow}` : ""}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className={`inline-flex rounded-lg border-2 px-2 py-1 text-sm font-bold ${latestMark?.soft ?? "bg-card"} ${latestMark?.ink ?? "text-ink"} ${latestMark ? "filtro-con-estado" : ""}`} style={{ borderColor: latestMark?.sheet ?? "#d1d5db" }}>
                    {labelFor(latest.beforeColor)} → {labelFor(latest.afterColor)}{latest.beforeTagged !== latest.afterTagged ? ` · etiquetado ${latest.afterTagged ? "activado" : "quitado"}` : ""}
                  </span>
                  <span className="text-xs text-muted">{new Date(latest.at).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}</span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {canView ? <button type="button" onClick={() => {
                    setSelectedSku("");
                    setPeekRecentKey(latest.rowKey);
                    onRecentHistoryOpenChange(false);
                  }} className="min-h-10 rounded-lg border border-line px-3 text-sm font-bold">Ver pedido</button> : null}
                  {canUndo ? <button type="button" onClick={() => undoRecentChange(latest)} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-deposito px-3 text-sm font-bold text-paper"><RotateCcw className="size-4" />Deshacer</button> : null}
                  {stackCanUndo(historyRef.current) ? <button type="button" onClick={undoCurrent} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-deposito px-3 text-sm font-bold text-paper"><Undo2 className="size-4" />Retroceder ({historyRef.current.undo.length})</button> : null}
                  {stackCanRedo(historyRef.current) ? <button type="button" onClick={redoCurrent} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-deposito px-3 text-sm font-bold text-deposito"><Redo2 className="size-4" />Avanzar ({historyRef.current.redo.length})</button> : null}
                </div>
              </article>
              <div className="mt-4">
                <h3 className="mb-2 text-sm font-bold text-deposito">Historial reciente ({recentChanges.length})</h3>
                <ol className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
                  {recentChanges.map((item) => {
                    const row = viewed.find((candidate) => candidate.key === item.rowKey);
                    const itemCanUndo = item.status === "confirmado" && item.day === chosen && row?.color === item.afterColor && row.tagged === item.afterTagged;
                    const itemMark = markById(item.afterColor);
                    return <li key={item.operationId} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${item.kind === "undo" ? "border-deposito/60 bg-deposito-soft/60" : item.kind === "redo" ? "border-line bg-card" : "border-line bg-paper"}`}>
                      <span className="min-w-0 flex-1"><strong>{item.cliente}</strong> · {item.mueble}<span className="mt-1 block text-xs text-muted">Día {item.day}{item.venta ? ` · Venta ${item.venta}` : ""} · {item.kind === "undo" ? "Retroceso (deshacer)" : item.kind === "redo" ? "Rehecho (avanzar)" : item.status === "confirmado" ? "Confirmado" : item.status === "verificando" ? "Verificando" : item.status === "fallido" ? "No confirmado" : "Guardando"}</span><span className={`mt-2 inline-flex rounded-lg border-2 px-2 py-1 text-xs font-bold ${itemMark?.soft ?? "bg-card"} ${itemMark?.ink ?? "text-ink"} ${itemMark ? "filtro-con-estado" : ""}`} style={{ borderColor: itemMark?.sheet ?? "#d1d5db" }}>{labelFor(item.beforeColor)} → {labelFor(item.afterColor)}{item.beforeTagged !== item.afterTagged ? ` · etiquetado ${item.afterTagged ? "activado" : "quitado"}` : ""}</span></span>
                      <span className="flex gap-2">
                        {item.day === chosen && row ? <button type="button" onClick={() => {
                          setSelectedSku("");
                          setPeekRecentKey(item.rowKey);
                          onRecentHistoryOpenChange(false);
                        }} className="min-h-9 rounded-md border border-line px-3 font-bold">Ver pedido</button> : null}
                        {itemCanUndo ? <button type="button" onClick={() => undoRecentChange(item)} className="min-h-9 rounded-md border border-line px-3 font-bold">Deshacer</button> : null}
                      </span>
                    </li>;
                  })}
                </ol>
              </div>
            </section>
          </div>
        );
      })() : null}
      {notice ? <p role="status" onTouchStart={onNoticeTouchStart} onTouchMove={onNoticeTouchMove} onTouchEnd={onNoticeTouchEnd} onTouchCancel={onNoticeTouchEnd} style={noticeSwipeOffset ? { transform: `translateX(${noticeSwipeOffset}px)` } : undefined} className="touch-pan-y select-none rounded-xl bg-alert-soft px-3 py-2 text-sm text-alert">{notice}</p> : null}
      {syncFeedback ? <p role="status" onTouchStart={onSyncFeedbackTouchStart} onTouchMove={onSyncFeedbackTouchMove} onTouchEnd={onSyncFeedbackTouchEnd} onTouchCancel={onSyncFeedbackTouchEnd} style={syncFeedbackOffset ? { transform: `translateX(${syncFeedbackOffset}px)` } : undefined} className={`touch-pan-y select-none rounded-xl px-3 py-2 text-sm font-semibold ${syncFeedback.startsWith("No se confirmó") || syncFeedback.startsWith("No se sincronizó") ? "bg-alert-soft text-alert" : "bg-deposito-soft text-deposito"}`}>{syncFeedback}</p> : null}
      {reviewMode ? (
        <PendingReviewModal
          rows={pendingRows}
          pending={pending}
          notice={notice}
          discardingKeys={discardingKeys}
          confirmDiscardKey={confirmDiscardKey}
          onConfirmDiscardChange={setConfirmDiscardKey}
          onDiscard={(row) => void discardPendingChange(row)}
          onClose={() => onReviewModeChange(false)}
          onDismissNotice={() => setNotice(null)}
        />
      ) : null}
      {conflictRows.length > 0 ? (
        <section role="alert" className="flex flex-col gap-3 rounded-xl border border-alert/50 bg-alert-soft p-3">
          <div><h2 className="font-bold text-alert">Conflicto con una edición manual de Sheets</h2><p className="text-sm">No se sobrescribió ninguno de los estados. Elegí qué versión conservar.</p></div>
          {conflictRows.map((row) => {
            const stateId = row.source.liveStateId ?? row.identityKey;
            const sheetMark = markById(row.source.liveConflictColor);
            const appMark = markById(row.color);
            const busy = resolvingConflicts.has(stateId);
            return <article key={stateId} className="rounded-lg border border-line bg-card p-3">
              <p className="font-bold">{row.cliente} · {row.mueble}</p>
              <p className="text-sm">App: <strong>{appMark?.label ?? "Sin estado"}{row.tagged ? " · etiquetado" : ""}</strong> · Sheets: <strong>{row.source.liveConflictHasState ? `${sheetMark?.label ?? "Sin estado"}${row.source.liveConflictTagged ? " · etiquetado" : ""}` : "pedido no encontrado o identidad ambigua"}</strong></p>
              {row.source.liveConflictMessage ? <p className="mt-1 text-sm text-muted">{row.source.liveConflictMessage}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">
                {row.source.liveConflictHasState ? <>
                  <button type="button" disabled={busy} onClick={() => void resolvePaintConflict(row, "app")} className="min-h-10 rounded-lg bg-deposito px-3 font-bold text-paper disabled:opacity-50">Conservar estado de la app</button>
                  <button type="button" disabled={busy} onClick={() => void resolvePaintConflict(row, "sheet")} className="min-h-10 rounded-lg border border-line px-3 font-bold disabled:opacity-50">Aceptar estado de Sheets</button>
                </> : <button type="button" onClick={() => onRefresh(true)} className="min-h-10 rounded-lg border border-line px-3 font-bold">Actualizar pedidos para volver a identificarlo</button>}
              </div>
            </article>;
          })}
        </section>
      ) : null}

      {selectedSku && selectedOption ? (
        <>
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 shadow-sm">
          <button type="button" onClick={() => setSelectedSku("")} aria-label="Volver al listado general" className="grid size-11 shrink-0 place-items-center rounded-xl bg-deposito text-paper">
            <ChevronLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">Muebles repetidos</p>
            <p className="truncate font-bold">{selectedOption.sku} · {selectedOption.units} muebles</p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          {selectedRows.map((row) => {
              const mark = markById(row.color);
              return (
            <article
              key={row.key}
              data-envio={row.key}
              role="button"
              tabIndex={0}
              {...holdHandlers(row)}
              {...swipeHandlers(row)}
              onClick={() => handleRowClick(row)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  open(row);
                }
              }}
              className={`relative cursor-pointer rounded-xl border border-line p-3 pb-11 transition-[transform,colors] ${isRetiro(row) ? "bg-gray-500/40" : mark?.soft ?? "bg-card"} ${mark && !isRetiro(row) ? "envio-con-estado" : ""} ${selected === row.key ? "outline outline-2 outline-deposito" : "hover:brightness-95"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold uppercase text-muted">Comprador</p>
                  <p className="font-bold">{row.cliente || "Sin comprador"}</p>
                </div>
                <div className="flex items-center gap-2">
                  {packing && packNumbers.get(row.key) ? (
                    <PackMark
                      number={packNumbers.get(row.key) ?? 0}
                      done={rotulos.has(row.key)}
                      onToggle={() => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)}
                      disabled={isRetiro(row)}
                    />
                  ) : null}
                  <Swatch id={row.color} />
                  {row.tagged ? <TagBadge /> : null}
                  {row.nota ? <NotaBadge /> : null}
                  <span className={`inline-flex rounded-full px-2.5 py-1 text-sm font-bold ${transportClasses(row.trans || "SIN TRANSPORTE", true)}`}>{row.trans || "SIN TRANSPORTE"}</span>
                </div>
              </div>
              <p className="mt-2 font-bold">{row.mueble}</p>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
                <span>{row.venta ? `Venta ${row.venta}` : "Sin venta"}</span>
              </div>
              <BultosBadge units={row.units} className="absolute right-3 bottom-2" />
            </article>
              );
          })}
          {selectedRows.length === 0 ? <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted">No hay pedidos relacionados con este mueble.</p> : null}
        </div>
        </>
      ) : (
      <>
      <div className="hidden md:block">
      <div className="overflow-hidden rounded-xl border border-line bg-card">
        <table className="w-full text-left text-sm">
          <thead className="bg-paper text-xs tracking-wide text-muted uppercase">
            <tr>
              {packing ? <th className="px-3 py-2 font-bold">Nº</th> : null}
              <th className="px-3 py-2 font-bold">Marca</th>
              <th className="px-3 py-2 font-bold">Cliente</th>
              <th className="px-3 py-2 font-bold">Mueble</th>
              <th className="px-3 py-2 font-bold">Transporte</th>
              <th className="px-3 py-2 font-bold">Venta</th>
              <th className="px-3 py-2 text-right font-bold">Bultos</th>
            </tr>
          </thead>
          <tbody key={`desktop-${renderScopeKey}`}>
            {shown.map((row, index) => {
              const band = bandOf(row);
              const previous = shown[index - 1];
              const split = Boolean(band || (previous && bandOf(previous))) && (!previous || bandOf(previous) !== band || previous.trans !== row.trans);
              const number = packNumbers.get(row.key);
              return (
                <Fragment key={row.key}>
                  {split ? (
                    <tr className="bg-deposito-soft">
                      <td colSpan={packing ? 7 : 6} className="px-3 py-2 text-sm font-bold">{band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`}</td>
                    </tr>
                  ) : null}
                  <tr data-envio={row.key} {...holdHandlers(row)} {...swipeHandlers(row)} onClick={() => handleRowClick(row)} className={`cursor-pointer border-t border-line transition-[transform,colors] ${isRetiro(row) ? "bg-gray-500/40 cursor-not-allowed" : row.color ? markById(row.color)?.soft : ""} ${row.color && markById(row.color) && !isRetiro(row) ? "envio-con-estado" : ""} ${selected === row.key ? "outline outline-deposito" : ""} ${row.key === peekRecentKey ? "outline outline-2 outline-deposito" : ""}`}>
                    {packing ? (
                      <td className="px-3 py-2">
                        <PackMark
                          number={number ?? 0}
                          done={rotulos.has(row.key)}
                          onToggle={() => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)}
                          disabled={isRetiro(row)}
                        />
                      </td>
                    ) : null}
                    <td className="px-3 py-2"><Swatch id={row.color} /></td>
                    <td className="px-3 py-2 font-bold"><span className="inline-flex flex-wrap items-center gap-2">{row.cliente || "Sin cliente"}{row.color === "cancelado" ? <CancelBadge /> : row.tagged ? <TagBadge /> : null}{row.nota ? <NotaBadge /> : null}{row.key === peekRecentKey ? <span className="rounded-full bg-deposito px-2 py-0.5 text-xs text-paper">Vista temporal</span> : null}</span></td>
                    <td className="max-w-xs px-3 py-2"><MuebleText text={row.mueble} marks={row.resalte} /></td>
                    <td className="px-3 py-2">{transporteVista(row)}</td>
                    <td className="px-3 py-2">{row.venta}</td>
                    <td className="px-3 py-2 text-right"><BultosBadge units={row.units} /></td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      </div>

      <div key={`mobile-${renderScopeKey}`} className="flex flex-col gap-2 md:hidden">
        {shown.map((row, index) => {
          const mark = markById(row.color);
          const band = bandOf(row);
          const previous = shown[index - 1];
          const split = Boolean(band || (previous && bandOf(previous))) && (!previous || bandOf(previous) !== band || previous.trans !== row.trans);
          const number = packNumbers.get(row.key);
          return (
            <Fragment key={row.key}>
              {split ? <p className="rounded-xl bg-deposito-soft px-3 py-2 text-sm font-bold">{band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`}</p> : null}
              <div data-envio={row.key} {...holdHandlers(row)} {...swipeHandlers(row)} onClick={() => handleRowClick(row)} className={`relative cursor-pointer rounded-xl border p-3 pb-11 text-left transition-[transform,colors] ${isRetiro(row) ? "bg-gray-500/40 cursor-not-allowed" : mark?.soft ?? "bg-card"} ${mark && !isRetiro(row) ? "envio-con-estado" : ""} ${row.key === peekRecentKey ? "outline outline-2 outline-deposito" : ""}`}>
                <span className={`mb-2 block h-2 w-16 rounded-sm ${mark?.swatch ?? "bg-line"}`} />
                <div className="flex items-start justify-between gap-2">
                  <p className="font-bold">
                    {packing && number ? (
                      <span className="mr-2 inline-flex align-middle">
                        <PackMark
                          number={number}
                          done={rotulos.has(row.key)}
                          onToggle={() => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)}
                          disabled={isRetiro(row)}
                        />
                      </span>
                    ) : null}
                    {row.cliente || "Sin cliente"}{row.color === "cancelado" ? <span className="ml-2"><CancelBadge /></span> : row.tagged ? <span className="ml-2"><TagBadge /></span> : null}{row.nota ? <span className="ml-2"><NotaBadge /></span> : null}{row.key === peekRecentKey ? <span className="ml-2 rounded-full bg-deposito px-2 py-0.5 text-xs text-paper">Vista temporal</span> : null}
                  </p>
                  <Swatch id={row.color} />
                </div>
                <p className="mt-1 text-sm"><MuebleText text={row.mueble} marks={row.resalte} /></p>
                <p className="mt-1 text-sm text-muted">{transporteVista(row)}{row.venta ? ` · ${row.venta}` : ""}</p>
                <BultosBadge units={row.units} className="absolute right-3 bottom-2" />
              </div>
            </Fragment>
          );
        })}
      </div>
      </>
      )}

      {!selectedSku && shown.length === 0 ? <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted">Nada en este día con ese filtro.</p> : null}
      {!selectedSku && shown.length < sorted.length ? (
        <button type="button" className="min-h-11 rounded-xl bg-deposito font-bold text-paper" onClick={onMore}>
          Ver más ({sorted.length - shown.length})
        </button>
      ) : null}

      {active ? (
        <StatusPop
          popRef={popRef}
          row={active}
          onPaint={(color) => {
            void persist(active, color, color === "cancelado" ? false : active.tagged);
            setSelected(null);
          }}
          onClear={() => {
            setSelected(null);
            void persist(active, null, false);
          }}
          onSaveNote={(texto) => void saveRowNota(active, texto)}
          savingNote={savingNotaKey === active.key}
          onClose={() => setSelected(null)}
          saving={savingKeys.has(active.key)}
        />
      ) : null}

      {auditRow ? (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4" onClick={() => setAuditRow(null)}>
          <section role="dialog" aria-modal="true" aria-labelledby="audit-title" className="w-full max-w-sm rounded-2xl border border-line bg-card p-5 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div><h2 id="audit-title" className="font-bold">Últimos cambios registrados</h2><p className="mt-1 text-sm text-muted">{auditRow.cliente} · {auditRow.mueble}</p></div>
              <button type="button" autoFocus onClick={() => setAuditRow(null)} className="rounded-lg border border-line px-3 py-1 text-sm">Cerrar</button>
            </div>
            <AuditLine label="Estado" name={auditRow.source.statusChangedBy} current={actorEmail} />
            <AuditLine label="Etiquetado" name={auditRow.source.taggedChangedBy} current={actorEmail} />
            <p className="mt-4 text-xs text-muted">La comparación usa el correo de la cuenta Google autenticada. Los cambios anteriores pueden mostrar el nombre guardado antes de esta actualización.</p>
          </section>
        </div>
      ) : null}

      <button
        className={`fixed left-5 bottom-5 z-30 grid h-12 w-12 place-items-center rounded-full bg-deposito text-paper shadow-lg transition duration-300 ${compact ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"}`}
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        aria-label="Volver arriba"
      >
        <ChevronUp className="h-6 w-6" />
      </button>
    </div>
  );
}

function AuditLine({ label, name, current }: { label: string; name?: string | null; current: string | null }) {
  const normalized = (value: string | null | undefined) => value?.trim().replace(/\s+/g, " ").toLocaleLowerCase("es") ?? "";
  return <div className="mt-4 rounded-xl bg-paper p-3"><p className="text-xs font-bold uppercase text-muted">{label}</p><p className="mt-1 font-semibold">{name ? `Último cambio: ${name}` : "Sin registro previo"}</p>{name && current ? <p className="mt-1 text-sm text-muted">{normalized(name) === normalized(current) ? "Coincide el nombre ingresado" : "Nombres distintos"}</p> : null}</div>;
}

function PendingReviewModal({
  rows,
  pending,
  notice,
  discardingKeys,
  confirmDiscardKey,
  onConfirmDiscardChange,
  onDiscard,
  onClose,
  onDismissNotice,
}: {
  rows: ViewRow[];
  pending: Record<string, Pending>;
  notice: string | null;
  discardingKeys: Set<string>;
  confirmDiscardKey: string | null;
  onConfirmDiscardChange: (key: string | null) => void;
  onDiscard: (row: ViewRow) => void;
  onClose: () => void;
  onDismissNotice: () => void;
}) {
  const modalNoticeSwipeRef = useRef<{ startX: number; startY: number } | null>(null);
  const [modalNoticeOffset, setModalNoticeOffset] = useState(0);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  function modalNoticeTouchStart(event: React.TouchEvent) {
    const touch = event.touches[0];
    if (!touch) return;
    modalNoticeSwipeRef.current = { startX: touch.clientX, startY: touch.clientY };
  }
  function modalNoticeTouchMove(event: React.TouchEvent) {
    const start = modalNoticeSwipeRef.current;
    if (!start) return;
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) >= Math.abs(dy)) setModalNoticeOffset(dx);
  }
  function modalNoticeTouchEnd(event: React.TouchEvent) {
    const start = modalNoticeSwipeRef.current;
    modalNoticeSwipeRef.current = null;
    setModalNoticeOffset(0);
    if (!start) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - start.startX;
    const dy = touch.clientY - start.startY;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) onDismissNotice();
  }
  return (
    <div className="fixed inset-0 z-50 overscroll-contain bg-paper" role="dialog" aria-modal="true" aria-labelledby="pending-review-title">
      <div className="flex h-full flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-line bg-card px-4 py-3">
          <div>
            <h2 id="pending-review-title" className="text-lg font-bold">Cambios pendientes de sincronizar ({rows.length})</h2>
            <p className="text-sm text-muted">Todavía no están pintados en Sheets. Revisá cada uno: si un cambio no es correcto, descartalo y se conserva el estado actual de la hoja sin pintar nada.</p>
          </div>
          <button type="button" autoFocus onClick={onClose} className="min-h-11 shrink-0 rounded-xl border border-line px-4 font-bold">Cerrar</button>
        </header>
        {notice ? <div className="px-4 pt-3"><p role="status" onTouchStart={modalNoticeTouchStart} onTouchMove={modalNoticeTouchMove} onTouchEnd={modalNoticeTouchEnd} onTouchCancel={modalNoticeTouchEnd} style={modalNoticeOffset ? { transform: `translateX(${modalNoticeOffset}px)` } : undefined} className="touch-pan-y select-none rounded-xl bg-alert-soft px-3 py-2 text-sm text-alert">{notice}</p></div> : null}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4">
          {rows.length === 0 ? <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted">No hay cambios pendientes de sincronizar.</p> : null}
          {rows.map((row) => {
            const appMark = markById(row.color);
            const baseMark = markById(row.source.liveBaseColor ?? pending[row.key]?.baseColor ?? null);
            const busy = discardingKeys.has(row.identityKey);
            const confirming = confirmDiscardKey === row.identityKey;
            const author = row.source.statusChangedBy || row.source.taggedChangedBy || null;
            const when = row.source.statusChangedAt || row.source.taggedChangedAt || null;
            return <article key={row.identityKey} className="rounded-xl border border-line bg-card p-4">
              <p className="font-bold">{row.cliente} · {row.mueble}</p>
              <p className="text-sm">{row.source.day} · {row.source.trans} · Venta {row.source.venta}</p>
              <p className="mt-1 text-sm">App: <strong>{appMark?.label ?? "Sin estado"}{row.tagged ? " · etiquetado" : ""}</strong> · Hoja al cambiar: <strong>{baseMark?.label ?? "Sin estado"}{(row.source.liveBaseTagged ?? pending[row.key]?.baseTagged) ? " · etiquetado" : ""}</strong></p>
              {author || when ? <p className="mt-1 text-xs text-muted">{author ? `Cambió: ${author}` : ""}{author && when ? " · " : ""}{when ? new Date(when).toLocaleString("es-AR") : ""}</p> : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {confirming ? <>
                  <span className="text-sm font-semibold">¿Descartar este cambio pendiente?</span>
                  <button type="button" disabled={busy} onClick={() => onDiscard(row)} className="min-h-11 rounded-xl bg-alert px-4 font-bold text-paper disabled:opacity-50">Sí, descartar</button>
                  <button type="button" disabled={busy} onClick={() => onConfirmDiscardChange(null)} className="min-h-11 rounded-xl border border-line px-4 font-bold disabled:opacity-50">Cancelar</button>
                </> : <button type="button" disabled={busy} onClick={() => onConfirmDiscardChange(row.identityKey)} className="min-h-11 rounded-xl border border-line px-4 font-bold disabled:opacity-50">Descartar cambio pendiente</button>}
              </div>
            </article>;
          })}
        </div>
        <footer className="border-t border-line bg-card px-4 py-3">
          <button type="button" onClick={onClose} className="min-h-11 w-full rounded-xl bg-deposito font-bold text-paper">Cerrar revisión</button>
        </footer>
      </div>
    </div>
  );
}

function isRetiro(row: Pick<ViewRow, "cliente" | "mueble" | "venta" | "trans" | "estado">): boolean {
  const text = [row.cliente, row.mueble, row.venta, row.trans, row.estado]
    .join(" ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es");
  return /\b(?:retira|retirar|retiro)\b/.test(text) || /\bse\s+retira\b/.test(text) || /\bsolo\s+retiro\b/.test(text);
}

function matchesLoose(query: string, fields: string[]): boolean {
  const words = query
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es")
    .split(/[^a-z0-9]+/i)
    .filter(Boolean);
  if (!words.length) return true;
  const hay = fields
    .join(" ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es");
  return words.every((word) => hay.includes(word));
}

function readFlags(key: string): Set<string> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(key) || "[]") as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((item): item is string => typeof item === "string") : []);
  } catch {
    return new Set();
  }
}

function writeFlags(key: string, values: Set<string>) {
  window.localStorage.setItem(key, JSON.stringify([...values]));
}

function shortDay(value: string) {
  const parts = value.split(/\s+/).filter(Boolean);
  const week = (parts[0] ?? value).slice(0, 3);
  const day = parts[1] ?? "";
  const month = (parts[3] ?? parts[2] ?? "").slice(0, 3);
  const text = [week, day, month].filter(Boolean).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

function transportClasses(label: string, active: boolean) {
  const normalized = label.normalize("NFD").replace(/\p{M}/gu, "").toLocaleUpperCase("es");
  let classes = "border border-line bg-card text-ink";
  if (normalized === "TODOS") classes = active ? "bg-ink text-paper" : "border border-ink bg-card text-ink";
  else if (normalized.startsWith("ZIPPIN")) classes = "border border-transport-zippin bg-transport-zippin text-ink";
  else if (normalized === "ME" || normalized.startsWith("ME ·") || normalized.startsWith("ME ")) classes = "border border-transport-me bg-transport-me text-ink";
  else if (normalized.startsWith("LEANDRO")) classes = "border border-transport-leandro bg-transport-leandro text-ink";
  else if (normalized.startsWith("NEEZ")) classes = "border border-transport-neez bg-transport-neez text-ink";
  else if (normalized.startsWith("HERNAN")) classes = "border border-transport-hernan bg-transport-hernan text-ink";
  else if (normalized.startsWith("FVG")) classes = "border border-transport-fvg bg-transport-fvg text-ink";
  else if (normalized.startsWith("FLEX")) classes = "border border-transport-flex bg-transport-flex text-ink";
  else if (normalized.includes("SIN TRANSPORTE")) classes = "border border-transport-other bg-transport-other text-ink";
  else classes = active ? "bg-muted text-paper" : "border border-muted bg-paper text-ink";
  return `${classes}${active ? " ring-2 ring-ink ring-offset-2 ring-offset-paper" : ""}`;
}

function TransportChip({
  active,
  label,
  count,
  done = false,
  onClick,
  onDone,
}: {
  active: boolean;
  label: string;
  count: number;
  done?: boolean;
  onClick: () => void;
  onDone?: () => void;
}) {
  return (
    <span className={`inline-flex min-h-11 items-center rounded-full ${transportClasses(label, active)}`}>
      <button type="button" onClick={onClick} className="px-3 py-2 text-sm font-bold">
        {label} ({count})
      </button>
      {onDone ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onDone();
          }}
          aria-label={done ? "Transporte despachado" : "Marcar transporte despachado"}
          aria-pressed={done}
          className={`mr-1 grid size-8 place-items-center rounded-full ${done ? "bg-swatch-separado text-ink" : "border border-current"}`}
        >
          {done ? <Check className="size-4" /> : null}
        </button>
      ) : null}
    </span>
  );
}

function PackMark({ number, done, onToggle, disabled = false }: { number: number; done: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="grid h-7 min-w-7 place-items-center rounded-full bg-ink px-1.5 text-xs font-bold text-paper">{number}</span>
      <button
        type="button"
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        aria-label={done ? "Bulto rotulado" : "Marcar bulto rotulado"}
        aria-pressed={done}
        data-rotulo="true"
        className={`grid size-7 place-items-center rounded-md border disabled:cursor-not-allowed disabled:opacity-50 ${done ? "border-swatch-separado bg-swatch-separado text-ink" : "border-line bg-card text-transparent"}`}
      >
        <Check className="size-4" />
      </button>
    </span>
  );
}

function BultosBadge({ units, className = "" }: { units: number; className?: string }) {
  return (
    <span className={`inline-flex rounded-full border border-deposito/30 bg-deposito-soft px-2.5 py-1 text-xs font-bold text-deposito ${className}`}>
      {units} bulto{units === 1 ? "" : "s"}
    </span>
  );
}

function Swatch({ id }: { id: string | null }) {
  const mark = markById(id);
  return <span className={`inline-block h-4 w-4 rounded-sm ${mark?.swatch ?? "bg-line"}`} title={mark?.label ?? "Sin marca"} />;
}

function TagBadge() {
  return <span className="rounded-full bg-deposito-soft px-2 py-0.5 text-xs font-bold text-deposito">Etiquetado</span>;
}

function CancelBadge() {
  return <span className="rounded-full bg-swatch-cancelado px-2 py-0.5 text-xs font-bold text-paper">Cancelado</span>;
}

function NotaBadge() {
  return <span className="inline-flex items-center gap-1 rounded-full border border-line bg-card px-2 py-0.5 text-xs font-bold text-muted" title="Este pedido tiene una nota (columna F de la hoja)"><StickyNote className="size-3.5" aria-hidden="true" />Nota</span>;
}

function MuebleText({ text, marks }: { text: string; marks: string }) {
  const value = text || "Sin mueble";
  const ranges = (marks || "")
    .split("|")
    .map((part) => {
      const [from, to] = part.split("-").map(Number);
      return { from, to };
    })
    .filter((range) => Number.isFinite(range.from) && Number.isFinite(range.to) && range.to > range.from && range.from < value.length)
    .sort((a, b) => a.from - b.from);
  const multipliers = [...value.matchAll(/\b\d{1,4}\s*[xX]\b|\b[xX]\s*\d{1,4}\b/g)].map((match) => ({
    from: match.index ?? 0,
    to: (match.index ?? 0) + match[0].length,
  }));
  const dimensions = [...value.matchAll(/\b\d{2,4}\s*[xX]\s*\d{2,4}\b/g)].map((match) => ({
    from: match.index ?? 0,
    to: (match.index ?? 0) + match[0].length,
  }));
  const armados = [...value.matchAll(/\bARMADO\b/gi)].map((match) => ({
    from: match.index ?? 0,
    to: (match.index ?? 0) + match[0].length,
  }));
  const validMultipliers = multipliers.filter((range) => !dimensions.some((dimension) => range.from >= dimension.from && range.to <= dimension.to));
  if (!ranges.length && !validMultipliers.length && !armados.length) return <span className="whitespace-pre-wrap">{value}</span>;
  const points = new Set([0, value.length]);
  [...ranges, ...validMultipliers, ...armados].forEach((range) => {
    points.add(Math.max(0, range.from));
    points.add(Math.min(value.length, range.to));
  });
  const sortedPoints = [...points].sort((a, b) => a - b);
  const out: ReactNode[] = [];
  for (let index = 0; index < sortedPoints.length - 1; index += 1) {
    const from = sortedPoints[index];
    const to = sortedPoints[index + 1];
    if (to <= from) continue;
    const multiplier = validMultipliers.some((range) => range.from <= from && to <= range.to);
    const extra = ranges.some((range) => range.from <= from && to <= range.to);
    const armado = armados.some((range) => range.from <= from && to <= range.to);
    if (armado) {
      out.push(<strong key={`${from}-${index}`} className="rounded bg-yellow-200 px-0.5 font-bold text-yellow-900">{value.slice(from, to)}</strong>);
    } else if (multiplier) {
      out.push(<strong key={`${from}-${index}`} className="font-black text-red-600">{value.slice(from, to)}</strong>);
    } else if (extra) {
      out.push(<strong key={`${from}-${index}`} className="rounded bg-purple-200 px-0.5 font-bold text-purple-900">{value.slice(from, to)}</strong>);
    } else {
      out.push(value.slice(from, to));
    }
  }
  return <span className="whitespace-pre-wrap">{out}</span>;
}

function StatusPop({
  row,
  onPaint,
  onClear,
  onSaveNote,
  savingNote,
  onClose,
  saving,
  popRef,
}: {
  row: ViewRow;
  onPaint: (color: string) => void;
  onClear: () => void;
  onSaveNote: (texto: string) => void;
  savingNote: boolean;
  onClose: () => void;
  saving: boolean;
  popRef: RefObject<HTMLDivElement | null>;
}) {
  const [notaTexto, setNotaTexto] = useState(row.nota ?? "");
  const bajarMark = markById("bajar");
  const cancelarMark = markById("cancelado");
  const currentMark = markById(row.color);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    popRef.current?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [popRef]);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center overscroll-contain bg-black/45 p-3" onClick={(event) => { event.stopPropagation(); onClose(); }}>
    <div ref={popRef} role="dialog" aria-modal="true" aria-labelledby="status-dialog-title" tabIndex={-1} onClick={(event) => event.stopPropagation()} className="max-h-[calc(100dvh-24px)] w-[min(420px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card p-3 shadow-2xl">
      <div className="mb-2 flex items-start justify-between gap-2">
        <div>
          <p id="status-dialog-title" className="font-bold">{row.cliente || "Sin cliente"}</p>
          <p className="text-sm text-muted"><MuebleText text={row.mueble} marks={row.resalte} /></p>
          <p className="mt-1 text-xs text-muted">Estado actual: <strong>{currentMark?.label ?? "Sin estado"}{row.tagged ? " · Etiquetado" : ""}</strong></p>
        </div>
        <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-sm text-muted">{saving ? "Sincronizando… · Cerrar" : "Cerrar"}</button>
      </div>
      <div className="grid grid-cols-1 gap-2">
        <button type="button" onClick={() => onPaint("bajar")} className={`flex min-h-12 items-center gap-2 rounded-xl px-3 text-left font-bold ${bajarMark?.soft ?? "bg-yellow-100"} ${row.color === "bajar" ? "outline outline-2 outline-deposito" : ""}`}>
          <span className={`h-4 w-4 rounded-sm ${bajarMark?.swatch ?? "bg-yellow-400"}`} />
          Hay que bajar
        </button>
        <button type="button" onClick={() => onPaint("cancelado")} className={`flex min-h-12 items-center gap-2 rounded-xl px-3 text-left font-bold text-paper ${cancelarMark?.swatch ?? "bg-red-600"} ${row.color === "cancelado" ? "outline outline-2 outline-deposito" : ""}`}>
          <span className="h-4 w-4 rounded-sm bg-paper/90" />
          Cancelar pedido
        </button>
      </div>
      <div className="mt-3">
        <label htmlFor="status-nota" className="mb-1 block text-sm font-bold">Notas</label>
        <textarea
          id="status-nota"
          value={notaTexto}
          onChange={(event) => setNotaTexto(event.target.value)}
          maxLength={500}
          rows={3}
          placeholder="Escribí una nota para este pedido (se guarda en la columna F de la hoja)…"
          className="min-h-20 w-full rounded-xl border border-line bg-paper px-3 py-2 text-sm"
        />
        <button type="button" disabled={savingNote} onClick={() => onSaveNote(notaTexto)} className="mt-2 min-h-11 w-full rounded-xl bg-deposito font-bold text-paper disabled:opacity-50">
          {savingNote ? "Guardando nota…" : "Guardar nota"}
        </button>
        <p className="mt-1 text-xs text-muted">La nota se escribe solo en la columna F de esta fila; no toca las demás columnas.</p>
      </div>
      <button type="button" onClick={onClear} className="mt-3 min-h-9 w-full text-sm font-bold text-muted">
        Quitar estado (dejar sin color ni etiquetado)
      </button>
      <p className="mt-1 text-center text-xs text-muted">Los demás estados se cambian deslizando la tarjeta: a la derecha (azul, verde, rosa) y a la izquierda (etiquetado, naranja, celeste).</p>
    </div>
    </div>
  );
}
