import assert from "node:assert/strict";
import test from "node:test";
import { classifyLiveBatchCompletion, createLiveState, createOperation, isStaleSheetRevision, latestLiveStates, liveStateIdForRow, liveStateIdentityKey, nextCasRevision, nextPublishRevision, normalizeLiveState, operationIdForEnvio, reconcileLocalOperation } from "./firebase-sync.ts";
import { envioKey } from "./marks.ts";

test("createLiveState normaliza el estado vigente sin alterar su estado lógico", () => {
  const state = createLiveState({
    stateId: " row-1|ROW:42 ",
    rowKey: " row-1 ",
    sheetRow: 42,
    day: " Lunes ",
    cliente: " Cliente   1 ",
    mueble: " Sommier 80x190 ",
    trans: " Transporte A ",
    venta: " V-100 ",
    color: "  #ff0000 ",
    tagged: true,
    status: "pendiente",
    updatedBy: "  Manus   ",
  });

  assert.deepEqual(state, {
    stateId: "row-1|ROW:42",
    rowKey: "row-1",
    sheetRow: 42,
    day: "Lunes",
    cliente: "Cliente 1",
    mueble: "Sommier 80x190",
    trans: "Transporte A",
    venta: "V-100",
    color: "#ff0000",
    tagged: true,
    status: "pendiente",
    updatedBy: "Manus",
  });
});

test("createLiveState conserva la atribución independiente de estado y etiquetado", () => {
  const state = createLiveState({
    stateId: "state-2",
    rowKey: "row-2",
    sheetRow: 43,
    day: "Martes",
    cliente: "Cliente 2",
    mueble: "Cama",
    trans: "Transporte B",
    venta: "V-101",
    color: "separado",
    tagged: true,
    status: "pendiente",
    updatedBy: "  Ana   Pérez ",
    statusChangedBy: "  Ana   Pérez ",
    statusChangedAt: 1798420000000,
    taggedChangedBy: "Luis",
    taggedChangedAt: 1798420005000,
  });

  assert.equal(state.statusChangedBy, "Ana Pérez");
  assert.equal(state.statusChangedAt, 1798420000000);
  assert.equal(state.taggedChangedBy, "Luis");
  assert.equal(state.taggedChangedAt, 1798420005000);
});

test("operationIdForEnvio es estable para el mismo envío y fila", () => {
  const row = {
    day: "Lunes",
    cliente: "Cliente 1",
    mueble: "Sommier 2x 80x190",
    trans: "Transporte A",
    venta: "V-100",
    sheetRow: 42,
  };

  assert.equal(operationIdForEnvio(row), operationIdForEnvio({ ...row }));
  assert.match(operationIdForEnvio(row), /ROW:42$/);
  assert.notEqual(operationIdForEnvio(row), operationIdForEnvio({ ...row, sheetRow: 43 }));
});

test("envioKey no colisiona entre pedidos similares de filas distintas", () => {
  const base = {
    day: "Lunes 21 de diciembre",
    cliente: "Cliente",
    mueble: "SKU: MO-57021 - BOX BENETHON 1 PL 80 X 190",
    trans: "HERNÁN",
    venta: "V-100",
  };
  assert.notEqual(envioKey({ ...base, sheetRow: 3432 }), envioKey({ ...base, sheetRow: 3433 }));
  assert.notEqual(
    envioKey({ ...base, mueble: `${base.mueble} COLOR BLANCO`, sheetRow: 3432 }),
    envioKey({ ...base, mueble: `${base.mueble} COLOR GRIS`, sheetRow: 3432 }),
  );
});

test("latestLiveStates prioriza el timestamp del servidor sobre la revisión local", () => {
  const base = {
    stateId: "state",
    rowKey: "row-1",
    sheetRow: 42,
    day: "Lunes",
    cliente: "Cliente",
    mueble: "Mueble",
    trans: "HERNÁN",
    venta: "V-100",
    tagged: false,
    status: "pendiente" as const,
    updatedBy: "Manus",
  };
  const older = { ...base, color: "completo", revision: 999, createdAt: { toMillis: () => 1000 } };
  const newer = { ...base, color: "cancelado", revision: 1, createdAt: { toMillis: () => 2000 } };
  assert.equal(latestLiveStates([newer, older])[0]?.color, "cancelado");

  const olderSheetWriteArrivedLast = { ...base, color: "completo", revision: 9999, sheetRevision: 11, updatedAt: { toMillis: () => 3000 } };
  const newerSheetWriteArrivedFirst = { ...base, color: "cancelado", revision: 1, sheetRevision: 12, updatedAt: { toMillis: () => 2000 } };
  assert.equal(latestLiveStates([olderSheetWriteArrivedLast, newerSheetWriteArrivedFirst])[0]?.color, "cancelado");
});

