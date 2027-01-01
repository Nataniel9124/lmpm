import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
  type Unsubscribe,
} from "firebase/firestore";
import { envioKey } from "./marks.ts";

/**
 * Identidad real de un estado vivo, sin sufijos históricos.
 * Los documentos antiguos usaban como stateId/rowKey la clave completa
 * `envios|...|ROW:<n>|REV:<revision>` (una revisión = un documento), así
 * que agrupar por rowKey crudo dejaba varias revisiones "últimas" por
 * fila y el overlay elegía una arbitraria o ninguna. Acá se normaliza
 * quitando los sufijos ROW:/REV: finales (y el ROW: duplicado que
 * aparece en algunos documentos viejos).
 */
export function liveStateIdentityKey(state: Pick<LiveState, "day" | "cliente" | "mueble" | "trans" | "venta" | "rowKey">): string {
  const fromFields = envioKey({
    day: state.day ?? "",
    cliente: state.cliente ?? "",
    mueble: state.mueble ?? "",
    trans: state.trans ?? "",
    venta: state.venta ?? "",
  });
  const raw = (state.rowKey ?? "").trim();
  if (!raw) return fromFields;
  const stripped = raw
    .replace(/\|ROW:\d+(\|ROW:\d+)?(\|REV:\d+)?$/i, "")
    .replace(/\|REV:\d+$/i, "");
  // Solo se usa la forma recortada si conserva la estructura de identidad;
  // en caso contrario (formatos live-... ya cortos) manda la de campos.
  return stripped.startsWith("envios|") ? stripped : fromFields;
}

export type SyncOperationStatus = "pendiente" | "procesando" | "confirmado" | "fallido";

export type SyncOperation = {
  operationId: string;
  rowKey: string;
  sheetRow: number;
  day: string;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  color: string | null;
  tagged: boolean;
  expectedColor: string | null;
  expectedTagged: boolean;
  status: SyncOperationStatus;
  attempts: number;
  error: string | null;
  actor?: string | null;
  beforeColor?: string | null;
  beforeTagged?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
};

export type LiveStateStatus = "pendiente" | "procesando" | "confirmado" | "fallido" | "conflicto";

export type LiveState = {
  stateId: string;
  rowKey: string;
  sheetRow: number;
  day: string;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  color: string | null;
  tagged: boolean;
  dirty?: boolean;
  baseColor?: string | null;
  baseTagged?: boolean;
  baseSheetRevision?: number;
  conflictColor?: string | null;
  conflictTagged?: boolean;
  conflictHasState?: boolean;
  conflictSheetRevision?: number;
  conflictMessage?: string | null;
  status: LiveStateStatus;
  updatedBy: string;
  statusChangedBy?: string | null;
  statusChangedAt?: unknown;
  taggedChangedBy?: string | null;
  taggedChangedAt?: unknown;
  originSessionId?: string;
  revision?: number;
  sheetRevision?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
};

export type LiveStateAuditPatch = Partial<Pick<LiveState,
  "statusChangedBy" | "statusChangedAt" | "taggedChangedBy" | "taggedChangedAt"
>>;

export type PresenceAction =
  | "viendo un transporte"
  | "viendo muebles repetidos"
  | "haciendo un cambio de estado"
  | "confirmando rotulación"
  | "inactivo";

export type FirebasePresence = {
  sessionId: string;
  name: string;
  email: string;
  action: PresenceAction;
  day: string;
  transport: string | null;
  updatedAt?: unknown;
};

export type FirebaseNotification = {
  id: string;
  kind: "nuevo" | "cancelado" | "armado";
  day: string;
  trans: string;
  count: number;
  sku?: string;
  mueble?: string;
  venta?: string;
  createdAt: string;
  read: boolean;
  storageDay: string;
  originSessionId?: string;
};

const OPERATIONS_COLLECTION = "lmpm_operations";
const LIVE_STATE_COLLECTION = "lmpm_live_state";
const DISPATCH_COLLECTION = "lmpm_dispatch";
const PRESENCE_COLLECTION = "lmpm_presence";
const NOTIFICATIONS_COLLECTION = "lmpm_notifications";

