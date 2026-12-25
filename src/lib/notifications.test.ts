import assert from "node:assert/strict";
import test from "node:test";
import { compareEnvioSnapshots, isCancelledEnvio } from "./notifications.ts";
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
