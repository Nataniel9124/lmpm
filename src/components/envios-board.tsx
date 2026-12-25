import { useServerFn } from "@tanstack/react-start";
import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Check } from "lucide-react";
import { saveOverride } from "@/lib/overrides.functions";
import { moveEnvio, processSyncOperation } from "@/lib/workbook.functions";
import { MARKS, envioKey, markById, type SheetOverride } from "@/lib/marks";
import { dayStamp, extractSku, mueblesFromMueble, quantityFromMueble, skuCategoryRank, skuKey, todaySheetDay, transporteVista, workWeekDays } from "@/lib/parse-workbook";
import type { Envio, SheetPayload } from "@/lib/workbook-types";
import { createSyncQueue } from "@/lib/sync-queue";
import { liveStateIdForRow } from "@/lib/firebase-sync";

const ROTULO_KEY = "pys-rotulado";
const DESPACHO_KEY = "pys-despacho";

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
  revision: number;
  operationId?: string;
};

type ViewRow = {
  key: string;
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
};

function blankOverride(rowKey: string, color: string | null): SheetOverride {
  return {
    rowKey,
    sheet: "envios",
    color,
    cliente: null,
    mueble: null,
    trans: null,
    estado: null,
    venta: null,
    nota: null,
  };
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
  selectedDay,
  onActivity,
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
  selectedDay?: string;
  onActivity: (action: string) => void;
}) {
  const save = useServerFn(saveOverride);
  const processOperation = useServerFn(processSyncOperation);
  const moveSheet = useServerFn(moveEnvio);
  const [pending, setPending] = useState<Record<string, Pending>>({});
  const [summaryFilter, setSummaryFilter] = useState("todos");
  const [showPreviousWeek, setShowPreviousWeek] = useState(false);
  const [transportOpen, setTransportOpen] = useState(false);
  const [selectedSku, setSelectedSku] = useState("");
  const [rotulos, setRotulos] = useState<Set<string>>(new Set());
  const [despachos, setDespachos] = useState<Set<string>>(new Set());
  const [manualKeys, setManualKeys] = useState<string[] | null>(null);
  const [ordering, setOrdering] = useState(false);
  const [categoryOrder, setCategoryOrder] = useState(false);
  const [pressed, setPressed] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number; width: number; cliente: string; mueble: string } | null>(null);
  const [sectionOf, setSectionOf] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  const syncQueueRef = useRef(createSyncQueue());
  const popRef = useRef<HTMLDivElement | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const dayBarRef = useRef<HTMLDivElement | null>(null);
  const [compact, setCompact] = useState(false);
  const manualRef = useRef<string[] | null>(null);
  const sheetRows = useRef(new Map<string, number>());
  const movesLeft = useRef(0);
  const moveQueue = useRef(Promise.resolve());
  const liveRevisionRef = useRef(new Map<string, number>());
  const confirmedPaintRef = useRef(new Map<string, { color: string | null; tagged: boolean }>());
  const pendingWriteCountRef = useRef(new Map<string, number>());

  const currentRail = useMemo(() => latestWorkWeek(page.days ?? []), [page.days]);
  const previousWeek = useMemo(() => {
    const anchorDay = currentRail[0]?.id;
    return anchorDay ? workWeekDays(page.days ?? [], anchorDay, -1) : [];
  }, [currentRail, page.days]);
  const showingPreviousWeek = showPreviousWeek && previousWeek.length > 0;
  const rail = showingPreviousWeek ? previousWeek : currentRail;
  const chosen = selectedDay || page.day || "";
  const ready = !selectedDay || selectedDay === page.day;
  const railIndex = Math.max(0, rail.findIndex((item) => item.id === chosen));

  useEffect(() => {
    if (!selectedDay) setShowPreviousWeek(false);
  }, [selectedDay]);

  useEffect(() => {
    setRotulos(readFlags(ROTULO_KEY));
    setDespachos(readFlags(DESPACHO_KEY));
  }, []);

  useEffect(() => {
    const node = dayBarRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setCompact(!entry.isIntersecting), {
      rootMargin: "-152px 0px 0px 0px",
      threshold: 0,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = railRef.current?.querySelector<HTMLElement>("[data-current='true']");
    node?.scrollIntoView({ inline: "center", block: "nearest" });
  }, [chosen]);

  useEffect(() => {
    const confirmed: Array<{ key: string; operationId?: string }> = [];
    for (const row of page.rows as Envio[]) {
      const key = envioKey(row);
      const local = pending[key];
      if (!local || pendingWriteCountRef.current.has(key)) continue;
      if (liveRevisionRef.current.get(key) !== local.revision) continue;
      if ((row.marcaHoja ?? null) !== local.color || row.etiquetadoHoja !== local.tagged) continue;
      confirmed.push({ key, operationId: local.operationId });
    }
    if (!confirmed.length) return;
    setPending((current) => {
      const next = { ...current };
      let changed = false;
      for (const item of confirmed) {
        if (next[item.key]?.revision !== liveRevisionRef.current.get(item.key)) continue;
        delete next[item.key];
        changed = true;
      }
      return changed ? next : current;
    });
    for (const item of confirmed) {
      if (!item.operationId) continue;
      void import("@/lib/firebase-sync")
        .then((firebase) => firebase.updateOperationStatus(item.operationId!, "confirmado", { error: null }))
        .catch(() => undefined);
    }
  }, [page.rows, pending]);

  useEffect(() => {
    setSelected(null);
    setSelectedSku("");
  }, [facet]);

  useEffect(() => {
    setSelectedSku("");
  }, [chosen]);

  useEffect(() => {
    setPending({});
    liveRevisionRef.current.clear();
    confirmedPaintRef.current.clear();
    pendingWriteCountRef.current.clear();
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
      } satisfies ViewRow;
    });
  }, [page.rows, pending]);

  const repeatedScope = useMemo(() => {
    if (facet === "todos") return viewed;
    return viewed.filter((row) => transporteVista(row) === facet);
  }, [viewed, facet]);

  const furnitureOptions = useMemo(() => {
    const options = new Map<string, { sku: string; mueble: string; units: number; markedUnits: number; missingUnits: number; mark: string | null }>();
    for (const row of repeatedScope) {
      const originalSku = extractSku(row.mueble);
      const sku = skuKey(originalSku);
      if (!sku) continue;
        const units = mueblesFromMueble(row.mueble);
      const current = options.get(sku);
      if (current) {
        current.units += units;
        if (row.color) current.markedUnits += units;
        else current.missingUnits += units;
      } else {
        options.set(sku, {
          sku: originalSku,
          mueble: row.mueble,
          units,
          markedUnits: row.color ? units : 0,
          missingUnits: row.color ? 0 : units,
          mark: row.color,
        });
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
  // Mantener una segunda guarda exacta evita que una transición de estado o un
  // ordenamiento manual pueda volver a incorporar filas de otro viaje.
  const visibleFiltered = useMemo(
    () => filteredScope.filter((row) => {
      if (facet !== "todos" && transporteVista(row) !== facet) return false;
      if (summaryFilter === "sin") return row.color === null;
      if (summaryFilter === "sin-etiquetar") return row.tagged === false;
      if (summaryFilter === "etiquetados") return row.tagged === true;
      if (summaryFilter === "varios-bultos") return row.units > 1;
      if (summaryFilter !== "todos") return row.color === summaryFilter;
      return true;
    }),
    [filteredScope, facet, summaryFilter],
  );
  const selectedRows = selectedSku
    ? visibleFiltered.filter((row) => skuKey(extractSku(row.mueble)) === selectedSku)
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
    .map((row, index) => ({ row, index, rank: skuCategoryRank(row.mueble) }))
    .sort((a, b) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.index - b.index)
    .map(({ row }) => row);
  const sequence = categoryOrder
    ? categoryOrderedTransportRows
    : manualKeys
    ? [
        ...manualKeys.map((key) => sheetOrderedTransportRows.find((row) => row.key === key)).filter((row): row is ViewRow => Boolean(row)),
        ...sheetOrderedTransportRows.filter((row) => !manualKeys.includes(row.key)),
      ]
    : sheetOrderedTransportRows;
  const rank = new Map(sequence.map((row, index) => [row.key, index]));
  const sorted = [...visibleFiltered].sort((a, b) => (rank.get(a.key) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.key) ?? Number.MAX_SAFE_INTEGER));
  const shown = sorted.slice(0, limit);
  const packNumbers = new Map(sorted.map((row, index) => [row.key, index + 1]));
  const packing = facet !== "todos";
  const renderScopeKey = [chosen, facet, query, summaryFilter, selectedSku, limit].join("\u001f");
  const sequenceRef = useRef(sequence);
  sequenceRef.current = sequence;

  useEffect(() => {
    if (movesLeft.current > 0) return;
    const map = new Map<string, number>();
    for (const row of viewed) if (row.sheetRow) map.set(row.key, row.sheetRow);
    sheetRows.current = map;
  }, [viewed]);

  function toggleFlag(key: string, current: Set<string>, set: (value: Set<string>) => void, storage: string) {
    if (storage === ROTULO_KEY) onActivity("confirmando rotulación");
    const next = new Set(current);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    set(next);
    writeFlags(storage, next);
  }

  function toggleSummaryFilter(filter: string) {
    setSummaryFilter((current) => current === filter ? "todos" : filter);
  }

  function setManual(keys: string[] | null) {
    manualRef.current = keys;
    setManualKeys(keys);
  }

  useEffect(() => {
    setOrdering(false);
    setCategoryOrder(false);
    setSectionOf({});
    setManual(null);
  }, [facet, chosen]);

  useEffect(() => {
    const manual = manualRef.current;
    if (!manual || facet === "todos") return;
    const current = viewed.filter((row) => facet !== "todos" && row.trans === facet.split(" · ")[0]).map((row) => row.key);
    const pending = manual.filter((key) => current.includes(key));
    if (current.join("|") === pending.join("|")) setManual(null);
  }, [viewed, facet]);

  function rememberSheet(from: number, want: number) {
    const next = new Map(sheetRows.current);
    for (const [id, rowNo] of next) {
      if (rowNo === from) next.set(id, want);
      else if (from < want && rowNo > from && rowNo <= want) next.set(id, rowNo - 1);
      else if (want < from && rowNo >= want && rowNo < from) next.set(id, rowNo + 1);
    }
    sheetRows.current = next;
  }

  async function relocate(key: string, neighbor: string, place: "before" | "after") {
    const from = sheetRows.current.get(key) ?? 0;
    const other = sheetRows.current.get(neighbor) ?? 0;
    if (!from || !other || from === other) {
      if (!from) setNotice("Para guardar el orden en la hoja hay que publicar el script nuevo.");
      return;
    }
    const want = place === "before"
      ? (from < other ? other - 1 : other)
      : (from < other ? other : other + 1);
    if (!want || want === from) return;
    const moved = await moveSheet({ data: { from, to: want } });
    if (!moved.ok) {
      setNotice(moved.error);
      return;
    }
    rememberSheet(from, want);
  }

  function queueMove(key: string, neighbor: string, place: "before" | "after") {
    movesLeft.current += 1;
    moveQueue.current = moveQueue.current.then(async () => {
      try {
        await relocate(key, neighbor, place);
      } finally {
        movesLeft.current -= 1;
        if (movesLeft.current === 0) onRefresh();
      }
    });
  }

  function insertKey(key: string, neighbor: string, place: "before" | "after") {
    const keys = (manualRef.current ?? sequenceRef.current.map((item) => item.key)).filter((item) => item !== key);
    const at = keys.indexOf(neighbor);
    if (at < 0) return false;
    keys.splice(place === "before" ? at : at + 1, 0, key);
    if (manualRef.current?.join("|") === keys.join("|")) return false;
    setManual(keys);
    const neighborRow = sequenceRef.current.find((item) => item.key === neighbor);
    if (neighborRow) setSectionOf((current) => ({ ...current, [key]: current[neighbor] ?? neighborRow.vuelta }));
    return true;
  }

  function startDrag(row: ViewRow, event: ReactPointerEvent<HTMLElement>) {
    if (!ordering || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pointerId = event.pointerId;
    const startY = event.clientY;
    const card = event.currentTarget.closest("[data-envio]") ?? event.currentTarget.parentElement?.querySelector("[data-envio]");
    const width = card?.getBoundingClientRect().width ?? 280;
    const before = (manualRef.current ?? sequenceRef.current.map((item) => item.key)).join("|");
    let active = false;
    let last: { neighbor: string; place: "before" | "after" } | null = null;
    setPressed(row.key);
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.style.removeProperty("user-select");
      document.body.style.touchAction = "";
      setPressed(null);
      setDragging(null);
      setGhost(null);
      if (!active || !last) return;
      const after = (manualRef.current ?? []).join("|");
      if (!after || after === before) return;
      queueMove(row.key, last.neighbor, last.place);
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!active) {
        if (Math.abs(ev.clientY - startY) < 8) return;
        active = true;
        if (!manualRef.current) setManual(sequenceRef.current.map((item) => item.key));
        document.body.style.setProperty("user-select", "none");
        document.body.style.touchAction = "none";
        setDragging(row.key);
        setGhost({ x: ev.clientX, y: ev.clientY, width: Math.min(width, 440), cliente: row.cliente, mueble: row.mueble });
      }
      ev.preventDefault();
      if (ev.clientY < 72) window.scrollBy(0, -12);
      else if (ev.clientY > window.innerHeight - 72) window.scrollBy(0, 12);
      setGhost((current) => (current ? { ...current, x: ev.clientX, y: ev.clientY } : current));
      const hit = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-envio]");
      const target = hit?.getAttribute("data-envio");
      if (!target || target === row.key) return;
      const rect = hit?.getBoundingClientRect();
      const place = rect && ev.clientY > rect.top + rect.height / 2 ? "after" : "before";
      if (insertKey(row.key, target, place)) last = { neighbor: target, place };
    };
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  }

  function bandOf(row: ViewRow) {
    return sectionOf[row.key] ?? row.vuelta;
  }
  const active = viewed.find((row) => row.key === selected) ?? null;

  function remember(row: ViewRow, color: string | null, tagged: boolean) {
    const previousRevision = liveRevisionRef.current.get(row.key) ?? 0;
    const revision = Math.max(Date.now() * 1000, previousRevision + 1);
    const operationId = `${row.key}|ROW:${row.sheetRow}|REV:${revision}`;
    liveRevisionRef.current.set(row.key, revision);
    pendingWriteCountRef.current.set(row.key, (pendingWriteCountRef.current.get(row.key) ?? 0) + 1);
    setPending((current) => {
      const previous = current[row.key];
      return {
        ...current,
        [row.key]: {
          color,
          tagged,
          baseColor: previous?.baseColor ?? row.marcaHoja,
          baseTagged: previous?.baseTagged ?? row.etiquetadoHoja,
          revision,
          operationId,
        },
      };
    });
    return { revision, operationId };
  }

  function persist(row: ViewRow, color: string | null, tagged: boolean) {
    if (isRetiro(row)) return;
    onActivity("haciendo un cambio de estado");
    setSavingKeys((current) => new Set(current).add(row.key));
    const { revision, operationId } = remember(row, color, tagged);
    setNotice(null);
    const next = { ...blankOverride(row.key, color), nota: tagged ? "etiquetado" : null, cliente: row.cliente, mueble: row.mueble, trans: row.trans, venta: row.venta };
    const liveStateId = liveStateIdForRow(row.key);
    if (!confirmedPaintRef.current.has(row.key)) {
      confirmedPaintRef.current.set(row.key, { color: row.marcaHoja, tagged: row.etiquetadoHoja });
    }
    const firebaseLiveState = import("@/lib/firebase-sync")
      .then(async (firebase) => {
        const updatedBy = typeof window !== "undefined"
          ? window.localStorage.getItem("pys-presence-name")?.slice(0, 80) || "usuario"
          : "usuario";
        const originSessionId = typeof window !== "undefined"
          ? window.sessionStorage.getItem("pys-presence-session")?.slice(0, 160) || undefined
          : undefined;
        const published = await firebase.publishLiveState({
          stateId: liveStateId,
          rowKey: row.key,
          sheetRow: row.sheetRow,
          day: row.source.day,
          cliente: row.cliente,
          mueble: row.mueble,
          trans: row.trans,
          venta: row.venta,
          color,
          tagged,
          status: "pendiente",
          updatedBy,
          originSessionId,
          revision,
        });
        return { firebase, published };
      })
      .catch((error) => {
        console.error("No se pudo publicar el estado vivo en Firebase", error);
        return null;
      });
    const firebaseOperation = import("@/lib/firebase-sync")
      .then(async (firebase) => {
        const operation = firebase.createOperation({
          operationId,
          rowKey: row.key,
          sheetRow: row.sheetRow,
          day: row.source.day,
          cliente: row.cliente,
          mueble: row.mueble,
          trans: row.trans,
          venta: row.venta,
          color,
          tagged,
          expectedColor: row.color,
          expectedTagged: row.tagged,
          status: "pendiente",
          attempts: 0,
          error: null,
        });
        const published = await firebase.publishOperation(operation);
        return { firebase, published };
      })
      .catch((error) => {
        console.error("No se pudo publicar la operación de sincronización en Firebase", error);
        return null;
      });
    const updateRemote = (result: Awaited<typeof firebaseOperation>, status: "procesando" | "confirmado" | "fallido", error: string | null = null) => {
      if (!result) return;
      const updates: Promise<unknown>[] = [];
      if (result.published) updates.push(result.firebase.updateOperationStatus(operationId, status, { error }));
      void firebaseLiveState.then((live) => {
        if (live?.published && liveRevisionRef.current.get(row.key) === revision) return live.firebase.updateLiveState(liveStateId, status);
        return undefined;
      }).catch((updateError) => {
        console.error("No se pudo actualizar el estado vivo en Firebase", updateError);
      });
      void Promise.all(updates).catch((error) => {
        console.error("No se pudo actualizar el estado de sincronización en Firebase", error);
      });
    };
    const rollbackLatest = (message: string, conflict = false) => {
      if (liveRevisionRef.current.get(row.key) !== revision) return;
      const rollback = confirmedPaintRef.current.get(row.key) ?? { color: row.marcaHoja, tagged: row.etiquetadoHoja };
      const rollbackRevision = Math.max(Date.now() * 1000, revision + 1);
      liveRevisionRef.current.set(row.key, rollbackRevision);
      setPending((current) => {
        const local = current[row.key];
        if (!local || local.revision !== revision) return current;
        return {
          ...current,
          [row.key]: { ...local, color: rollback.color, tagged: rollback.tagged, revision: rollbackRevision, operationId: undefined },
        };
      });
      setNotice(conflict
        ? "Otro usuario actualizó este envío. Se recargó el estado actual; revisalo antes de volver a editar."
        : message);
      void import("@/lib/firebase-sync").then(async (firebase) => {
        const updatedBy = typeof window !== "undefined"
          ? window.localStorage.getItem("pys-presence-name")?.slice(0, 80) || "usuario"
          : "usuario";
        const originSessionId = typeof window !== "undefined"
          ? window.sessionStorage.getItem("pys-presence-session")?.slice(0, 160) || undefined
          : undefined;
        await firebase.publishLiveState({
          stateId: liveStateId,
          rowKey: row.key,
          sheetRow: row.sheetRow,
          day: row.source.day,
          cliente: row.cliente,
          mueble: row.mueble,
          trans: row.trans,
          venta: row.venta,
          color: rollback.color,
          tagged: rollback.tagged,
          status: "fallido",
          updatedBy,
          originSessionId,
          revision: rollbackRevision,
        });
      }).catch((error) => console.error("No se pudo restaurar el estado vivo", error));
    };
    void (async () => {
      try {
        const painted = await syncQueueRef.current.enqueue(async () => {
          void firebaseOperation.then((result) => updateRemote(result, "procesando"));
          const expected = confirmedPaintRef.current.get(row.key) ?? { color: row.marcaHoja, tagged: row.etiquetadoHoja };
          const result = await processOperation({
            data: {
              operationId,
              row: row.sheetRow,
              cliente: row.cliente,
              mueble: row.mueble,
              trans: row.trans,
              venta: row.venta,
              color,
              tagged,
              expectedColor: expected.color,
              expectedTagged: expected.tagged,
            },
          });
          if (result.operationId !== operationId) throw new Error("La hoja devolvió una confirmación de operación distinta.");
          if (result.ok) {
            confirmedPaintRef.current.set(row.key, { color, tagged });
            if (liveRevisionRef.current.get(row.key) === revision) {
              try {
                await save({ data: next });
              } catch {
                if (liveRevisionRef.current.get(row.key) === revision) setNotice("El cambio se guardó en la hoja, pero no se pudo actualizar el respaldo local.");
              }
            }
          }
          return result;
        });
        if (!painted.ok) {
          void firebaseOperation.then((result) => updateRemote(result, "fallido", painted.error));
          rollbackLatest(painted.error, painted.conflict);
          return;
        }
        void firebaseOperation.then((result) => updateRemote(result, "confirmado"));
      } catch {
        const error = "No se pudo guardar el cambio en Apps Script.";
        void firebaseOperation.then((result) => updateRemote(result, "fallido", error));
        rollbackLatest("No se pudo guardar el cambio. Se restauró el último estado confirmado.");
      } finally {
        const remaining = Math.max(0, (pendingWriteCountRef.current.get(row.key) ?? 1) - 1);
        if (remaining > 0) {
          pendingWriteCountRef.current.set(row.key, remaining);
        } else {
          pendingWriteCountRef.current.delete(row.key);
          onActivity("inactivo");
          setSavingKeys((current) => {
            const nextKeys = new Set(current);
            nextKeys.delete(row.key);
            return nextKeys;
          });
          onRefresh(true);
        }
      }
    })();
  }

  function open(row: ViewRow) {
    if (isRetiro(row)) return;
    setSelected(row.key);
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
  const canGoPrevious = Boolean(previous || (!showingPreviousWeek && previousWeek.length));
  const canGoFollowing = Boolean(following || (showingPreviousWeek && currentRail.length));
  const dateLabel = shortDay(rail.find((day) => day.id === chosen)?.label || chosen || "Sin día");
  const transportLabel = facet === "todos" ? "Todos" : (page.facets ?? []).find((item) => item.id === facet)?.label ?? "Todos";

  function goPrevious() {
    if (previous) {
      onDay(previous.id);
      return;
    }
    const lastPreviousDay = previousWeek.at(-1);
    if (!showingPreviousWeek && lastPreviousDay) {
      setShowPreviousWeek(true);
      onDay(lastPreviousDay.id);
    }
  }

  function goFollowing() {
    if (following) {
      onDay(following.id);
      return;
    }
    if (showingPreviousWeek && currentRail.length) {
      setShowPreviousWeek(false);
      onDay(currentRail[0].id);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`sticky top-[9.5rem] z-10 transition-all duration-500 ease-out ${compact ? "translate-x-0 opacity-100" : "pointer-events-none h-0 -translate-x-8 overflow-hidden opacity-0"}`}
      >
        <div className="inline-flex items-center rounded-full border border-line bg-card/95 px-4 py-2 shadow-md backdrop-blur">
          <span className="text-sm font-bold">{dateLabel}</span>
          <span className="ml-8 text-sm font-bold text-deposito">{transportLabel}</span>
        </div>
      </div>

      <div className="flex flex-col gap-3">
      <div ref={dayBarRef} className="flex items-center gap-2">
        <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!canGoPrevious} onClick={goPrevious} aria-label={previous ? "Día anterior" : "Semana anterior"}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div ref={railRef} className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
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
        </div>
        <button type="button" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line bg-card disabled:opacity-40" disabled={!canGoFollowing} onClick={goFollowing} aria-label={following ? "Día siguiente" : "Volver a la semana actual"}>
          <ChevronRight className="h-5 w-5" />
        </button>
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
                      onDone={() => toggleFlag(`${chosen}|${item.id}`, despachos, setDespachos, DESPACHO_KEY)}
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div role="status" aria-live="polite" className="flex flex-wrap items-stretch gap-2 rounded-xl border border-line bg-card p-2 text-sm">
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
          <button key={state.id} type="button" aria-pressed={summaryFilter === state.id} onClick={() => toggleSummaryFilter(state.id)} className={`flex min-h-11 items-center gap-2 rounded-lg px-3 transition-colors ${state.soft} ${summaryFilter === state.id ? "ring-2 ring-deposito ring-offset-1" : ""}`}>
            <span className={`size-3 shrink-0 rounded-sm ${state.swatch}`} aria-hidden="true" />
            <span>{state.label}</span>
            <strong>{state.units}</strong>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {packing ? (
          <>
            <button type="button" aria-pressed={categoryOrder} onClick={() => { setCategoryOrder((value) => !value); setOrdering(false); }} className={`min-h-11 rounded-xl px-3 font-bold ${categoryOrder ? "bg-deposito text-paper" : "border border-line bg-card"}`}>
              {categoryOrder ? "Orden por categoría: activo" : "Ordenar por categoría"}
            </button>
            <button type="button" aria-pressed={ordering} onClick={() => { setOrdering((value) => !value); setCategoryOrder(false); }} className={`min-h-11 rounded-xl px-3 font-bold ${ordering ? "bg-deposito text-paper" : "border border-line bg-card"}`}>
              {ordering ? "Listo" : "Orden manual"}
            </button>
          </>
        ) : null}
      </div>
      </div>

      {!ready ? <p className="text-sm text-muted">Cargando este día…</p> : null}
      {notice ? <p className="rounded-xl bg-alert-soft px-3 py-2 text-sm text-alert">{notice}</p> : null}

      {selectedSku && selectedOption ? (
        <div className="flex flex-col gap-2">
          {selectedRows.map((row) => {
              const mark = markById(row.color);
              return (
            <article
              key={row.key}
              data-envio={row.key}
              role="button"
              tabIndex={0}
              onClick={() => open(row)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  open(row);
                }
              }}
              className={`relative cursor-pointer rounded-xl border border-line p-3 pb-11 transition-colors ${isRetiro(row) ? "bg-gray-500/40" : mark?.soft ?? "bg-card"} ${selected === row.key ? "outline outline-2 outline-deposito" : "hover:brightness-95"}`}
            >
              {ordering ? <DragGrip onPointerDown={(event) => startDrag(row, event)} /> : null}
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
      ) : (
      <>
      <div className={`hidden md:block ${ordering ? "pl-4" : ""}`}>
      <div className={`rounded-xl border border-line bg-card ${ordering ? "overflow-visible" : "overflow-hidden"}`}>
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
              const lifted = dragging === row.key;
              const held = pressed === row.key || lifted;
              return (
                <Fragment key={row.key}>
                  {split ? (
                    <tr className="bg-deposito-soft">
                      <td colSpan={packing ? 7 : 6} className="px-3 py-2 text-sm font-bold">{band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`}</td>
                    </tr>
                  ) : null}
                  <tr data-envio={row.key} onClick={() => open(row)} className={`border-t border-line transition-colors ${held ? "bg-deposito-soft outline outline-2 outline-deposito" : "cursor-pointer"} ${lifted ? "border-dashed opacity-60" : ""} ${isRetiro(row) ? "bg-gray-500/40 cursor-not-allowed" : !held && row.color ? markById(row.color)?.soft : ""} ${selected === row.key && !held ? "outline outline-deposito" : ""}`}>
                    {packing ? (
                      <td className="relative px-3 py-2">
                        {ordering ? <DragGrip onPointerDown={(event) => startDrag(row, event)} /> : null}
                        <PackMark
                          number={number ?? 0}
                          done={rotulos.has(row.key)}
                          onToggle={() => toggleFlag(row.key, rotulos, setRotulos, ROTULO_KEY)}
                          disabled={isRetiro(row)}
                        />
                      </td>
                    ) : null}
                    <td className="px-3 py-2"><Swatch id={row.color} /></td>
                    <td className="px-3 py-2 font-bold"><span className="inline-flex flex-wrap items-center gap-2">{lifted ? "Soltar aquí" : row.cliente || "Sin cliente"}{!lifted && row.color === "cancelado" ? <CancelBadge /> : !lifted && row.tagged ? <TagBadge /> : null}</span></td>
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

      <div key={`mobile-${renderScopeKey}`} className={`flex flex-col gap-2 md:hidden ${ordering ? "pl-4" : ""}`}>
        {shown.map((row, index) => {
          const mark = markById(row.color);
          const band = bandOf(row);
          const previous = shown[index - 1];
          const split = Boolean(band || (previous && bandOf(previous))) && (!previous || bandOf(previous) !== band || previous.trans !== row.trans);
          const number = packNumbers.get(row.key);
          const lifted = dragging === row.key;
          const held = pressed === row.key || lifted;
          return (
            <Fragment key={row.key}>
              {split ? <p className="rounded-xl bg-deposito-soft px-3 py-2 text-sm font-bold">{band ? `${band} · ${row.trans}` : `Sin separar · ${row.trans}`}</p> : null}
              <div className="relative">
              {ordering ? <DragGrip onPointerDown={(event) => startDrag(row, event)} /> : null}
              <div data-envio={row.key} onClick={() => open(row)} className={`relative rounded-xl border p-3 pb-11 text-left transition-colors ${held ? "border-deposito bg-deposito-soft" : "cursor-pointer border-line bg-card"} ${lifted ? "border-dashed opacity-60" : ""} ${isRetiro(row) ? "bg-gray-500/40 cursor-not-allowed" : !held ? mark?.soft ?? "" : ""}`}>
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
                    {lifted ? "Soltar aquí" : row.cliente || "Sin cliente"}{!lifted && row.color === "cancelado" ? <span className="ml-2"><CancelBadge /></span> : !lifted && row.tagged ? <span className="ml-2"><TagBadge /></span> : null}
                  </p>
                  <Swatch id={row.color} />
                </div>
                <p className="mt-1 text-sm"><MuebleText text={row.mueble} marks={row.resalte} /></p>
                <p className="mt-1 text-sm text-muted">{transporteVista(row)}{row.venta ? ` · ${row.venta}` : ""}</p>
                <BultosBadge units={row.units} className="absolute right-3 bottom-2" />
              </div>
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
          onTag={() => {
            if (active.color === "cancelado") return;
            void persist(active, active.color, !active.tagged);
          }}
          onClear={() => {
            setSelected(null);
            void persist(active, null, false);
          }}
          onClose={() => setSelected(null)}
          saving={savingKeys.has(active.key)}
        />
      ) : null}

      {ghost ? (
        <div
          className="pointer-events-none fixed z-50 rounded-2xl border-2 border-deposito bg-card p-3 shadow-2xl"
          style={{
            top: Math.max(12, ghost.y - 28),
            left: `clamp(12px, ${ghost.x - 28}px, calc(100vw - ${ghost.width + 12}px))`,
            width: ghost.width,
          }}
        >
          <p className="font-bold">{ghost.cliente || "Sin cliente"}</p>
          <p className="mt-1 line-clamp-2 text-sm text-muted">{ghost.mueble || "Sin mueble"}</p>
        </div>
      ) : null}

      <button
        className={`fixed left-5 bottom-5 z-30 grid h-12 w-12 place-items-center rounded-full bg-deposito text-paper shadow-lg transition duration-300 ${compact ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"}`}
        aria-label="Volver a los filtros"
      >
        <ChevronUp className="h-6 w-6" />
      </button>
    </div>
  );
}

function DragGrip({ onPointerDown }: { onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void }) {
  return (
    <button
      type="button"
      aria-label="Arrastrar para ordenar"
      data-grip=""
      onPointerDown={onPointerDown}
      onClick={(event) => event.stopPropagation()}
      className="absolute top-1/2 -left-4 z-10 h-8 w-1.5 -translate-y-1/2 touch-none cursor-grab rounded-full bg-muted active:bg-deposito"
    />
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
  else if (normalized === "ME") classes = "border border-transport-me bg-transport-me text-ink";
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
  onTag,
  onClear,
  onClose,
  saving,
  popRef,
}: {
  row: ViewRow;
  onPaint: (color: string | null) => void;
  onTag: () => void;
  onClear: () => void;
  onClose: () => void;
  saving: boolean;
  popRef: RefObject<HTMLDivElement | null>;
}) {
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
        </div>
        <button type="button" onClick={onClose} className="min-h-9 rounded-lg px-2 text-sm text-muted">{saving ? "Sincronizando… · Cerrar" : "Cerrar"}</button>
      </div>
      {row.color === "cancelado" ? (
        <p className="mb-2 flex min-h-11 items-center justify-center rounded-xl bg-swatch-cancelado font-bold text-paper">Cancelado</p>
      ) : (
        <button type="button" onClick={onTag} className={`mb-2 min-h-11 w-full rounded-xl font-bold ${row.tagged ? "bg-deposito text-paper" : "border border-line"}`}>
          {row.tagged ? "Etiquetado" : "Marcar como etiquetado"}
        </button>
      )}
      <div className="grid grid-cols-1 gap-1">
        {MARKS.map((mark) => (
          <button key={mark.id} type="button" onClick={() => onPaint(mark.id)} className={`flex min-h-10 items-center gap-2 rounded-lg px-2 text-left text-sm font-bold ${row.color === mark.id ? "outline outline-deposito" : ""} ${mark.soft}`}>
            <span className={`h-4 w-4 rounded-sm ${mark.swatch}`} />
            {mark.label}
          </button>
        ))}
      </div>
      <button type="button" onClick={onClear} className="mt-2 min-h-11 w-full rounded-xl border border-line font-bold tracking-wide">
        REESTABLECER
      </button>
    </div>
    </div>
  );
}
