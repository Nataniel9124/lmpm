import assert from "node:assert/strict";
import test from "node:test";
import { armadoFechaTimestamp, bultosForMueble, extractSku, furnitureSkuItems, isPieceOrder, mueblesFromMueble, multiplierFromMueble, parseExport, quantityFromMueble, skuCategoryRank, skuCategorySortLabel, todayArmadoDay, todaySheetDay, workWeekArmadoDays, workWeekDays } from "./parse-workbook.ts";
import { applyEnvioTail, canonicalDay, splitDay, transporteVista } from "./parse-workbook.ts";
import { querySheet } from "./query-workbook.ts";

test("una medida 80x190 no se interpreta como cantidad", () => {
  assert.equal(multiplierFromMueble("COLCHON 80x190"), 1);
  assert.equal(mueblesFromMueble("COLCHON 80x190"), 0);
  assert.equal(quantityFromMueble("COLCHON 80x190"), 0);
});

test("todo despensero cuenta 1 bulto aunque el color compuesto parezca un SKU", () => {
  for (const value of [
    "MO-10312 - DESPENSERO 1.70 MTS 4 PTS - BLANCO-VENEZIA",
    "MO-10311 - DESPENSERO 1.70 MTS 4 PTS BLANCO-MALTA",
    "MO-10310 - DESPENSERO 1.70 MTS 4 PTS BLANCO-AVELLANA",
    "MO-10335 - DESPENSERO 1.70 MTS 4 PTS - BLANCO",
    "MO 10312 - DESPENSERO 1.70 MTS 4 PTS - BLANCO-VENEZIA",
    "DESPENSERO 1.70 MTS 4 PTS - BLANCO-VENEZIA",
  ]) {
    assert.equal(bultosForMueble(value), 1, value);
    assert.equal(quantityFromMueble(value), 1, value);
    assert.equal(mueblesFromMueble(value), 1, value);
  }
  assert.equal(quantityFromMueble("2X MO-10312 - DESPENSERO 1.70 MTS 4 PTS - BLANCO-VENEZIA"), 2);
});

test("MO 10312 cuenta siempre 1 bulto en todas sus variantes de escritura", () => {
  for (const value of [
    "MO-10312",
    "MO 10312",
    "Mo 10312",
    "MO10312",
    "MO 10312 - DESPENSERO BLANCO",
    "SKU MO 10312 - DESPENSERO",
  ]) {
    assert.equal(extractSku(value), "MO-10312", value);
    assert.equal(bultosForMueble(value), 1, value);
    assert.equal(quantityFromMueble(value), 1, value);
    assert.equal(mueblesFromMueble(value), 1, value);
  }
  assert.equal(quantityFromMueble("2X MO 10312"), 2);
  assert.equal(quantityFromMueble("2X MO-10312 - DESPENSERO"), 2);
});

test("la 3ra vuelta (y las siguientes) tambien separan por fila azul y por texto", () => {
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 30 DE DICIEMBRE,,ME,,,",
    "Cliente Uno,SKU MO-101 - MESA,ME,,111111,@@ROW:3",
    "3ra vuelta,,,,,@@BG:#3c78d8,@@ROW:4",
    "Cliente Dos,SKU MO-102 - ROPERO,ME,,222222,@@ROW:5",
    "TERCERA VUELTA,,,,,@@ROW:6",
    "Cliente Tres,SKU MO-103 - PLACARD,ME,,333333,@@ROW:7",
    "4ta vuelta,,,,,@@ROW:8",
    "Cliente Cuatro,SKU MO-104 - ROPERO,ME,,444444,@@ROW:9",
  ].join("\n"));

  assert.equal(book.envios.length, 4, "ningun separador debe contar como pedido");
  assert.equal(transporteVista(book.envios.find((row) => row.venta === "111111")!), "ME");
  assert.equal(transporteVista(book.envios.find((row) => row.venta === "222222")!), "ME · 3ra vuelta");
  assert.equal(transporteVista(book.envios.find((row) => row.venta === "333333")!), "ME · 3ra vuelta");
  assert.equal(transporteVista(book.envios.find((row) => row.venta === "444444")!), "ME · 4ta vuelta");
});

