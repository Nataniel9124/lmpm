import assert from "node:assert/strict";
import test from "node:test";
import {
  armarVueltaButtonLabel,
  derivedTransportLabel,
  nextVueltaNumber,
  vueltaNumberFromTitle,
  vueltaSuffix,
  vueltaTitle,
} from "./vuelta-label.ts";

test("la progresión de botones es segunda, tercera, cuarta…", () => {
  assert.equal(armarVueltaButtonLabel(2), "Armar segunda vuelta");
  assert.equal(armarVueltaButtonLabel(3), "Armar tercera vuelta");
  assert.equal(armarVueltaButtonLabel(4), "Armar cuarta vuelta");
  assert.equal(armarVueltaButtonLabel(5), "Armar quinta vuelta");
});

test("los títulos usan la convención de la hoja (2da, 3ra, 4ta, 5ta)", () => {
  assert.equal(vueltaTitle(2), "2da vuelta");
  assert.equal(vueltaTitle(3), "3ra vuelta");
  assert.equal(vueltaTitle(4), "4ta vuelta");
  assert.equal(vueltaTitle(5), "5ta vuelta");
  assert.equal(vueltaTitle(6), "6da vuelta");
  assert.equal(vueltaSuffix(3), "ra");
});

test("nextVueltaNumber avanza desde la vuelta activa", () => {
  assert.equal(nextVueltaNumber(""), 2);
  assert.equal(nextVueltaNumber("2da vuelta"), 3);
  assert.equal(nextVueltaNumber("3ra vuelta"), 4);
  assert.equal(nextVueltaNumber("SEGUNDA VUELTA"), 3);
  assert.equal(nextVueltaNumber("Colecta"), 2);
});

test("vueltaNumberFromTitle reconoce formatos del parser y de la hoja", () => {
  assert.equal(vueltaNumberFromTitle("2da vuelta"), 2);
  assert.equal(vueltaNumberFromTitle("3RA VUELTA"), 3);
  assert.equal(vueltaNumberFromTitle("TERCERA VUELTA"), 3);
  assert.equal(vueltaNumberFromTitle("Viaje 2"), 0);
  assert.equal(vueltaNumberFromTitle(""), 0);
});

test("el filtro derivado hereda el transporte base", () => {
  assert.equal(derivedTransportLabel("ME", 2), "ME · 2da vuelta");
  assert.equal(derivedTransportLabel("ZIPPIN", 3), "ZIPPIN · 3ra vuelta");
  assert.equal(derivedTransportLabel("", 2), "2da vuelta");
});
