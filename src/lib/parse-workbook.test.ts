import assert from "node:assert/strict";
import test from "node:test";
import { bultosForMueble, mueblesFromMueble, multiplierFromMueble, quantityFromMueble } from "./parse-workbook.ts";

test("una medida 80x190 no se interpreta como cantidad", () => {
  assert.equal(multiplierFromMueble("COLCHON 80x190"), 1);
  assert.equal(mueblesFromMueble("COLCHON 80x190"), 0);
  assert.equal(quantityFromMueble("COLCHON 80x190"), 0);
});

test("un SKU de un bulto pedido 2x cuenta dos muebles y dos bultos", () => {
  const value = "SKU ABC-123 2x";
  assert.equal(bultosForMueble(value), 1);
  assert.equal(mueblesFromMueble(value), 2);
  assert.equal(quantityFromMueble(value), 2);
});

test("un SKU estandarizado de dos bultos cuenta un mueble y dos bultos", () => {
  const value = "C160BL";
  assert.equal(bultosForMueble(value), 2);
  assert.equal(mueblesFromMueble(value), 1);
  assert.equal(quantityFromMueble(value), 2);
});

test("un pedido 2x de un SKU de dos bultos multiplica ambos niveles", () => {
  const value = "C160BL 2x";
  assert.equal(bultosForMueble(value), 2);
  assert.equal(mueblesFromMueble(value), 2);
  assert.equal(quantityFromMueble(value), 4);
});

test("BOX BENETHON 1 1/2PL 100 X 200 cuenta dos bultos", () => {
  const value = "MO-57029 - BOX BENETHON 1 1/2PL 100 X 200 BLANCO";
  assert.equal(bultosForMueble(value), 2);
  assert.equal(quantityFromMueble(value), 2);
});

test("2X del BOX BENETHON 1 1/2PL 100 X 200 cuenta cuatro bultos", () => {
  const value = "2X MO-57029 - BOX BENETHON 1 1/2PL 100 X 200 BLANCO";
  assert.equal(multiplierFromMueble(value), 2);
  assert.equal(quantityFromMueble(value), 4);
});

test("la denominación anterior BOX BENETHON 1/2 PL 100 X 200 queda anulada", () => {
  assert.equal(bultosForMueble("MO-57029 - BOX BENETHON 1/2 PL 100 X 200 BLANCO"), 1);
});

test("las medidas con espacios tampoco activan el multiplicador", () => {
  assert.equal(multiplierFromMueble("SOMMIER 100 x 200"), 1);
  assert.equal(multiplierFromMueble("SOMMIER 140 x 160"), 1);
});