test("la fila azul separadora no es un pedido y agrupa lo que sigue en <Transporte> <Titulo>", () => {
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 30 DE DICIEMBRE,,ME,,,",
    "Cliente Uno,SKU MO-101 - MESA,ME,,111111,@@ROW:3",
    "2da vuelta,,,,,@@BG:#3c78d8,@@ROW:4",
    "Cliente Dos,SKU MO-102 - ROPERO,ME,,222222,@@ROW:5",
    "Cliente Tres,MO 10312 - DESPENSERO,ME,,333333,@@ROW:6",
  ].join("\n"));

  assert.equal(book.envios.length, 3, "la fila azul no debe contar como pedido");
  const primera = book.envios.find((row) => row.venta === "111111");
  const segunda = book.envios.find((row) => row.venta === "222222");
  const tercera = book.envios.find((row) => row.venta === "333333");
  assert.ok(primera && segunda && tercera);
  assert.equal(transporteVista(primera), "ME");
  assert.equal(transporteVista(segunda), "ME · 2da vuelta");
  assert.equal(transporteVista(tercera), "ME · 2da vuelta");
  assert.equal(quantityFromMueble(tercera.mueble), 1);
  const facets = querySheet(book, "envios", "LUNES 30 DE DICIEMBRE").facets?.map((facet) => facet.label);
  assert.ok(facets?.includes("ME · 2da vuelta"));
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

test("todos los colores de Placard Art. 24 Pack cuentan dos bultos, también con multiplicador", () => {
  const colors = [
    "MO-57061 - PLACARD ART. 24 PACK BLANCO",
    "MO-57077 - PLACARD ART. 24 PACK CHOCOLATE",
    "SKU MO-57090 - PLACARD ART 24 PACK GRAFITO",
  ];
  for (const value of colors) {
    assert.equal(bultosForMueble(value), 2);
    assert.equal(quantityFromMueble(value), 2);
    assert.equal(quantityFromMueble(`2X ${value}`), 4);
  }
});

test("2X del BOX BENETHON 1 1/2PL 100 X 200 cuenta cuatro bultos", () => {
  const value = "2X MO-57029 - BOX BENETHON 1 1/2PL 100 X 200 BLANCO";
  assert.equal(multiplierFromMueble(value), 2);
  assert.equal(quantityFromMueble(value), 4);
});

test("un pedido con un SKU de dos bultos y otro de un bulto suma tres", () => {
  const value = "SKU: MO-57128 - BOX BENETHON 1 PL 80 X 190 SKU: OR-4037 - ALACENA COMBO 2025 1,20";
  assert.equal(quantityFromMueble(value), 3);
  assert.equal(mueblesFromMueble(value), 2);
  assert.deepEqual(furnitureSkuItems(value).map(({ sku, units }) => ({ sku, units })), [
    { sku: "MO-57128", units: 1 },
    { sku: "OR-4037", units: 1 },
  ]);
});

test("MA-56010 y MA-56011 cuentan tres bultos estándar", () => {
  assert.equal(bultosForMueble("MA-56010 - ROPERO 6P GRAFITO/TECA"), 3);
  assert.equal(quantityFromMueble("MA-56011 - ROPERO 6P GOLDEN/OREGON"), 3);
});

test("pieza de un mueble estandarizado no aplica bultos ni multiplicador", () => {
  assert.equal(quantityFromMueble("Pieza de: C160BL 4X"), 1);
});

test("piezas de un mueble estandarizado no aplica bultos ni multiplicador", () => {
  assert.equal(quantityFromMueble("PIEZAS DE: 3X OR-3122"), 1);
  assert.equal(isPieceOrder("PIEZA DE: SKU MO-57029"), true);
  assert.equal(isPieceOrder("SKU MO-57029 - BOX BENETHON"), false);
});