function clean(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function currentStorageDay(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

async function resolveDb(db?: Firestore): Promise<Firestore | null> {
  if (db) return db;
  const { ensureFirebaseAuth, getFirebaseDb } = await import("./firebase.runtime.ts");
  const resolvedDb = getFirebaseDb();
  if (!resolvedDb || !(await ensureFirebaseAuth())) return null;
  return resolvedDb;
}

export function operationIdForEnvio(row: {
  day: string;
  cliente: string;
  mueble: string;
  trans: string;
  venta: string;
  sheetRow: number;
}): string {
  return `${envioKey(row)}|ROW:${row.sheetRow}`;
}

export function liveStateIdForRow(rowKey: string): string {
  let first = 2166136261;
  let second = 2246822519;
  for (let index = 0; index < rowKey.length; index += 1) {
    const code = rowKey.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ (code + index), 2246822519);
  }
  return `live-${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0).toString(16).padStart(8, "0")}`;
}

export type TransportDispatch = { id: string; day: string; transport: string; done: boolean; updatedBy: string };

export function transportDispatchId(day: string, transport: string): string {
  const value = `${clean(day)}|${clean(transport).toLocaleUpperCase("es")}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return `dispatch-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export async function publishTransportDispatch(input: Omit<TransportDispatch, "id">, db?: Firestore): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  const id = transportDispatchId(input.day, input.transport);
  await setDoc(doc(resolvedDb, DISPATCH_COLLECTION, id), {
    ...input,
    id,
    day: clean(input.day),
    transport: clean(input.transport),
    updatedBy: clean(input.updatedBy).slice(0, 254) || "usuario",
    updatedAt: serverTimestamp(),
  }, { merge: true });
  return true;
}

export function listenTransportDispatches(
  day: string,
  listener: (dispatches: TransportDispatch[]) => void,
  onError?: (error: unknown) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb || !day) return;
    unsubscribe = onSnapshot(
      query(collection(resolvedDb, DISPATCH_COLLECTION), where("day", "==", clean(day))),
      (snapshot) => {
        if (stopped) return;
        listener(snapshot.docs.map((item) => item.data() as TransportDispatch));
      },
      (error) => onError?.(error),
    );
  }).catch((error) => onError?.(error));
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function createOperation(input: Omit<SyncOperation, "createdAt" | "updatedAt">): SyncOperation {
  return {
    ...input,
    operationId: clean(input.operationId),
    rowKey: clean(input.rowKey),
    cliente: clean(input.cliente),
    mueble: clean(input.mueble),
    trans: clean(input.trans),
    venta: clean(input.venta),
    actor: input.actor?.trim() ? clean(input.actor).slice(0, 254) : null,
    beforeColor: input.beforeColor ?? input.expectedColor ?? null,
    beforeTagged: input.beforeTagged ?? input.expectedTagged,
    error: input.error?.trim() ? clean(input.error) : null,
  };
}

export function reconcileLocalOperation(input: {
  desiredColor: string | null;
  desiredTagged: boolean;
  baseColor: string | null;
  baseTagged: boolean;
  actualColor: string | null;
  actualTagged: boolean;
  baseSheetRevision?: number;
  actualSheetRevision?: number;
}): { status: "confirmado" } | { status: "fallido"; error: string } | null {
  if (input.actualColor === input.desiredColor && input.actualTagged === input.desiredTagged) {
    return { status: "confirmado" };
  }
  if ((typeof input.baseSheetRevision === "number" && typeof input.actualSheetRevision === "number" && input.actualSheetRevision > input.baseSheetRevision)
    || input.actualColor !== input.baseColor || input.actualTagged !== input.baseTagged) {
    return { status: "fallido", error: "Google Sheets fue modificado por otro usuario." };
  }
  return null;
}

export function isStaleSheetRevision(incomingRevision: unknown, currentRevision: unknown): boolean {
  if (typeof currentRevision !== "number" || !Number.isSafeInteger(currentRevision) || currentRevision < 0) return false;
  return typeof incomingRevision !== "number" || !Number.isSafeInteger(incomingRevision) || incomingRevision < currentRevision;
}

export async function publishOperation(operation: SyncOperation, db?: Firestore): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  await setDoc(doc(resolvedDb, OPERATIONS_COLLECTION, operation.operationId), {
    ...operation,
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });
  return true;
}

export async function updateOperationStatus(
  operationId: string,
  status: SyncOperationStatus,
  patch: Partial<Pick<SyncOperation, "attempts" | "error">> = {},
  db?: Firestore,
): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  await updateDoc(doc(resolvedDb, OPERATIONS_COLLECTION, operationId), {
    status,
    ...patch,
    updatedAt: serverTimestamp(),
  });
  return true;
}