test("un estado leído sin tagged (documento antiguo) se normaliza a false, nunca undefined", () => {
  const legacy = {
    stateId: "state-legacy",
    rowKey: "row-legacy",
    sheetRow: 42,
    day: "Lunes",
    cliente: "Cliente",
    mueble: "Cama",
    trans: "Transporte A",
    venta: "V-100",
    color: "separado",
    status: "pendiente" as const,
    updatedBy: "Manus",
  } as unknown as Parameters<typeof normalizeLiveState>[0];
  const normalized = normalizeLiveState(legacy);
  assert.equal(normalized.tagged, false);
  assert.equal(normalized.baseTagged, false);
  assert.equal(normalized.baseColor, null);
  // JSON nunca debe eliminar la clave: si tagged quedara undefined, el
  // servidor rechazaría todo el lote con "identidad o estado inválido".
  assert.ok(JSON.stringify(normalized).includes('"tagged":false'));
});

test("createLiveState fuerza tagged booleano aunque falte en la entrada", () => {
  const state = createLiveState({
    stateId: "state-x",
    rowKey: "row-x",
    sheetRow: 1,
    day: "Lunes",
    cliente: "Cliente",
    mueble: "Cama",
    trans: "Transporte A",
    venta: "V-1",
    color: null,
    tagged: undefined as unknown as boolean,
    status: "pendiente",
    updatedBy: "Manus",
  });
  assert.equal(state.tagged, false);
});

test("nextPublishRevision es estrictamente creciente y >= 1 sin leer Firestore", () => {
  const first = nextPublishRevision(undefined);
  const second = nextPublishRevision(undefined);
  const third = nextPublishRevision(first - 1);
  assert.ok(Number.isSafeInteger(first) && first >= 1);
  assert.ok(second > first);
  assert.ok(third > second);
});

test("nextCasRevision exige anterior + 1 para documentos CAS y >= 1 para nuevos/legacy", () => {
  // Documento ya CAS: las reglas exigen revision == anterior + 1. Una
  // revisión por hora (Date.now()) sería rechazada con permission-denied.
  assert.equal(nextCasRevision(1798800000000), 1798800000001);
  assert.equal(nextCasRevision(1), 2);
  assert.equal(nextCasRevision(0), 1);
  // Documento nuevo o legacy (sin revisión): vale cualquier >= 1.
  assert.equal(nextCasRevision(undefined), 1);
  assert.equal(nextCasRevision(undefined, 7), 7);
  assert.equal(nextCasRevision("3"), 1);
});

test("liveStateIdentityKey recorta sufijos ROW/REV de documentos legacy largos", () => {
  const base = { day: "LUNES 21 DE DICIEMBRE", cliente: "IGNACIO LAURENT", mueble: "1X P1 - COSTADO", trans: "ZIPPIN", venta: "2000016679892977" };
  const identity = envioKey(base);
  assert.equal(liveStateIdentityKey({ ...base, rowKey: `${identity}|ROW:3155|REV:1797804350122000` }), identity);
  assert.equal(liveStateIdentityKey({ ...base, rowKey: `${identity}|ROW:3443|ROW:3443|REV:1797891040948000` }), identity);
  assert.equal(liveStateIdentityKey({ ...base, rowKey: identity }), identity);
  // Agrupación: dos revisiones legacy de la misma fila quedan como una.
  const latest = latestLiveStates([
    { stateId: `${identity}|ROW:3155|REV:1`, rowKey: `${identity}|ROW:3155|REV:1`, ...base, sheetRow: 3155, color: "incompleto", tagged: false, status: "confirmado", updatedBy: "a@b.com", revision: 1, sheetRevision: 1 },
    { stateId: `${identity}|ROW:3155|REV:2`, rowKey: `${identity}|ROW:3155|REV:2`, ...base, sheetRow: 3155, color: "completo", tagged: true, status: "pendiente", updatedBy: "a@b.com", revision: 2, sheetRevision: 1 },
  ] as never);
  assert.equal(latest.length, 1);
  assert.equal(latest[0]?.color, "completo");
});

test("createOperation normaliza campos humanos sin cambiar el contrato", () => {
  const operation = createOperation({
    operationId: "  op-1 ",
    rowKey: " row-1 ",
    sheetRow: 42,
    day: "Lunes",
    cliente: " Cliente   1 ",
    mueble: "Sommier",
    trans: " Transporte A ",
    venta: " V-100 ",
    color: "#ff0000",
    tagged: true,
    expectedColor: null,
    expectedTagged: false,
    actor: "  Ana   Pérez ",
    beforeColor: "completo",
    beforeTagged: true,
    status: "pendiente",
    attempts: 0,
    error: "  ",
  });

  assert.deepEqual(operation, {
    operationId: "op-1",
    rowKey: "row-1",
    sheetRow: 42,
    day: "Lunes",
    cliente: "Cliente 1",
    mueble: "Sommier",
    trans: "Transporte A",
    venta: "V-100",
    color: "#ff0000",
    tagged: true,
    expectedColor: null,
    expectedTagged: false,
    actor: "Ana Pérez",
    beforeColor: "completo",
    beforeTagged: true,
    status: "pendiente",
    attempts: 0,
    error: null,
  });
});