test("la denominación anterior BOX BENETHON 1/2 PL 100 X 200 queda anulada", () => {
  assert.equal(bultosForMueble("MO-57029 - BOX BENETHON 1/2 PL 100 X 200 BLANCO"), 1);
});

test("las medidas con espacios tampoco activan el multiplicador", () => {
  assert.equal(multiplierFromMueble("SOMMIER 100 x 200"), 1);
  assert.equal(multiplierFromMueble("SOMMIER 140 x 160"), 1);
});

test("el orden por categoría distingue Box Benetton 2PL Queen del genérico", () => {
  assert.equal(skuCategoryRank("MO-57134 - BOX BENETHON 2 PL 1.40 TISSA"), 0);
  assert.equal(skuCategoryRank("MO-57134 - BOX BENETTON 2PL QUEEN 160 X 200"), 1);
});

test("el orden por categoría normaliza 1 ½ PL y Box Pack", () => {
  assert.equal(skuCategoryRank("BOX BENETHON 1 1/2PL 100 X 200"), 2);
  assert.equal(skuCategoryRank("Box Benetton 1½ PL 100 x 200"), 2);
  assert.equal(skuCategoryRank("BOX BENETTON 1.5 PL 100 X 200"), 2);
  assert.equal(skuCategoryRank("CAMA BOX PACK 140 X 190 2PLZ BLANCO"), 4);
  assert.equal(skuCategoryRank("CAMA BOX PACK 80 X 190 1 PLZ BLANCO"), 5);
});

test("el orden por categoría conserva el orden solicitado de placares y roperos", () => {
  assert.equal(skuCategoryRank("PLACARD ART. 23 PACK BLANCO"), 6);
  assert.equal(skuCategoryRank("PLACARD ART. 22 PACK"), 7);
  assert.equal(skuCategoryRank("PLACARD ART. 24 PACK"), 8);
  assert.equal(skuCategoryRank("PLACARD ART. 26 PACK"), 9);
  assert.equal(skuCategoryRank("CE-LIBE40BL - ROPERO LIBE 40 BLANCO"), 10);
  assert.equal(skuCategoryRank("CE-LIBE40N - ROPERO LIBE 40 NEGRO"), 11);
  assert.equal(skuCategoryRank("CE-LIBE30BL - ROPERO LIBE 30 BLANCO"), 12);
  assert.equal(skuCategoryRank("CE-LIBE30N - ROPERO LIBE 30 NEGRO"), 13);
  assert.equal(skuCategoryRank("C160BL"), 14);
  assert.equal(skuCategoryRank("SKU SIN CATEGORÍA"), null);
});

test("la clave secundaria agrupa un mismo mueble aunque cambien SKU y color", () => {
  assert.equal(
    skuCategorySortLabel("SKU MO-12345 - MESA AUXILIAR BLANCO"),
    skuCategorySortLabel("MO-67890 - MESA AUXILIAR NEGRO"),
  );
  assert.ok(skuCategorySortLabel("SILLA COMEDOR") < skuCategorySortLabel("SILLON 2 CUERPOS"));
});

test("COLECTA y PEDIDOS DEL separan el transporte sin reemplazar su nombre", () => {
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "CLIENTE,MUEBLE,TRANSPORTE,ESTADO,VENTA",
    "LUNES 30 DE DICIEMBRE HERNAN,,,,",
    "COLECTA,,,,",
    "Cliente Uno,SKU MO-111 - ROPERO,ME,,123456",
    "PEDIDOS DEL MARTES,,,,",
    "Cliente Dos,SKU MO-222 - MESA,TRANSPORTE B,,234567",
  ].join("\n"));

  const colecta = book.envios.find((row) => row.venta === "123456");
  const pedidosDel = book.envios.find((row) => row.venta === "234567");
  assert.ok(colecta);
  assert.ok(pedidosDel);
  assert.equal(colecta.grupo, "HERNAN");
  assert.equal(transporteVista(colecta), "ME · Colecta");
  assert.equal(transporteVista(pedidosDel), "TRANSPORTE B · PEDIDOS DEL MARTES");
});

