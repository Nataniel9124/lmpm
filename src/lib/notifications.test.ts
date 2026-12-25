import assert from "node:assert/strict";
import test from "node:test";
import { armadoNotificationFromEvent, compareEnvioSnapshots, isCancelledEnvio } from "./notifications.ts";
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
