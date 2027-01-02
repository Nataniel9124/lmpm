import assert from "node:assert/strict";
import test from "node:test";
import { applySwipe, classifySwipe, swipeOffset, type SwipeMemory } from "./swipe-cycle.ts";

test("swipe a derecha cicla Azul -> Verde -> Rosa -> reinicia al color inicial", () => {
  let memory: SwipeMemory = {};
  let state = { color: null as string | null, tagged: false };

  let result = applySwipe(state, "right", memory);
  state = result.state; memory = result.memory;
  assert.deepEqual(state, { color: "incompleto", tagged: false });

  result = applySwipe(state, "right", memory);
  state = result.state; memory = result.memory;
  assert.equal(state.color, "separado");

  result = applySwipe(state, "right", memory);
  state = result.state; memory = result.memory;
  assert.equal(state.color, "completo");

  result = applySwipe(state, "right", memory);
  state = result.state; memory = result.memory;
  assert.equal(state.color, null, "el 4to swipe reinicia al color inicial");
});

test("el reinicio a derecha vuelve al color que habia antes del primer swipe", () => {
  let memory: SwipeMemory = {};
  let state = { color: "bajar" as string | null, tagged: true };
  for (let i = 0; i < 4; i += 1) {
    const result = applySwipe(state, "right", memory);
    state = result.state; memory = result.memory;
  }
  assert.deepEqual(state, { color: "bajar", tagged: true });
});

test("swipe a izquierda: Etiquetado persiste, luego Naranja, Celeste y reinicio total", () => {
  let memory: SwipeMemory = {};
  let state = { color: "separado" as string | null, tagged: false };

  let result = applySwipe(state, "left", memory);
  state = result.state; memory = result.memory;
  assert.deepEqual(state, { color: "separado", tagged: true });

  // Un swipe a derecha en el medio no borra el etiquetado.
  result = applySwipe(state, "right", memory);
  state = result.state; memory = result.memory;
  assert.equal(state.tagged, true);

  result = applySwipe(state, "left", memory);
  state = result.state; memory = result.memory;
  assert.deepEqual(state, { color: "control1", tagged: true });

  result = applySwipe(state, "left", memory);
  state = result.state; memory = result.memory;
  assert.deepEqual(state, { color: "control2", tagged: true });

  result = applySwipe(state, "left", memory);
  state = result.state; memory = result.memory;
  assert.deepEqual(state, { color: "incompleto", tagged: false }, "reinicio total: sin etiquetado y al color previo a naranja (el swipe a derecha intermedio lo habia dejado azul)");
});

test("reinicio total izquierdo sin swipes intermedios vuelve al color previo a naranja", () => {
  let memory: SwipeMemory = {};
  let state = { color: "separado" as string | null, tagged: false };
  for (let i = 0; i < 4; i += 1) {
    const result = applySwipe(state, "left", memory);
    state = result.state; memory = result.memory;
  }
  assert.deepEqual(state, { color: "separado", tagged: false });
});

test("sobre un pedido cancelado el swipe no actua", () => {
  const result = applySwipe({ color: "cancelado", tagged: false }, "right", {});
  assert.equal(result.changed, false);
  assert.equal(result.state.color, "cancelado");
});

test("la clasificacion exige dominio horizontal y umbral corto", () => {
  assert.equal(classifySwipe(60, 10), "right");
  assert.equal(classifySwipe(-60, 10), "left");
  assert.equal(classifySwipe(30, 5), null);
  assert.equal(classifySwipe(60, 80), null, "predomina lo vertical: es scroll, no swipe");
  assert.equal(classifySwipe(0, 0), null);
});

test("el offset visual tiene tope corto", () => {
  assert.equal(swipeOffset(30), 30);
  assert.equal(swipeOffset(500), 56);
  assert.equal(swipeOffset(-500), -56);
});

test("memoria derecha desincronizada (recarga a mitad de ciclo) no se atasca", () => {
  // Caso real: tras recargar, la sesión cree que el ciclo sigue activo
  // pero el color visible quedó fuera del ciclo. El swipe debe arrancar
  // de nuevo en azul en vez de "reiniciar" al mismo color sin cambiar.
  const stuck: SwipeMemory = { rightActive: true, rightBase: null };
  const result = applySwipe({ color: "control1", tagged: false }, "right", stuck);
  assert.equal(result.changed, true);
  assert.equal(result.state.color, "incompleto");
  // Y la secuencia nueva sigue ciclando normalmente.
  const next = applySwipe(result.state, "right", result.memory);
  assert.equal(next.state.color, "separado");
});

test("memoria izquierda desincronizada (sin etiquetar visible) vuelve a etiquetar", () => {
  const stuck: SwipeMemory = { leftActive: true, preOrangeColor: "separado" };
  const result = applySwipe({ color: "separado", tagged: false }, "left", stuck);
  assert.equal(result.changed, true);
  assert.deepEqual(result.state, { color: "separado", tagged: true });
});