test("COLECTA y PEDIDOS DEL al final de un encabezado no contaminan el día", () => {
  assert.equal(canonicalDay("LUNES 30 DE DICIEMBRE COLECTA"), "LUNES 30 DE DICIEMBRE");
  assert.equal(canonicalDay("LUNES 30 DE DICIEMBRE PEDIDOS DEL MARTES"), "LUNES 30 DE DICIEMBRE");
  assert.deepEqual(splitDay("LUNES 30 DE DICIEMBRE ME COLECTA"), {
    base: "LUNES 30 DE DICIEMBRE",
    grupo: "ME",
  });
});

test("la lectura incremental aplica PEDIDOS DEL con la misma regla que la lectura completa", () => {
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 30 DE DICIEMBRE HERNAN,,,,",
    "Cliente Base,SKU MO-100 - BASE,ME,,123456,@@ROW:20",
  ].join("\n"));

  applyEnvioTail(book, [
    { row: 21, values: ["PEDIDOS DEL 29/12", "", "", "", ""] },
    { row: 22, values: ["Cliente Dos", "SKU MO-222 - MESA", "TRANSPORTE B", "", "234567"] },
  ], false);

  const imported = book.envios.find((row) => row.venta === "234567");
  assert.ok(imported);
  assert.equal(transporteVista(imported), "TRANSPORTE B · PEDIDOS DEL 29/12");
});

test("separadores escritos en la columna Transporte aparecen como opciones distintas del filtro", () => {
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 30 DE DICIEMBRE,,ZIPPIN,,,",
    ",,PEDIDOS DEL (28/12),,,",
    "Cliente Zippin,SKU MO-301 - MESA,ZIPPIN,,345678",
    ",,COLECTA (15hs / 16hs),,,",
    "Cliente Colecta,SKU MO-302 - ROPERO,ME,,456789",
  ].join("\n"));

  const zippin = book.envios.find((row) => row.venta === "345678");
  const colecta = book.envios.find((row) => row.venta === "456789");
  assert.ok(zippin);
  assert.ok(colecta);
  assert.equal(transporteVista(zippin), "ZIPPIN · PEDIDOS DEL (28/12)");
  assert.equal(transporteVista(colecta), "ME · COLECTA (15hs / 16hs)");
  const facets = querySheet(book, "envios", "LUNES 30 DE DICIEMBRE").facets?.map((facet) => facet.label);
  assert.ok(facets?.includes("ZIPPIN · PEDIDOS DEL (28/12)"));
  assert.ok(facets?.includes("ME · COLECTA (15hs / 16hs)"));
  assert.equal(book.envios.length, 2, "los rótulos de sección no deben convertirse en pedidos");
});

test("la semana anterior muestra solo sus días disponibles de lunes a sábado", () => {
  const days = [
    "LUNES 14 DE DICIEMBRE",
    "MARTES 15 DE DICIEMBRE",
    "VIERNES 18 DE DICIEMBRE",
    "SABADO 19 DE DICIEMBRE",
    "LUNES 21 DE DICIEMBRE",
    "SABADO 26 DE DICIEMBRE",
  ].map((id) => ({ id, label: id, count: 1 }));
  const now = new Date("2026-12-25T12:00:00-03:00");

  assert.deepEqual(
    workWeekDays(days, "LUNES 21 DE DICIEMBRE", -1, now).map((day) => day.id),
    ["LUNES 14 DE DICIEMBRE", "MARTES 15 DE DICIEMBRE", "VIERNES 18 DE DICIEMBRE", "SABADO 19 DE DICIEMBRE"],
  );
  assert.deepEqual(
    workWeekDays(days, "LUNES 21 DE DICIEMBRE", 0, now).map((day) => day.id),
    ["LUNES 21 DE DICIEMBRE", "SABADO 26 DE DICIEMBRE"],
  );
});