export async function publishLiveState(state: Omit<LiveState, "updatedAt">, db?: Firestore): Promise<number | null> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return null;
  const normalized = createLiveState(state);
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, normalized.stateId);
  // Escritura directa con merge (sin transacción interactiva): las
  // transacciones abren un canal dedicado que los bloqueadores cortan
  // (ERR_BLOCKED_BY_CLIENT). Pero las reglas CAS vigentes exigen, para un
  // documento que ya tiene revisión, revision == anterior + 1 (y la
  // migración legacy->CAS solo vale si el documento previo NO tiene
  // revision/dirty). Una revisión basada en hora (Date.now()) rompe esa
  // igualdad en cuanto el documento ya es CAS y Firestore responde
  // permission-denied. Por eso acá se lee la revisión previa y se escribe
  // exactamente anterior + 1 (documento nuevo o legacy: cualquier >= 1).
  // Si otro usuario publicó en el medio, la escritura es rechazada y se
  // reintenta con la revisión fresca (máx. 3 intentos).
  for (let attempt = 0; attempt < 3; attempt += 1) {
    let previousRevision: unknown;
    let previousSheetRevision = 0;
    let previousIdentity: Partial<LiveState> | null = null;
    try {
      const snapshot = await getDoc(reference);
      if (snapshot.exists()) {
        const previous = snapshot.data() as LiveState;
        previousRevision = previous.revision;
        previousIdentity = previous;
        if (Number.isSafeInteger(previous.sheetRevision) && (previous.sheetRevision ?? 0) > 0) {
          previousSheetRevision = previous.sheetRevision as number;
        }
      }
    } catch {
      // Sin lectura previa (red/caché): se usa la revisión preferida como
      // mejor esfuerzo; si las reglas la rechazan, el error se propaga.
      previousRevision = undefined;
    }
    const revision = nextCasRevision(previousRevision, normalized.revision);
    const payload: Record<string, unknown> = {
      ...normalized,
      // Las reglas exigen identidad inmutable (stateId, rowKey, day,
      // cliente, mueble, trans, venta) respecto del documento guardado.
      // Los legacy largos traen rowKey con sufijos |ROW:n|REV:r: si se
      // republica con el rowKey nuevo sin sufijos, Firestore rechaza con
      // permission-denied. Por eso, cuando el documento ya existe, se
      // conservan exactamente sus campos de identidad originales.
      ...(previousIdentity ? {
        rowKey: previousIdentity.rowKey ?? normalized.rowKey,
        day: previousIdentity.day ?? normalized.day,
        cliente: previousIdentity.cliente ?? normalized.cliente,
        mueble: previousIdentity.mueble ?? normalized.mueble,
        trans: previousIdentity.trans ?? normalized.trans,
        venta: previousIdentity.venta ?? normalized.venta,
      } : {}),
      status: "pendiente",
      dirty: true,
      revision,
      // Las reglas exigen sheetRevision >= la guardada: nunca bajarla.
      sheetRevision: Math.max(normalized.sheetRevision ?? 0, previousSheetRevision),
      baseColor: normalized.baseColor ?? null,
      baseTagged: normalized.baseTagged === true,
      baseSheetRevision: normalized.baseSheetRevision ?? normalized.sheetRevision ?? 0,
      conflictColor: null,
      conflictTagged: null,
      conflictHasState: false,
      conflictSheetRevision: null,
      conflictMessage: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    // Firestore no acepta valores undefined: se eliminan las claves opcionales
    // ausentes para no romper la escritura completa.
    for (const key of Object.keys(payload)) {
      if (payload[key] === undefined) delete payload[key];
    }
    try {
      await setDoc(reference, payload, { merge: true });
      return revision;
    } catch (error) {
      const code = (error as { code?: unknown })?.code;
      if (code !== "permission-denied" || attempt === 2) throw error;
      // Colisión CAS con otra sesión: releer y reintentar.
    }
  }
  return null;
}

let lastPublishRevision = 0;

/**
 * Siguiente revisión CAS: anterior + 1 si el documento previo ya tiene
 * revisión entera; si es nuevo o legacy (sin revisión), cualquier entero
 * >= 1 sirve (se respeta `preferred` válido si viene).
 */
export function nextCasRevision(previous: unknown, preferred?: number): number {
  if (typeof previous === "number" && Number.isSafeInteger(previous) && previous >= 0) {
    return previous + 1;
  }
  if (typeof preferred === "number" && Number.isSafeInteger(preferred) && preferred >= 1) {
    return preferred;
  }
  return 1;
}

