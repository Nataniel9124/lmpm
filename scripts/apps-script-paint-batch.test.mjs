import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = readFileSync(join(ROOT, "apps-script/Codigo.gs"), "utf8");

class MockRange {
  constructor(sheet, row, col, height = 1, width = 1) {
    this.sheet = sheet;
    this.row = row;
    this.col = col;
    this.height = height;
    this.width = width;
  }

  getDisplayValues() {
    return Array.from({ length: this.height }, (_, r) => Array.from({ length: this.width }, (_, c) => String(this.sheet.value(this.row + r, this.col + c) ?? "")));
  }

  getValues() {
    return Array.from({ length: this.height }, (_, r) => Array.from({ length: this.width }, (_, c) => this.sheet.value(this.row + r, this.col + c) ?? ""));
  }

  getFontColors() {
    return Array.from({ length: this.height }, (_, r) => Array.from({ length: this.width }, (_, c) => this.sheet.font(this.row + r, this.col + c)));
  }

  getBackgrounds() {
    return Array.from({ length: this.height }, (_, r) => Array.from({ length: this.width }, (_, c) => this.sheet.background(this.row + r, this.col + c)));
  }

  setFontColor(color) {
    for (let r = 0; r < this.height; r += 1) {
      for (let c = 0; c < this.width; c += 1) this.sheet.setFont(this.row + r, this.col + c, color);
    }
    return this;
  }

  getValue() {
    return this.sheet.value(this.row, this.col) ?? "";
  }

  setValue(value) {
    this.sheet.setValue(this.row, this.col, value);
    return this;
  }

  getRow() {
    return this.row;
  }

  createTextFinder(needle) {
    let exact = false;
    return {
      matchEntireCell(value) { exact = value === true; return this; },
      findNext: () => {
        for (let r = this.row; r < this.row + this.height; r += 1) {
          for (let c = this.col; c < this.col + this.width; c += 1) {
            const value = String(this.sheet.value(r, c) ?? "");
            if (exact ? value === needle : value.includes(needle)) return { getRow: () => r };
          }
        }
        return null;
      },
    };
  }
}

class MockSheet {
  constructor(name, rows = []) {
    this.name = name;
    this.rows = rows.map((row) => [...row]);
    this.fonts = new Map();
    this.backgrounds = new Map();
  }

  key(row, col) { return `${row}:${col}`; }
  value(row, col) { return this.rows[row - 1]?.[col - 1]; }
  setValue(row, col, value) {
    while (this.rows.length < row) this.rows.push([]);
    while (this.rows[row - 1].length < col) this.rows[row - 1].push("");
    this.rows[row - 1][col - 1] = value;
  }
  font(row, col) { return this.fonts.get(this.key(row, col)) ?? "#000000"; }
  setFont(row, col, color) { this.fonts.set(this.key(row, col), color ?? "#000000"); }
  background(row, col) { return this.backgrounds.get(this.key(row, col)) ?? "#ffffff"; }
  getLastRow() { return this.rows.length; }
  getLastColumn() { return Math.max(5, ...this.rows.map((row) => row.length)); }
  getName() { return this.name; }
  getRange(row, col, height = 1, width = 1) { return new MockRange(this, row, col, height, width); }
  appendRow(row) { this.rows.push([...row]); }
  hideSheet() {}
}

function makeRuntime(envioRows) {
  const envio = new MockSheet("ENVÍOS INTERIOR DIC", envioRows);
  for (const paint of envioRows.initialPaints ?? []) envio.setFont(paint.row, 2, paint.color);
  const sheets = new Map([[envio.name, envio]]);
  const properties = new Map([["version", "100"]]);
  const lockState = { held: false };
  const workbook = {
    getSheetByName(name) { return sheets.get(name) ?? null; },
    insertSheet(name) { const sheet = new MockSheet(name); sheets.set(name, sheet); return sheet; },
  };
  const context = {
    SpreadsheetApp: { getActive: () => workbook, flush() {} },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: (key) => properties.has(key) ? properties.get(key) : null,
      setProperty: (key, value) => { properties.set(key, String(value)); },
      getProperties: () => Object.fromEntries(properties),
      setProperties: (items) => Object.entries(items).forEach(([key, value]) => properties.set(key, String(value))),
      deleteProperty: (key) => properties.delete(key),
    }) },
    LockService: { getScriptLock: () => ({
      waitLock() { if (lockState.held) throw new Error("lock busy"); lockState.held = true; },
      releaseLock() { lockState.held = false; },
    }) },
    CacheService: { getScriptCache: () => ({ get: () => null, removeAll() {}, put() {} }) },
    Utilities: { getUuid: () => "mock-uuid", base64EncodeWebSafe: (value) => String(value) },
    Logger: { log() {} },
    ContentService: { createTextOutput: () => ({ setMimeType() { return this; } }), MimeType: { JSON: "json", TEXT: "text" } },
    LockServiceTimeout: Error,
    Date,
    JSON,
    Math,
    String,
    Number,
    Array,
    Object,
    RegExp,
  };
  vm.createContext(context);
  vm.runInContext(SCRIPT, context, { filename: "Codigo.gs" });
  return { context, envio, properties, lockState };
}

function order(client, sale, color = "#000000") {
  const row = [client, "CAMA 80 X 190", "FLETE NORTE", "", sale];
  return { row, color };
}

function operation(client, sale, overrides = {}) {
  return {
    operationId: `live-test-${sale}|REV:1`,
    row: 2,
    day: "LUNES 2 DE ENERO",
    cliente: client,
    mueble: "CAMA 80 X 190",
    trans: "FLETE NORTE",
    venta: sale,
    color: "separado",
    tagged: true,
    expectedColor: null,
    expectedTagged: false,
    strictExpected: true,
    muebleColor: "#00ff00",
    nombreColor: "#00ff00",
    actor: "tester@example.com",
    ...overrides,
  };
}