test("si hoy no tiene filas, no salta a un día de la semana futura", () => {
  const days = [
    "LUNES 21 DE DICIEMBRE",
    "MARTES 22 DE DICIEMBRE",
    "MIERCOLES 23 DE DICIEMBRE",
    "JUEVES 24 DE DICIEMBRE",
    "LUNES 28 DE DICIEMBRE",
  ];

  assert.equal(todaySheetDay(days, new Date("2026-12-25T12:00:00-03:00")), "JUEVES 24 DE DICIEMBRE");
});

test("Armados limita la franja a lunes-sábado y permite saltar semanas previas y futuras", () => {
  const days = [
    "14/12/2026", "15/12/2026", "19/12/2026",
    "21/12/2026", "25/12/2026", "28/12/2026", "02/01/2027",
  ].map((id) => ({ id, label: id, count: 1 }));
  const now = new Date("2026-12-25T12:00:00-03:00");

  assert.deepEqual(workWeekArmadoDays(days, "25/12/2026", 0, now).map((day) => day.id), ["21/12/2026", "25/12/2026"]);
  assert.deepEqual(workWeekArmadoDays(days, "25/12/2026", -1, now).map((day) => day.id), ["14/12/2026", "15/12/2026", "19/12/2026"]);
  assert.deepEqual(workWeekArmadoDays(days, "25/12/2026", 1, now).map((day) => day.id), ["28/12/2026", "02/01/2027"]);
});

test("Armados abre en hoy si existe y, si no, en el día cargado más cercano de la semana", () => {
  const now = new Date("2026-12-25T12:00:00-03:00");
  assert.equal(todayArmadoDay(["24/12/2026", "25/12/2026", "28/12/2026"], now), "25/12/2026");
  assert.equal(todayArmadoDay(["21/12/2026", "24/12/2026", "28/12/2026"], now), "24/12/2026");
  assert.equal(armadoFechaTimestamp("25/12/2026", now), new Date(2026, 11, 25).getTime());
});

test("Armados normaliza fechas con weekday, mes escrito y serial de Sheets sin aceptar fechas imposibles", () => {
  const now = new Date("2026-12-25T12:00:00-03:00");
  const expected = new Date(2026, 11, 25).getTime();
  const serial = String(Math.floor((Date.UTC(2026, 11, 25) - Date.UTC(1899, 11, 30)) / (24 * 60 * 60 * 1000)));
  assert.equal(armadoFechaTimestamp("viernes 25/12/2026", now), expected);
  assert.equal(armadoFechaTimestamp("viernes 25 de diciembre de 2026", now), expected);
  assert.equal(armadoFechaTimestamp(serial, now), expected);
  assert.equal(armadoFechaTimestamp("31/02/2026", now), Number.MAX_SAFE_INTEGER);
});

test("Armados normaliza fechas numéricas con ceros y espacios, incluyendo el cambio de año", () => {
  const now = new Date("2026-12-27T12:00:00-03:00");
  const expected = new Date(2027, 0, 2).getTime();
  for (const value of ["02/01/2027", "2/01/2027", "02/1/2027", " 02 / 01 / 2027 ", "2 / 1"]) {
    assert.equal(armadoFechaTimestamp(value, now), expected, value);
  }
});

test("el parser Armados hereda la fecha del encabezado y conserva las filas físicas dirigidas", () => {
  const book = parseExport([
    "--- Fingerprint: test ---",
    "--- Sheet: MUEBLES ARMADOS ---",
    "VENTA,MUEBLE,FECHA,SEPARADO,ESTADO,ENTREGA,URGENTE",
    "1001,MO-100 CAMA,viernes 25 de diciembre de 2026,SI,,PENDIENTE,,@@ROW:18",
    "1002,MO-200 ROPERO,,SI,,PENDIENTE,,@@ROW:19",
  ].join("\n"));
  const page = querySheet(book, "armados", "25/12/2026");
  assert.deepEqual(page.rows.flatMap((row) => "fecha" in row ? [row.fecha] : []), [
    "viernes 25 de diciembre de 2026",
    "viernes 25 de diciembre de 2026",
  ]);
  assert.deepEqual(page.rows.flatMap((row) => "sheetRow" in row ? [row.sheetRow] : []), [18, 19]);
});