test("reconcileLocalOperation confirma cuando el Sheet coincide con el cambio", () => {
  assert.deepEqual(reconcileLocalOperation({
    desiredColor: "cancelado",
    desiredTagged: false,
    baseColor: null,
    baseTagged: false,
    actualColor: "cancelado",
    actualTagged: false,
  }), { status: "confirmado" });
});

test("reconcileLocalOperation marca fallido un cambio manual distinto", () => {
  const result = reconcileLocalOperation({
    desiredColor: "completo",
    desiredTagged: false,
    baseColor: null,
    baseTagged: false,
    actualColor: "cancelado",
    actualTagged: false,
  });
  assert.equal(result?.status, "fallido");
});

test("una acción posterior de otro usuario supera el pending local cuando difiere de su base", () => {
  assert.deepEqual(reconcileLocalOperation({
    desiredColor: "completo",
    desiredTagged: false,
    baseColor: null,
    baseTagged: false,
    actualColor: "cancelado",
    actualTagged: false,
  }), { status: "fallido", error: "Google Sheets fue modificado por otro usuario." });
  assert.deepEqual(reconcileLocalOperation({
    desiredColor: "completo",
    desiredTagged: false,
    baseColor: null,
    baseTagged: false,
    actualColor: null,
    actualTagged: false,
    baseSheetRevision: 20,
    actualSheetRevision: 22,
  }), { status: "fallido", error: "Google Sheets fue modificado por otro usuario." });
});

test("la revisión de Sheet descarta una publicación vieja o sin revisión tras una confirmada", () => {
  assert.equal(isStaleSheetRevision(100, 101), true);
  assert.equal(isStaleSheetRevision(undefined, 101), true);
  assert.equal(isStaleSheetRevision(101, 101), false);
  assert.equal(isStaleSheetRevision(102, 101), false);
  assert.equal(isStaleSheetRevision(100, undefined), false);
});


test("liveStateIdForRow es estable y corto para sobrescribir un único estado vivo", () => {
  const rowKey = "envios|LUNES|V-100|CLIENTE|MUEBLE|HERNÁN|ROW:42";
  assert.equal(liveStateIdForRow(rowKey), liveStateIdForRow(rowKey));
  assert.match(liveStateIdForRow(rowKey), /^live-[0-9a-f]{16}$/);
  assert.notEqual(liveStateIdForRow(rowKey), liveStateIdForRow(`${rowKey}|ROW:43`));
});

test("el batch confirma únicamente la revisión capturada que sigue vigente", () => {
  assert.equal(classifyLiveBatchCompletion({
    capturedRevision: 4,
    currentRevision: 4,
    currentStatus: "pendiente",
    currentDirty: true,
    currentColor: "separado",
    currentTagged: true,
    paintedColor: "separado",
    paintedTagged: true,
  }), "settle");
});

test("si una edición nueva coincide con lo pintado, el batch confirma también la versión vigente", () => {
  assert.equal(classifyLiveBatchCompletion({
    capturedRevision: 4,
    currentRevision: 5,
    currentStatus: "pendiente",
    currentDirty: true,
    currentColor: "separado",
    currentTagged: true,
    paintedColor: "separado",
    paintedTagged: true,
  }), "settleLatest");
});

test("si llega otra edición durante la carga, el batch anterior solo rebasa su base", () => {
  assert.equal(classifyLiveBatchCompletion({
    capturedRevision: 4,
    currentRevision: 5,
    currentStatus: "pendiente",
    currentDirty: true,
    currentColor: "cancelado",
    currentTagged: false,
    paintedColor: "separado",
    paintedTagged: true,
  }), "rebase");
});

test("la respuesta vieja no confirma una edición compactada ni un conflicto", () => {
  assert.equal(classifyLiveBatchCompletion({
    capturedRevision: 4,
    currentRevision: 4,
    currentStatus: "conflicto",
    currentDirty: true,
    currentColor: "separado",
    currentTagged: true,
    paintedColor: "separado",
    paintedTagged: true,
  }), "stale");
  const base = {
    capturedRevision: 4,
    currentRevision: 5,
    currentStatus: "pendiente" as const,
    currentDirty: true,
    currentColor: "cancelado",
    currentTagged: false,
    paintedColor: "separado",
    paintedTagged: true,
  };
  assert.equal(classifyLiveBatchCompletion({ ...base, currentStatus: "conflicto" }), "stale");
  assert.equal(classifyLiveBatchCompletion({ ...base, currentDirty: false }), "stale");
  assert.equal(classifyLiveBatchCompletion({ ...base, currentRevision: 3 }), "stale");
});
