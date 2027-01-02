export type SourceKind = "live" | "copia";

export type Precio = {
  sku: string;
  articulo: string;
  pvp: string;
  color: string;
  familia: string;
};

export type Envio = {
  day: string;
  grupo: string;
  viaje: string;
  vuelta: string;
  cliente: string;
  mueble: string;
  trans: string;
  estado: string;
  venta: string;
  marcaHoja: string | null;
  etiquetadoHoja: boolean;
  resalte: string;
  /** Texto de la columna F de la hoja (nota libre del pedido). */
  nota?: string;
  statusChangedBy?: string | null;
  statusChangedAt?: number | null;
  taggedChangedBy?: string | null;
  taggedChangedAt?: number | null;
  sheetRevision?: number;
  liveStateId?: string;
  liveRevision?: number;
  liveStatus?: "pendiente" | "procesando" | "confirmado" | "fallido" | "conflicto";
  liveDirty?: boolean;
  liveBaseColor?: string | null;
  liveBaseTagged?: boolean;
  liveBaseSheetRevision?: number;
  liveConflictColor?: string | null;
  liveConflictTagged?: boolean;
  liveConflictHasState?: boolean;
  liveConflictSheetRevision?: number;
  liveConflictMessage?: string | null;
  sheetRow: number;
};

export type Armado = {
  venta: string;
  mueble: string;
  sku: string;
  fecha: string;
  separado: string;
  estado: string;
  entrega: string;
  urgente: string;
  sheetRow: number;
};

export type Workbook = {
  source: SourceKind;
  note: string;
  updatedAt: string;
  fileUrl: string;
  precios: Precio[];
  envioDays: string[];
  envios: Envio[];
  armados: Armado[];
};

export type SheetId = "precios" | "envios" | "armados";

export type Facet = { id: string; label: string; count: number; dispatchCount?: number; unassembledCount?: number };

export type ArmadosSummary = { desarmadosSinEntregar: number };

export type SheetPayload = {
  sheet: SheetId;
  total: number;
  day?: string;
  days?: Facet[];
  armadosSummary?: ArmadosSummary;
  facets?: Facet[];
  groups?: Facet[];
  rows: Array<Precio | Envio | Armado>;
};

export type Summary = {
  ultimoDia: string;
  counts: {
    precios: number;
    enviosUltimoDia: number;
    armadosPendientes: number;
    armados: number;
  };
  previewEnvios: Envio[];
  days: Facet[];
};

export type Meta = {
  source: SourceKind;
  note: string;
  updatedAt: string;
  fileUrl: string;
  pending: boolean;
  live: boolean;
  script: boolean;
  syncVersion?: string;
  scriptError?: string;
  loginUrl?: string;
};

export type PresenceUser = {
  sessionId: string;
  name: string;
  action: string;
  updatedAt: number;
};

export type SummaryResult = Meta & { summary: Summary };
export type SheetResult = Meta & { page: SheetPayload };

export const SHEET_FILE_URL =
  "https://docs.google.com/spreadsheets/d/1TPVXZE6Q7GqOoXARpoX5h8OhkHND1R1WeFsKp2f9i70/edit";