test("Armados cuenta como desarmadas las filas sin terminar, incluyendo en proceso, y excluye entregadas", () => {
  const book = parseExport([
    "--- Sheet: MUEBLES ARMADOS ---",
    "VENTA,MUEBLE,FECHA,SEPARADO,ESTADO,ENTREGA,URGENTE",
    "1001,MO-100 CAMA,25/12/2026,,,PENDIENTE,,@@ROW:18",
    "1002,MO-200 ROPERO,25/12/2026,SI,EN PROCESO,PENDIENTE,,@@ROW:19",
    "1003,MO-300 MESA,25/12/2026,,,ENTREGADO,,@@ROW:20",
    "1004,MO-400 CUNA,25/12/2026,SI,ARMADO,PENDIENTE,,@@ROW:21",
  ].join("\n"));
  const page = querySheet(book, "armados", "25/12/2026");

  assert.equal(page.armadosSummary?.desarmadosSinEntregar, 2);
  assert.equal(page.days?.[0]?.unassembledCount, 2);
  assert.equal(page.total, 4);
});

test("Envíos usa colectas, pedidos y títulos de viaje/ordenamiento como separadores y no como pedidos", () => {
  const markers = [
    { cells: ["COLECTA DE", "30/12"], expected: "COLECTA DE 30/12" },
    { cells: ["COLECTA (15hs / 16hs)", ""], expected: "COLECTA (15hs / 16hs)" },
    { cells: ["PEDIDO DE", ""], expected: "PEDIDO DE" },
    { cells: ["PEDIDO", ""], expected: "PEDIDO" },
    { cells: ["PEDIDOS DE", "123456"], expected: "PEDIDOS DE 123456" },
    { cells: ["PEDIDOS DEL (28/12)", ""], expected: "PEDIDOS DEL (28/12)" },
    { cells: ["PEDIDOS", "30/12"], expected: "PEDIDOS 30/12" },
    { cells: ["PEDIDOS DE 30/12", ""], expected: "PEDIDOS DE 30/12" },
    { cells: ["PEDIDOS DE", "MIÉRCOLES 30 DE DICIEMBRE"], expected: "PEDIDOS DE MIÉRCOLES 30 DE DICIEMBRE" },
    { cells: ["VIAJE UNO", ""], expected: "Viaje 1" },
    { cells: ["VIAJE DOS", ""], expected: "Viaje 2" },
    { cells: ["VIAJE TRES", ""], expected: "Viaje 3" },
    { cells: ["VIAJE 1", ""], expected: "Viaje 1" },
    { cells: ["VIAJE 2", ""], expected: "Viaje 2" },
    { cells: ["VIAJE 3", ""], expected: "Viaje 3" },
    { cells: ["NO ORDENADO", ""], expected: "No ordenado" },
    { cells: ["ORDENADO", ""], expected: "Ordenado" },
  ];
  const rows = [
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 28 DE DICIEMBRE,,HERNAN,,,",
    "Cliente inicial,SKU MO-10000,HERNAN,,12345678",
  ];
  markers.forEach(({ cells }, index) => {
    rows.push(`${cells[0]},${cells[1]},,,`);
    rows.push(`Cliente ${index},SKU MO-${20000 + index},HERNAN,,${20000000 + index}`);
  });

  const book = parseExport(rows.join("\n"));

  assert.equal(book.envios.length, markers.length + 1);
  assert.equal(book.envios[0].vuelta, "");
  markers.forEach(({ expected }, index) => {
    const row = book.envios.find((envio) => envio.cliente === `Cliente ${index}`);
    assert.ok(row, `pedido posterior al marcador ${expected}`);
    assert.equal(row.vuelta, expected);
    assert.equal(row.day, "LUNES 28 DE DICIEMBRE");
    assert.equal(row.grupo, "HERNAN");
  });
});