/**
 * Revisión monótona local (hora + contador). Ya NO se usa para publicar en
 * Firestore porque las reglas CAS exigen anterior + 1; queda como helper
 * de compatibilidad/test.
 */
export function nextPublishRevision(preferred?: number): number {
  const now = Date.now();
  const candidate = Math.max(now, lastPublishRevision + 1, Number.isSafeInteger(preferred) ? (preferred as number) : 0);
  lastPublishRevision = candidate;
  return candidate;
}

export function createLiveState(input: Omit<LiveState, "updatedAt">): Omit<LiveState, "updatedAt"> {
  const normalized: Omit<LiveState, "updatedAt"> = {
    ...input,
    stateId: clean(input.stateId),
    rowKey: clean(input.rowKey),
    day: clean(input.day),
    cliente: clean(input.cliente),
    mueble: clean(input.mueble),
    trans: clean(input.trans),
    venta: clean(input.venta),
    color: input.color?.trim() || null,
    tagged: input.tagged === true,
    updatedBy: clean(input.updatedBy).slice(0, 254) || "usuario",
  };
  if (input.statusChangedBy !== undefined) normalized.statusChangedBy = input.statusChangedBy === null ? null : clean(input.statusChangedBy).slice(0, 254);
  if (input.statusChangedAt !== undefined) normalized.statusChangedAt = input.statusChangedAt;
  if (input.taggedChangedBy !== undefined) normalized.taggedChangedBy = input.taggedChangedBy === null ? null : clean(input.taggedChangedBy).slice(0, 254);
  if (input.taggedChangedAt !== undefined) normalized.taggedChangedAt = input.taggedChangedAt;
  if (input.originSessionId) normalized.originSessionId = clean(input.originSessionId).slice(0, 160);
  if (input.dirty !== undefined) normalized.dirty = input.dirty === true;
  if (input.baseColor !== undefined) normalized.baseColor = input.baseColor?.trim() || null;
  if (input.baseTagged !== undefined) normalized.baseTagged = input.baseTagged === true;
  if (Number.isSafeInteger(input.baseSheetRevision) && (input.baseSheetRevision ?? -1) >= 0) normalized.baseSheetRevision = input.baseSheetRevision;
  if (input.conflictColor !== undefined) normalized.conflictColor = input.conflictColor?.trim() || null;
  if (input.conflictTagged !== undefined) normalized.conflictTagged = input.conflictTagged === true;
  if (input.conflictHasState !== undefined) normalized.conflictHasState = input.conflictHasState === true;
  if (Number.isSafeInteger(input.conflictSheetRevision) && (input.conflictSheetRevision ?? -1) >= 0) normalized.conflictSheetRevision = input.conflictSheetRevision;
  if (input.conflictMessage !== undefined) normalized.conflictMessage = input.conflictMessage === null ? null : clean(input.conflictMessage).slice(0, 300);
  if (Number.isInteger(input.revision) && (input.revision ?? 0) >= 0) normalized.revision = input.revision;
  if (Number.isSafeInteger(input.sheetRevision) && (input.sheetRevision ?? -1) >= 0) normalized.sheetRevision = input.sheetRevision;
  return normalized;
}

function timestampMillis(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && value !== null && "toMillis" in value && typeof value.toMillis === "function") {
    return value.toMillis();
  }
  return 0;
}

function isNewerLiveState(next: LiveState, previous: LiveState): boolean {
  if (typeof next.sheetRevision === "number" && typeof previous.sheetRevision === "number" && next.sheetRevision !== previous.sheetRevision) {
    return next.sheetRevision > previous.sheetRevision;
  }
  const nextTime = timestampMillis(next.updatedAt ?? next.createdAt);
  const previousTime = timestampMillis(previous.updatedAt ?? previous.createdAt);
  if (nextTime !== previousTime) return nextTime > previousTime;
  return (next.revision ?? 0) >= (previous.revision ?? 0);
}

export function latestLiveStates(states: LiveState[]): LiveState[] {
  const latest = new Map<string, LiveState>();
  for (const state of states) {
    const key = liveStateIdentityKey(state);
    const previous = latest.get(key);
    if (!previous || isNewerLiveState(state, previous)) latest.set(key, state);
  }
  return [...latest.values()];
}

