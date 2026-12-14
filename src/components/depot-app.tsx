import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Archive,
  Boxes,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Hammer,
  LayoutDashboard,
  Menu,
  Package,
  RefreshCw,
  Search,
  Sprout,
  Tag,
  Truck,
  Undo2,
  X,
} from "lucide-react";
import { redirectToLoginIfRequired, useRefetchWhenConnectorReady } from "@/lib/app-data";
import { catchUpSheet, fetchSheet, fetchSummary, saveScriptUrl } from "@/lib/workbook.functions";
import scriptSource from "../../apps-script/Codigo.gs?raw";
import { EnviosBoard } from "@/components/envios-board";
import { isOpenCaso, laneOf, stockHasDiff } from "@/lib/parse-workbook";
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
} from "@/lib/workbook-types";

type NavId = "tablero" | SheetId;
type Mode = "deposito" | "oficina";

const NAV: { id: SheetId; name: string; group: Mode; hidden?: boolean }[] = [
  { id: "envios", name: "ENVIOS INTERIOR", group: "deposito" },
  { id: "stock", name: "RECUENTO DE STOCK", group: "deposito" },
  { id: "armados", name: "MUEBLES ARMADOS", group: "deposito" },
  { id: "flex", name: "ENVIOS FLEX", group: "deposito" },
  { id: "devoluciones", name: "DEVOLUCIONES SINIESTROS", group: "deposito" },
  { id: "precios", name: "LISTA DE PRECIOS", group: "oficina" },
  { id: "reclamar", name: "RECLAMAR", group: "oficina" },
  { id: "historico", name: "HISTORICO-DEV-SIN", group: "oficina", hidden: true },
  { id: "reserva", name: "RESERVA DE STOCK", group: "oficina", hidden: true },
  { id: "claveles", name: "CLAVELES", group: "oficina", hidden: true },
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

function matches(query: string, parts: Array<string | undefined>) {
  const needle = query.trim().toLocaleLowerCase("es");
  if (!needle) return true;
  return parts.join(" ").toLocaleLowerCase("es").includes(needle);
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

function ScriptConnect({ error, onSaved }: { error?: string; onSaved: () => void }) {
  const save = useServerFn(saveScriptUrl);
  const [url, setUrl] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setLocalError(null);
    const result = await save({ data: { url } });
    setBusy(false);
    if (!result.ok) {
      setLocalError(result.error);
      return;
    }
    onSaved();
  }

  return (
    <section className="mx-4 mt-4 rounded-xl border border-line bg-card p-4">
      <h2 className="text-base font-bold">Conectar la hoja con Apps Script</h2>
      <p className="mt-1 text-sm text-muted">
        Se conecta una sola vez. El resto de las personas abre esta misma app: no tienen que pegar la URL. No abras esa URL en esta pantalla, porque Google tapa la vista.
      </p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
        <li>En la hoja: Extensiones, Apps Script. Pegá el código y guardá.</li>
        <li>Arriba a la derecha del editor, botón azul Implementar. Elegí Nueva implementación.</li>
        <li>Al lado de Seleccionar tipo, tocá el engranaje y elegí Aplicación web.</li>
        <li>Ejecutar como: Yo. Quién tiene acceso: Cualquier persona. Dale a Implementar y aceptá el permiso.</li>
        <li>En esa misma ventana aparece URL de la aplicación web. Termina en /exec. Ese es el que se pega acá.</li>
        <li>Si ya lo cerraste: Implementar, Gestionar implementaciones. La URL está debajo de la implementación.</li>
        <li>Si ya lo habías publicado, volvé a hacer Implementar, Nueva implementación. Si no, el color no llega a la hoja.</li>
      </ol>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-bold">Ver el código</summary>
        <button
          type="button"
          className="mt-2 min-h-11 rounded-xl border border-line px-3 text-sm font-bold"
          onClick={() => {
            void navigator.clipboard.writeText(scriptSource);
            setCopied(true);
          }}
        >
          {copied ? "Copiado" : "Copiar código"}
        </button>
        <pre className="mt-2 max-h-48 overflow-auto rounded-xl bg-paper p-3 text-xs">{scriptSource}</pre>
      </details>
      <form onSubmit={(event) => void submit(event)} className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://script.google.com/macros/s/…/exec"
          className="min-h-11 flex-1 rounded-xl border border-line bg-paper px-3"
        />
        <button type="submit" disabled={busy || !url.trim()} className="min-h-11 rounded-xl bg-deposito px-4 font-bold text-paper">
          {busy ? "Conectando…" : "Conectar"}
        </button>
      </form>
      {localError || error ? <p className="mt-2 text-sm text-alert">{localError || error}</p> : null}
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-line bg-card px-4 py-8 text-center text-muted">{text}</p>;
}

export function DepotApp({ initial }: { initial: SummaryResult }) {
  const summaryFn = useServerFn(fetchSummary);
  const sheetFn = useServerFn(fetchSheet);
  const catchFn = useServerFn(catchUpSheet);
  const [meta, setMeta] = useState<Meta>(initial);
  const [summary, setSummary] = useState(initial.summary);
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
  const [scriptOpen, setScriptOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const navRef = useRef(nav);
  const dayRef = useRef(day);
  const pageRef = useRef(page);
  const requestRef = useRef(0);
  navRef.current = nav;
  dayRef.current = day;
  pageRef.current = page;

  const refresh = useCallback(async (fresh = false) => {
    const gen = ++requestRef.current;
    const requestedDay = dayRef.current;
    const current = navRef.current;
    const next = await summaryFn({ data: { fresh } });
    if (gen !== requestRef.current) return;
    setMeta(next);
    setSummary(next.summary);
    if (current === "tablero") return;
    const loaded = await sheetFn({
      data: { sheet: current, day: current === "envios" ? requestedDay : undefined },
    });
    if (gen !== requestRef.current) return;
    setMeta(loaded);
    setPage(loaded.page);
    setLoadingPage(false);
  }, [sheetFn, summaryFn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const pendingRef = useRef(meta.pending);
  pendingRef.current = meta.pending;

  useEffect(() => {
    let stop = false;
    const loop = async () => {
      while (!stop) {
        const result = await catchFn();
        if (stop) return;
        if (result.changed) await refresh(false);
        await new Promise((resolve) => window.setTimeout(resolve, pendingRef.current ? 2000 : 8000));
      }
    };
    const start = window.setTimeout(() => void loop(), 1500);
    return () => {
      stop = true;
      window.clearTimeout(start);
    };
  }, [catchFn, refresh]);

  useRefetchWhenConnectorReady(meta.pending, refresh);

  useEffect(() => {
    const saved = window.localStorage.getItem("pys-modo");
    if (saved === "oficina" || saved === "deposito") setMode(saved);
  }, []);

  useEffect(() => {
    if (nav === "tablero") return;
    const gen = ++requestRef.current;
    let cancel = false;
    if (pageRef.current?.sheet !== nav) setLoadingPage(true);
    void sheetFn({ data: { sheet: nav, day: nav === "envios" ? day : undefined } }).then((loaded) => {
      if (cancel || gen !== requestRef.current) return;
      setMeta(loaded);
      setPage(loaded.page);
      setLoadingPage(false);
    });
    return () => {
      cancel = true;
    };
  }, [day, nav, sheetFn]);

  function openNav(next: NavId) {
    setNav(next);
    setMenuOpen(false);
    setQuery("");
    setFacet("todos");
    setOnly(next === "stock" || next === "devoluciones" || next === "armados");
    setLimit(next === "envios" ? 80 : 40);
    if (next !== "envios") setDay(undefined);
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

  const activeName = nav === "tablero" ? "Tablero" : (NAV.find((item) => item.id === nav)?.name ?? "");

  return (
    <div className="min-h-screen bg-paper text-ink">
      <div className="mx-auto flex max-w-6xl">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-4 overflow-y-auto border-r border-line bg-card p-4 md:flex">
          <Brand />
          <ModeSwitch mode={mode} onChange={changeMode} />
          <NavList current={nav} items={ordered} counts={summary.counts} onOpen={openNav} />
        </aside>
        <div className="min-w-0 flex-1">
          <header className="sticky top-0 z-20 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="inline-flex size-11 items-center justify-center rounded-xl border border-line bg-card md:hidden"
                onClick={() => setMenuOpen(true)}
                aria-label="Abrir hojas"
              >
                <Menu className="size-5" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold tracking-wide text-muted uppercase">
                  {mode === "deposito" ? "Depósito" : "Oficina"}
                </p>
                <h1 className="truncate text-xl font-bold">{activeName}</h1>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSyncing(true);
                  void refresh(true).finally(() => setSyncing(false));
                }}
                disabled={syncing}
                className="inline-flex h-11 items-center gap-1 rounded-xl border border-line bg-card px-3 disabled:opacity-70"
                aria-label="Actualizar desde la hoja"
              >
                <RefreshCw className={`size-5 ${syncing ? "animate-spin" : ""}`} />
                <span className="hidden text-sm font-bold sm:inline">{syncing ? "Actualizando" : "Actualizar"}</span>
              </button>
              <a
                href={meta.fileUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-deposito px-3 text-sm font-bold text-paper"
              >
                Ver hoja
                <ExternalLink className="size-4" aria-hidden="true" />
              </a>
            </div>
            <p className="mt-2 text-sm text-muted">
              {meta.live
                ? meta.script
                  ? "En vivo con Apps Script"
                  : "En vivo con Google Sheets"
                : "Copia de la hoja"}{" "}
              · {stamp(meta.updatedAt)}
              {syncing ? " · actualizando…" : meta.pending ? " · conectando…" : ""}
            </p>
          </header>
          {!meta.live || scriptOpen ? (
            <ScriptConnect
              error={meta.scriptError}
              onSaved={() => {
                setScriptOpen(false);
                void refresh();
              }}
            />
          ) : meta.script ? (
            <div className="px-4 pt-3">
              <button type="button" className="text-sm font-bold text-deposito" onClick={() => setScriptOpen(true)}>
                Cambiar la URL de Apps Script
              </button>
            </div>
          ) : null}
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
            {nav === "tablero" ? (
              <Tablero
                summary={summary}
                mode={mode}
                onOpen={openNav}
              />
            ) : loadingPage || !page || page.sheet !== nav ? (
              <p className="text-muted">Cargando hoja…</p>
            ) : (
              <SheetBody
                page={page}
                query={query}
                facet={facet}
                only={only}
                limit={limit}
                onQuery={setQuery}
                onFacet={setFacet}
                onOnly={setOnly}
                onMore={() => setLimit((value) => value + 40)}
                onDay={(next) => {
                  setDay(next);
                  setFacet("todos");
                  setLimit(40);
                }}
                selectedDay={day}
                onRefresh={() => void refresh()}
              />
            )}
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

function Brand() {
  return (
    <div>
      <p className="text-lg font-bold leading-tight">Precios y Stock</p>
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
    </nav>
  );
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
          { id: "stock" as const, label: "Stock con diferencia", value: summary.counts.diferencias, hint: `${summary.counts.stock} productos contados` },
          { id: "devoluciones" as const, label: "Devoluciones abiertas", value: summary.counts.abiertas, hint: "Sin reintegrar" },
          { id: "armados" as const, label: "Armados sin entregar", value: summary.counts.armadosPendientes, hint: `${summary.counts.armados} en la hoja` },
        ]
      : [
          { id: "precios" as const, label: "Precios cargados", value: summary.counts.precios, hint: "Lista local" },
          { id: "reclamar" as const, label: "Para reclamar", value: summary.counts.reclamar, hint: "Hoja RECLAMAR" },
          { id: "historico" as const, label: "Histórico", value: summary.counts.historico, hint: "Casos cerrados" },
          { id: "reserva" as const, label: "Reservas", value: summary.counts.reserva, hint: "Filas con producto" },
        ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-2 sm:grid-cols-2">
        <Legend tone="deposito" title="Depósito" text="Pendiente, piezas, cajas y armado." />
        <Legend tone="oficina" title="Oficina" text="Precios, reclamos y notas administrativas." />
      </div>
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
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">{titleDay(summary.ultimoDia) || "Envíos"}</h2>
        {summary.previewEnvios.length === 0 ? <Empty text="No hay envíos en el último día." /> : summary.previewEnvios.map((row, index) => <EnvioCard key={`${row.venta}-${index}`} row={row} />)}
        <button type="button" onClick={() => onOpen("envios")} className="min-h-11 rounded-xl border border-line bg-card font-bold">
          Ver el día completo
        </button>
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-bold">Diferencias de stock</h2>
        {summary.previewDiffs.length === 0 ? <Empty text="No hay diferencias." /> : summary.previewDiffs.map((row) => <StockCard key={row.sku} row={row} />)}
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
  onRefresh: () => void;
  selectedDay?: string;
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
        selectedDay={props.selectedDay}
      />
    );
  }
  if (page.sheet === "stock") return <StockView {...props} rows={page.rows as StockRow[]} />;
  if (page.sheet === "precios") return <PreciosView {...props} rows={page.rows as Precio[]} facets={page.facets ?? []} />;
  if (page.sheet === "devoluciones" || page.sheet === "historico" || page.sheet === "reclamar") {
    return <CasosView {...props} rows={page.rows as Caso[]} facets={page.facets ?? []} kind={page.sheet} />;
  }
  if (page.sheet === "armados") return <ArmadosView {...props} rows={page.rows as Armado[]} facets={page.facets ?? []} />;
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
  facets,
  query,
  facet,
  only,
  limit,
  onQuery,
  onFacet,
  onOnly,
  onMore,
}: {
  rows: Armado[];
  facets: { id: string; label: string; count: number }[];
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
    if (only && row.entrega.toUpperCase() === "ENTREGADO") return false;
    if (facet !== "todos" && row.fecha !== facet) return false;
    return matches(query, [row.venta, row.mueble, row.estado, row.entrega]);
  });
  const shown = filtered.slice(0, limit);
  return (
    <div className="flex flex-col gap-3">
      <SearchField value={query} onChange={onQuery} placeholder="Venta o mueble" />
      <Chips active={facet} onPick={onFacet} items={[{ id: "todos", label: "Todas las fechas" }, ...facets.slice(0, 10)]} />
      <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
        <input type="checkbox" checked={only} onChange={(event) => onOnly(event.target.checked)} />
        Solo sin entregar
      </label>
      {shown.map((row, index) => {
        const done = row.entrega.toUpperCase() === "ENTREGADO";
        return (
          <article key={`${row.venta}-${index}`} className={`rounded-2xl border border-line border-l-4 bg-card p-3 ${done ? "border-l-line" : "border-l-deposito"}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm text-muted">Venta {row.venta} · {titleDay(row.fecha)}</p>
                <h3 className="font-bold">{row.mueble}</h3>
              </div>
              <Pill tone={done ? "cerrado" : "deposito"}>{row.entrega || row.estado || "Sin estado"}</Pill>
            </div>
            <div className="mt-2 flex gap-2">
              {row.estado ? <Pill tone="oficina">{row.estado}</Pill> : null}
              {row.separado ? <Pill tone="deposito">{row.separado === "SI" ? "Separado" : row.separado}</Pill> : null}
            </div>
          </article>
        );
      })}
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