test("Envíos aplica los separadores también al completar una lectura parcial", async () => {
  const { applyEnvioTail } = await import("./parse-workbook.ts");
  const book = parseExport([
    "--- Sheet: ENVIOS INTERIOR ---",
    "LUNES 28 DE DICIEMBRE,,HERNAN,,,,@@ROW:9",
    "Cliente previo,SKU MO-10000,HERNAN,,100001,,@@ROW:10",
  ].join("\n"));

  applyEnvioTail(book, [
    { row: 11, values: ["Colecta de", "30/12", "", "", ""] },
    { row: 12, values: ["Cliente colecta", "SKU MO-10001", "HERNAN", "", "100002"] },
    { row: 13, values: ["PEDIDOS DE", "MIÉRCOLES 30 DE DICIEMBRE", "", "", ""] },
    { row: 14, values: ["Cliente pedidos", "SKU MO-10002", "HERNAN", "", "100003"] },
    { row: 15, values: ["COLECTA (15hs / 16hs)", "", "", "", ""] },
    { row: 16, values: ["Cliente horario", "SKU MO-10003", "ME", "", "100004"] },
    { row: 17, values: ["PEDIDOS DEL (28/12)", "", "", "", ""] },
    { row: 18, values: ["Cliente zippin", "SKU MO-10004", "ZIPPIN", "", "100005"] },
  ], true);

  assert.equal(book.envios.some((envio) => envio.sheetRow === 11), false);
  assert.equal(book.envios.some((envio) => envio.sheetRow === 13), false);
  const colectaOrder = book.envios.find((envio) => envio.sheetRow === 12);
  assert.ok(colectaOrder);
  assert.equal(colectaOrder.vuelta, "Colecta de 30/12");
  assert.equal(colectaOrder.day, "LUNES 28 DE DICIEMBRE");
  assert.equal(colectaOrder.grupo, "HERNAN");
  const pedidosOrder = book.envios.find((envio) => envio.sheetRow === 14);
  assert.ok(pedidosOrder);
  assert.equal(pedidosOrder.vuelta, "PEDIDOS DE MIÉRCOLES 30 DE DICIEMBRE");
  assert.equal(pedidosOrder.day, "LUNES 28 DE DICIEMBRE");
  assert.equal(pedidosOrder.grupo, "HERNAN");
  const horarioOrder = book.envios.find((envio) => envio.sheetRow === 16);
  assert.ok(horarioOrder);
  assert.equal(transporteVista(horarioOrder), "ME · COLECTA (15hs / 16hs)");
  const zippinOrder = book.envios.find((envio) => envio.sheetRow === 18);
  assert.ok(zippinOrder);
  assert.equal(transporteVista(zippinOrder), "ZIPPIN · PEDIDOS DEL (28/12)");
});

test("la nota de la columna F se lee en parseExport y no confunde marcadores @@", () => {
  const csv = [
    "--- Sheet: ENVIOS INTERIOR ---",
    '"LUNES 28 DE DICIEMBRE","","","","","","","","","","@@ROW:99"',
    '"CLIENTE UNO","MO-10312 DESPENSERO 1.70 MTS","ME","","123456","Dejar en porteria","@@COLOR:m=;n=","@@ROW:2"',
    '"CLIENTE DOS","MO-10335 ROPERO","ME","","123457","","@@ROW:3"',
  ].join("\n");
  const book = parseExport(csv);
  const conNota = book.envios.find((envio) => envio.sheetRow === 2);
  assert.ok(conNota);
  assert.equal(conNota.nota, "Dejar en porteria");
  const sinNota = book.envios.find((envio) => envio.sheetRow === 3);
  assert.ok(sinNota);
  assert.equal(sinNota.nota ?? "", "");
});