/**
 * Normaliza un documento leído de Firestore. Los documentos antiguos pueden
 * no tener `tagged` (o tenerlo no booleano); sin esto, el valor llega
 * `undefined` a la app, JSON lo elimina al enviar el lote y el servidor
 * rechaza la operación completa ("identidad o estado inválido").
 */
export function normalizeLiveState(state: LiveState): LiveState {
  return {
    ...state,
    color: typeof state.color === "string" && state.color.trim() ? state.color : null,
    tagged: state.tagged === true,
    baseColor: typeof state.baseColor === "string" && state.baseColor.trim() ? state.baseColor : null,
    baseTagged: state.baseTagged === true,
  };
}

export async function updateLiveState(
  stateId: string,
  status: LiveStateStatus,
  auditPatch: LiveStateAuditPatch = {},
  db?: Firestore,
): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, stateId);
  await runTransaction(resolvedDb, async (transaction) => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) return;
    const current = snapshot.data() as LiveState;
    const patch: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
    if (auditPatch.statusChangedAt !== undefined && timestampMillis(auditPatch.statusChangedAt) >= timestampMillis(current.statusChangedAt)) {
      patch.statusChangedAt = auditPatch.statusChangedAt;
      patch.statusChangedBy = auditPatch.statusChangedBy ?? null;
    }
    if (auditPatch.taggedChangedAt !== undefined && timestampMillis(auditPatch.taggedChangedAt) >= timestampMillis(current.taggedChangedAt)) {
      patch.taggedChangedAt = auditPatch.taggedChangedAt;
      patch.taggedChangedBy = auditPatch.taggedChangedBy ?? null;
    }
    transaction.update(reference, patch);
  });
  return true;
}

export async function settleLiveState(stateId: string, expectedRevision: number, sheetRevision: number, color: string | null, tagged: boolean, updatedBy: string, db?: Firestore): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, stateId);
  let settled = false;
  await runTransaction(resolvedDb, async (transaction) => {
    settled = false;
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) return;
    const current = snapshot.data() as LiveState;
    if (current.revision !== expectedRevision || current.status !== "pendiente" || current.dirty !== true || !Number.isSafeInteger(sheetRevision)) return;
    const revision = Math.max(current.sheetRevision ?? 0, sheetRevision);
    transaction.update(reference, {
      status: "confirmado", dirty: false, color, tagged, updatedBy: clean(updatedBy).slice(0, 254),
      sheetRevision: revision, baseColor: color, baseTagged: tagged, baseSheetRevision: revision,
      conflictColor: null, conflictTagged: null, conflictHasState: false,
      conflictSheetRevision: null, conflictMessage: null, updatedAt: serverTimestamp(),
    });
    settled = true;
  });
  return settled;
}

export function classifyLiveBatchCompletion(input: {
  capturedRevision: number;
  currentRevision: number;
  currentStatus: LiveStateStatus;
  currentDirty: boolean;
  currentColor: string | null;
  currentTagged: boolean;
  paintedColor: string | null;
  paintedTagged: boolean;
}): "settle" | "settleLatest" | "rebase" | "stale" {
  if (input.currentRevision === input.capturedRevision && input.currentDirty && input.currentStatus === "pendiente") return "settle";
  if (input.currentRevision > input.capturedRevision && input.currentDirty && input.currentStatus === "pendiente") {
    return input.currentColor === input.paintedColor && input.currentTagged === input.paintedTagged ? "settleLatest" : "rebase";
  }
  return "stale";
}

