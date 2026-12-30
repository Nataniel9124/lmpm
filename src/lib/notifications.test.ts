import assert from "node:assert/strict";
import test from "node:test";
import { armadoNotificationFromEvent, compareEnvioSnapshots, dismissNotification, isCancelledEnvio, readDismissedNotificationIds, readSnoozedNotificationIds, restoreSnoozedNotification, snoozeNotification } from "./notifications.ts";
import type { Envio } from "./workbook-types.ts";

function envio(overrides: Partial<Envio> = {}): Envio {
  return {
    day: "LUNES 21 DE DICIEMBRE",
    grupo: "General",
    viaje: "",
    vuelta: "",
    cliente: "Cliente de prueba",
    mueble: "Mesa modelo A",
    trans: "Transporte A",
    estado: "PENDIENTE",
    venta: "",
    marcaHoja: null,
    etiquetadoHoja: false,
    resalte: "",
    sheetRow: 42,
    ...overrides,
  };
}

function withMemoryStorage(run: () => void) {
  const values = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    } },
  });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
}

test("posponer y restaurar persiste la selección local diaria", () => {
  withMemoryStorage(() => {
    assert.ok(snoozeNotification("aviso-1").has("aviso-1"));
    assert.ok(readSnoozedNotificationIds().has("aviso-1"));
    assert.equal(restoreSnoozedNotification("aviso-1").has("aviso-1"), false);
    assert.equal(readSnoozedNotificationIds().has("aviso-1"), false);
  });
});

test("eliminar un aviso pospuesto lo descarta y limpia su marca de guardado", () => {
  withMemoryStorage(() => {
    snoozeNotification("aviso-2");
    dismissNotification("aviso-2");
    assert.equal(readSnoozedNotificationIds().has("aviso-2"), false);
    assert.equal(readDismissedNotificationIds().has("aviso-2"), true);
  });
});

test("reconoce la cancelación escrita en la columna de estado", () => {
  const previous = envio();
  const cancelled = envio({ estado: "CANCELADO" });

  assert.equal(isCancelledEnvio(cancelled), true);
  assert.deepEqual(compareEnvioSnapshots([previous], [cancelled]).map((item) => item.kind), ["cancelado"]);
});

test("reconoce la cancelación marcada en rojo en la hoja", () => {
  const previous = envio();
  const cancelled = envio({ marcaHoja: "cancelado" });

  assert.equal(isCancelledEnvio(cancelled), true);
  assert.deepEqual(compareEnvioSnapshots([previous], [cancelled]).map((item) => item.kind), ["cancelado"]);
});

test("un cambio de descripción en la misma fila no se anuncia como pedido nuevo", () => {
  const previous = envio({ mueble: "Mesa modelo A" });
  const updated = envio({ mueble: "Mesa modelo A — texto corregido" });

  assert.deepEqual(compareEnvioSnapshots([previous], [updated]), []);
});

test("un cambio de descripción conserva identidad cuando el SKU es el mismo", () => {
  const previous = envio({ mueble: "SKU: MO-100 - MESA BLANCA" });
  const updated = envio({ mueble: "SKU: MO-100 - MESA COLOR BLANCO" });

  assert.deepEqual(compareEnvioSnapshots([previous], [updated]), []);
});

test("un pedido nuevo en una fila nueva sigue notificándose", () => {
  const previous = envio({ venta: "VENTA-1", sheetRow: 42 });
  const added = envio({
    cliente: "Otro cliente",
    mueble: "Ropero nuevo",
    venta: "VENTA-2",
    sheetRow: 43,
  });

  assert.deepEqual(compareEnvioSnapshots([previous], [previous, added]).map((item) => item.kind), ["nuevo"]);
});

test("un número de venta distinto en la misma fila representa un pedido nuevo", () => {
  const previous = envio({ venta: "VENTA-1", sheetRow: 42 });
  const replacement = envio({ venta: "VENTA-2", sheetRow: 42 });

  assert.deepEqual(compareEnvioSnapshots([previous], [replacement]).map((item) => item.kind), ["nuevo"]);
});

