import assert from "node:assert/strict";
import test from "node:test";
import { createLiveState, createOperation, operationIdForEnvio, reconcileLocalOperation } from "./firebase-sync.ts";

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