export async function completeLiveStateBatch(
  stateId: string,
  capturedRevision: number,
  sheetRevision: number,
  paintedColor: string | null,
  paintedTagged: boolean,
  updatedBy: string,
  db?: Firestore,
): Promise<"settled" | "rebased" | null> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return null;
  if (!Number.isSafeInteger(sheetRevision) || sheetRevision < 0) return null;
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, stateId);
  let outcome: "settled" | "rebased" | null = null;
  await runTransaction(resolvedDb, async (transaction) => {
    outcome = null;
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) return;
    const current = snapshot.data() as LiveState;
    const decision = classifyLiveBatchCompletion({
      capturedRevision,
      currentRevision: current.revision ?? 0,
      currentStatus: current.status,
      currentDirty: current.dirty === true,
      currentColor: current.color,
      currentTagged: current.tagged,
      paintedColor,
      paintedTagged,
    });
    if (decision === "stale") return;
    const revision = Math.max(current.sheetRevision ?? 0, sheetRevision);
    if (decision === "rebase") {
      transaction.update(reference, {
        sheetRevision: revision,
        baseColor: paintedColor,
        baseTagged: paintedTagged,
        baseSheetRevision: revision,
        updatedBy: clean(updatedBy).slice(0, 254),
        updatedAt: serverTimestamp(),
      });
      outcome = "rebased";
      return;
    }
    transaction.update(reference, {
      status: "confirmado",
      dirty: false,
      color: paintedColor,
      tagged: paintedTagged,
      sheetRevision: revision,
      baseColor: paintedColor,
      baseTagged: paintedTagged,
      baseSheetRevision: revision,
      conflictColor: null,
      conflictTagged: null,
      conflictHasState: false,
      conflictSheetRevision: null,
      conflictMessage: null,
      updatedBy: clean(updatedBy).slice(0, 254),
      updatedAt: serverTimestamp(),
    });
    outcome = "settled";
  });
  return outcome;
}

export async function markLiveStateConflict(
  stateId: string,
  expectedRevision: number,
  conflict: { color?: string | null; tagged?: boolean; sheetRevision?: number; message: string },
  updatedBy: string,
  db?: Firestore,
): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, stateId);
  let marked = false;
  await runTransaction(resolvedDb, async (transaction) => {
    marked = false;
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) return;
    const current = snapshot.data() as LiveState;
    if (current.revision !== expectedRevision || current.status !== "pendiente" || current.dirty !== true) return;
    const hasState = typeof conflict.tagged === "boolean";
    transaction.update(reference, {
      status: "conflicto",
      updatedBy: clean(updatedBy).slice(0, 254),
      conflictColor: hasState ? conflict.color ?? null : null,
      conflictTagged: hasState ? conflict.tagged : null,
      conflictHasState: hasState,
      conflictSheetRevision: Number.isSafeInteger(conflict.sheetRevision) ? conflict.sheetRevision : null,
      conflictMessage: clean(conflict.message).slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    marked = true;
  });
  return marked;
}

export async function resolveLiveStateConflict(
  stateId: string,
  expectedRevision: number,
  choice: "app" | "sheet",
  updatedBy: string,
  db?: Firestore,
): Promise<number | null> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return null;
  const reference = doc(resolvedDb, LIVE_STATE_COLLECTION, stateId);
  let resolvedRevision: number | null = null;
  await runTransaction(resolvedDb, async (transaction) => {
    resolvedRevision = null;
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) return;
    const current = snapshot.data() as LiveState;
    if (current.revision !== expectedRevision || current.status !== "conflicto" || current.dirty !== true || current.conflictHasState !== true) return;
    const revision = (current.revision ?? 0) + 1;
    if (!Number.isSafeInteger(revision)) throw new Error("La revisión del estado vivo excedió el rango seguro.");
    const sheetColor = current.conflictColor ?? null;
    const sheetTagged = current.conflictTagged === true;
    const sheetRevision = Math.max(current.sheetRevision ?? 0, current.conflictSheetRevision ?? 0);
    transaction.update(reference, {
      color: choice === "sheet" ? sheetColor : current.color,
      tagged: choice === "sheet" ? sheetTagged : current.tagged,
      status: choice === "sheet" ? "confirmado" : "pendiente",
      dirty: choice === "app",
      revision,
      updatedBy: clean(updatedBy).slice(0, 254),
      sheetRevision,
      baseColor: sheetColor,
      baseTagged: sheetTagged,
      baseSheetRevision: sheetRevision,
      conflictColor: null, conflictTagged: null, conflictHasState: false,
      conflictSheetRevision: null, conflictMessage: null, updatedAt: serverTimestamp(),
    });
    resolvedRevision = revision;
  });
  return resolvedRevision;
}