function rowsWith(...orders) {
  const rows = [["LUNES 2 DE ENERO", "", "", "", ""], ...orders.map((item) => item.row)];
  rows.initialPaints = orders.map((item, index) => ({ row: index + 2, color: item.color }));
  return rows;
}

function paintBatch(runtime, operations) {
  return runtime.context.pintarEnviosBatch_({ operations });
}

test("Apps Script devuelve resultados parciales por operación, sin ocultar conflicto ni faltante", () => {
  const runtime = makeRuntime(rowsWith(order("Ana", "V-1"), order("Bea", "V-2", "#ff0000")));
  const result = paintBatch(runtime, [
    operation("Ana", "V-1"),
    operation("Bea", "V-2", { operationId: "op-v2" }),
    operation("No existe", "V-3", { operationId: "op-v3" }),
  ]);
  assert.equal(result.ok, true);
  assert.deepEqual(result.results.map((item) => item.status), ["applied", "conflict", "notFound"]);
  assert.equal(result.results[0].ok, true);
  assert.equal(result.results[1].ok, false);
  assert.equal(runtime.envio.font(2, 2), "#00ff00");
  assert.equal(runtime.envio.font(3, 2), "#ff0000");
  assert.equal(runtime.lockState.held, false);
});

test("el CAS estricto no pisa una edición manual y devuelve el estado real", () => {
  const runtime = makeRuntime(rowsWith(order("Ana", "V-1", "#ff0000")));
  const result = paintBatch(runtime, [operation("Ana", "V-1")]);
  assert.equal(result.results[0].status, "conflict");
  assert.equal(result.results[0].color, "cancelado");
  assert.equal(runtime.envio.font(2, 2), "#ff0000");
});

test("reintentar el mismo operationId es idempotente y no vuelve a escribir", () => {
  const runtime = makeRuntime(rowsWith(order("Ana", "V-1")));
  const first = paintBatch(runtime, [operation("Ana", "V-1")]);
  const revisionAfterFirst = runtime.properties.get("version");
  const second = paintBatch(runtime, [operation("Ana", "V-1")]);
  assert.equal(first.results[0].status, "applied");
  assert.equal(second.results[0].status, "applied");
  assert.equal(second.results[0].idempotent, true);
  assert.equal(runtime.properties.get("version"), revisionAfterFirst);
});

test("si la fila se movió, el endpoint identifica una única fila por contenido y pinta ahí", () => {
  const runtime = makeRuntime(rowsWith(order("Otra persona", "V-0"), order("Ana", "V-1")));
  const result = paintBatch(runtime, [operation("Ana", "V-1", { row: 2 })]);
  assert.equal(result.results[0].status, "applied");
  assert.equal(result.results[0].row, 3);
  assert.equal(runtime.envio.font(2, 2), "#000000");
  assert.equal(runtime.envio.font(3, 2), "#00ff00");
});

test("la identidad duplicada se trata como ambigua aunque coincida el número de fila", () => {
  const runtime = makeRuntime(rowsWith(order("Ana", "V-1"), order("Ana", "V-1")));
  const result = paintBatch(runtime, [operation("Ana", "V-1", { row: 2 })]);
  assert.equal(result.results[0].status, "conflict");
  assert.match(result.results[0].error, /más de una fila/);
  assert.equal(runtime.envio.font(2, 2), "#000000");
  assert.equal(runtime.envio.font(3, 2), "#000000");
});

test("el día forma parte de la identidad: pedidos iguales en jornadas distintas no son ambiguos", () => {
  const runtime = makeRuntime([
    ["LUNES 2 DE ENERO", "", "", "", ""],
    order("Ana", "V-1").row,
    ["MARTES 3 DE ENERO", "", "", "", ""],
    order("Ana", "V-1").row,
  ]);
  const result = paintBatch(runtime, [operation("Ana", "V-1", { day: "LUNES 2 DE ENERO" })]);
  assert.equal(result.results[0].status, "applied");
  assert.equal(result.results[0].row, 2);
  assert.equal(runtime.envio.font(2, 2), "#00ff00");
  assert.equal(runtime.envio.font(4, 2), "#000000");
});

test("la auditoría no reutiliza un operationId entre jornadas distintas", () => {
  const runtime = makeRuntime([
    ["LUNES 2 DE ENERO", "", "", "", ""],
    order("Ana", "V-1").row,
    ["MARTES 3 DE ENERO", "", "", "", ""],
    order("Ana", "V-1").row,
  ]);
  const first = paintBatch(runtime, [operation("Ana", "V-1", { day: "LUNES 2 DE ENERO" })]);
  const reused = paintBatch(runtime, [operation("Ana", "V-1", { day: "MARTES 3 DE ENERO" })]);
  assert.equal(first.results[0].status, "applied");
  assert.equal(reused.results[0].status, "conflict");
  assert.match(reused.results[0].error, /operationId ya existe/);
  assert.equal(runtime.envio.font(2, 2), "#00ff00");
  assert.equal(runtime.envio.font(4, 2), "#000000");
});

test("el batch rechaza más de 50 operaciones e IDs duplicados antes de escribir", () => {
  const runtime = makeRuntime(rowsWith(order("Ana", "V-1")));
  assert.equal(paintBatch(runtime, Array.from({ length: 51 }, (_, index) => operation("Ana", `V-${index}`))).ok, false);
  const duplicate = operation("Ana", "V-1");
  const result = paintBatch(runtime, [duplicate, duplicate]);
  assert.equal(result.ok, false);
  assert.equal(runtime.envio.font(2, 2), "#000000");
});
