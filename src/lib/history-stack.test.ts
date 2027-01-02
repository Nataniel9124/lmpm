import assert from "node:assert/strict";
import test from "node:test";
import {
  canRedo,
  canUndo,
  createHistoryStack,
  HISTORY_LIMIT,
  popRedoStep,
  popUndoStep,
  pushHistoryStep,
  type HistoryStep,
} from "./history-stack.ts";

const step = (n: number): HistoryStep => ({
  operationId: `op-${n}`,
  rowKey: `row-${n}`,
  beforeColor: null,
  beforeTagged: false,
  afterColor: "separado",
  afterTagged: true,
});

test("deshacer y rehacer recorren los pasos en orden inverso", () => {
  let stack = createHistoryStack();
  assert.equal(canUndo(stack), false);
  stack = pushHistoryStep(stack, step(1));
  stack = pushHistoryStep(stack, step(2));
  assert.equal(canUndo(stack), true);
  assert.equal(canRedo(stack), false);

  const undo1 = popUndoStep(stack);
  assert.equal(undo1.step?.operationId, "op-2");
  stack = undo1.stack;
  assert.equal(canRedo(stack), true);

  const redo1 = popRedoStep(stack);
  assert.equal(redo1.step?.operationId, "op-2");
  stack = redo1.stack;
  assert.equal(canRedo(stack), false);
  assert.equal(canUndo(stack), true);
});

test("un cambio nuevo limpia la pila de rehacer", () => {
  let stack = pushHistoryStep(createHistoryStack(), step(1));
  stack = popUndoStep(stack).stack;
  assert.equal(canRedo(stack), true);
  stack = pushHistoryStep(stack, step(9));
  assert.equal(canRedo(stack), false);
});

test("el historial conserva como maximo 10 pasos deshacibles", () => {
  let stack = createHistoryStack();
  for (let n = 1; n <= 15; n += 1) stack = pushHistoryStep(stack, step(n));
  assert.equal(stack.undo.length, HISTORY_LIMIT);
  assert.equal(stack.undo[0].operationId, "op-6");
  assert.equal(stack.undo.at(-1)?.operationId, "op-15");
});

test("deshacer sin pasos devuelve null sin romper la pila", () => {
  const stack = createHistoryStack();
  assert.equal(popUndoStep(stack).step, null);
  assert.equal(popRedoStep(stack).step, null);
});