test("un reordenamiento con cambios de texto no genera altas masivas", () => {
  const previous = Array.from({ length: 55 }, (_, index) => envio({
    venta: `VENTA-${index + 1}`, sheetRow: index + 10, cliente: `Cliente ${index + 1}`, mueble: `Mueble ${index + 1}`,
  }));
  const reordered = [...previous].reverse().map((row, index) => ({
    ...row,
    sheetRow: index + 200,
    mueble: `${row.mueble} — corregido`,
  }));

  assert.deepEqual(compareEnvioSnapshots(previous, reordered), []);
});

test("si hay muchas filas sin pareja pero creció una sola fila, notifica solo esa alta", () => {
  const previous = Array.from({ length: 55 }, (_, index) => envio({
    venta: `VENTA-${index + 1}`, sheetRow: index + 10, cliente: `Cliente ${index + 1}`, mueble: `Mueble ${index + 1}`,
  }));
  const shifted = previous.map((row, index) => ({ ...row, sheetRow: index + 300, mueble: `${row.mueble} actualizado` }));
  const added = envio({ venta: "VENTA-NUEVA", sheetRow: 400, cliente: "Nueva", mueble: "Mueble nuevo" });

  assert.deepEqual(compareEnvioSnapshots(previous, [...shifted, added]).map((item) => item.venta), ["VENTA-NUEVA"]);
});

test("no anuncia altas cuando cambian campos/orden pero el total del snapshot no crece", () => {
  const previous = [
    envio({ venta: "", sheetRow: 42, cliente: "Cliente A", mueble: "Mesa A" }),
    envio({ venta: "", sheetRow: 43, cliente: "Cliente B", mueble: "Mesa B" }),
  ];
  const changed = [
    envio({ venta: "", sheetRow: 44, cliente: "Cliente B corregido", mueble: "Mesa B" }),
    envio({ venta: "", sheetRow: 45, cliente: "Cliente A corregido", mueble: "Mesa A" }),
  ];

  assert.deepEqual(compareEnvioSnapshots(previous, changed), []);
});

test("crea un aviso armado explícito con fecha, venta y mueble", () => {
  const notification = armadoNotificationFromEvent({
    kind: "armado", id: "evento-7", day: "2026-12-25",
    values: { venta: "V-123", mueble: "SKU: MO-12 - Mesa" }, row: 18,
  });
  assert.ok(notification);
  assert.equal(notification.kind, "armado");
  assert.equal(notification.day, "2026-12-25");
  assert.equal(notification.trans, "");
  assert.equal(notification.count, 1);
  assert.equal(notification.venta, "V-123");
  assert.equal(notification.sku, "MO-12");
});

test("ignora armado sin fecha o sin mueble ni venta", () => {
  assert.equal(armadoNotificationFromEvent({ kind: "armado", id: "a", values: { venta: "V-1" } }), null);
  assert.equal(armadoNotificationFromEvent({ kind: "armado", id: "a", day: "2026-12-25", values: {} }), null);
});

test("el ID armado es determinista e incluye los datos del evento", () => {
  const event = { kind: "armado", id: "e-1", day: "2026-12-25", row: 8, values: { venta: "V-1", mueble: "Mesa" } };
  const first = armadoNotificationFromEvent(event);
  const second = armadoNotificationFromEvent(event);
  assert.ok(first && second);
  assert.equal(first.id, second.id);
  assert.match(first.id, /e-1.*8.*V-1.*Mesa.*2026-12-25/);
});

test("compacta IDs Armados largos de forma determinista por debajo del límite Firestore", () => {
  const event = {
    kind: "armado",
    id: "e-largo",
    day: "2026-12-25",
    row: { detalle: "x".repeat(600) },
    values: { venta: "V-1", mueble: "Mesa" },
  };
  const first = armadoNotificationFromEvent(event);
  const second = armadoNotificationFromEvent(event);
  assert.ok(first && second);
  assert.equal(first.id, second.id);
  assert.match(first.id, /^armado\|hash-[0-9a-f]{16}$/);
  assert.ok(new TextEncoder().encode(first.id).byteLength <= 400);
});