export function listenOperation(
  operationId: string,
  listener: (operation: SyncOperation | null) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb) return;
    unsubscribe = onSnapshot(doc(resolvedDb, OPERATIONS_COLLECTION, operationId), (snapshot) => {
      listener(snapshot.exists() ? snapshot.data() as SyncOperation : null);
    });
  });
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function listenOperations(
  listener: (operations: SyncOperation[]) => void,
  onError?: (error: unknown) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb) return;
    unsubscribe = onSnapshot(
      query(collection(resolvedDb, OPERATIONS_COLLECTION), limit(200)),
      (snapshot) => listener(snapshot.docs.map((item) => item.data() as SyncOperation)),
      (error) => onError?.(error),
    );
  }).catch((error) => onError?.(error));
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function listenLiveStates(
  day: string,
  listener: (states: LiveState[]) => void,
  onError?: (error: unknown) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb || !day) return;
    unsubscribe = onSnapshot(
      query(collection(resolvedDb, LIVE_STATE_COLLECTION), where("day", "==", day)),
      (snapshot) => {
        if (stopped) return;
        listener(latestLiveStates(snapshot.docs.map((item) => normalizeLiveState(item.data() as LiveState))));
      },
      (error) => onError?.(error),
    );
  }).catch((error) => onError?.(error));
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export async function publishPresence(
  presence: FirebasePresence,
  db?: Firestore,
): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  await setDoc(doc(resolvedDb, PRESENCE_COLLECTION, presence.sessionId), {
    ...presence,
    updatedAt: serverTimestamp(),
  });
  return true;
}

export async function removePresence(sessionId: string, db?: Firestore): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  await deleteDoc(doc(resolvedDb, PRESENCE_COLLECTION, sessionId));
  return true;
}

export async function publishNotification(
  notification: Omit<FirebaseNotification, "storageDay"> & { storageDay?: string },
  db?: Firestore,
): Promise<boolean> {
  const resolvedDb = await resolveDb(db);
  if (!resolvedDb) return false;
  const storageDay = notification.storageDay ?? currentStorageDay();
  const reference = doc(resolvedDb, NOTIFICATIONS_COLLECTION, notification.id);
  await runTransaction(resolvedDb, async (transaction) => {
    const existing = await transaction.get(reference);
    if (existing.exists()) return;
    transaction.set(reference, {
      ...notification,
      storageDay,
    });
  });
  return true;
}

function normalizeNotification(value: DocumentData): FirebaseNotification | null {
  if (typeof value.id !== "string" || typeof value.kind !== "string" || typeof value.day !== "string" || typeof value.trans !== "string") {
    return null;
  }
  if (value.kind !== "nuevo" && value.kind !== "cancelado" && value.kind !== "armado") return null;
  return {
    id: value.id,
    kind: value.kind,
    day: value.day,
    trans: value.trans,
    count: typeof value.count === "number" && Number.isFinite(value.count) ? value.count : 1,
    sku: typeof value.sku === "string" ? value.sku : undefined,
    mueble: typeof value.mueble === "string" ? value.mueble : undefined,
    venta: typeof value.venta === "string" ? value.venta : undefined,
    createdAt: typeof value.createdAt === "string" ? value.createdAt : new Date().toISOString(),
    read: value.read === true,
    storageDay: typeof value.storageDay === "string" ? value.storageDay : currentStorageDay(),
    originSessionId: typeof value.originSessionId === "string" ? value.originSessionId : undefined,
  };
}

export function listenNotifications(
  listener: (notifications: FirebaseNotification[], initial: boolean) => void,
  onError?: (error: unknown) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb) return;
    const notificationsQuery = query(
      collection(resolvedDb, NOTIFICATIONS_COLLECTION),
      where("storageDay", "==", currentStorageDay()),
      limit(100),
    );
    let initial = true;
    unsubscribe = onSnapshot(
      notificationsQuery,
      (snapshot) => {
        const items = snapshot.docs
          .map((item) => normalizeNotification(item.data()))
          .filter((item): item is FirebaseNotification => item !== null);
        listener(items, initial);
        initial = false;
      },
      (error) => onError?.(error),
    );
  }).catch((error) => onError?.(error));
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function listenPresence(
  listener: (users: FirebasePresence[]) => void,
  onError?: (error: unknown) => void,
  db?: Firestore,
): Unsubscribe {
  let stopped = false;
  let unsubscribe: Unsubscribe = () => undefined;
  void resolveDb(db).then((resolvedDb) => {
    if (stopped || !resolvedDb) return;
    unsubscribe = onSnapshot(
      collection(resolvedDb, PRESENCE_COLLECTION),
      (snapshot) => {
        listener(snapshot.docs.map((item) => item.data() as FirebasePresence));
      },
      (error) => onError?.(error),
    );
  }).catch((error) => onError?.(error));
  return () => {
    stopped = true;
    unsubscribe();
  };
}

export function isDocumentData(value: unknown): value is DocumentData {
  return typeof value === "object" && value !== null;
}
