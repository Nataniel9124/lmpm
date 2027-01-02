/**
 * Historial Undo/Redo de cambios de estado (punto 4, hasta 10 pasos).
 *
 * Cada cambio aplicado por el usuario (persist) se registra como un paso
 * {before -> after}. Deshacer mueve el paso a la pila de rehacer y aplica
 * el "before"; rehacer lo devuelve y aplica el "after". Un cambio nuevo
 * limpia la pila de rehacer (no se puede rehacer un futuro que ya no es).
 * La pila conserva como máximo 10 pasos deshacibles.
 */
export type HistoryStep = {
  operationId: string;
  rowKey: string;
  beforeColor: string | null;
  beforeTagged: boolean;
  afterColor: string | null;
  afterTagged: boolean;
};

export type HistoryStack = {
  undo: HistoryStep[];
  redo: HistoryStep[];
};

export const HISTORY_LIMIT = 10;

export function createHistoryStack(): HistoryStack {
  return { undo: [], redo: [] };
}

/** Registra un cambio nuevo del usuario. Limpia el futuro (redo). */
export function pushHistoryStep(stack: HistoryStack, step: HistoryStep): HistoryStack {
  const undo = [...stack.undo, step].slice(-HISTORY_LIMIT);
  return { undo, redo: [] };
}

/** Saca el último paso aplicado para deshacerlo (o null si no hay nada). */
export function popUndoStep(stack: HistoryStack): { stack: HistoryStack; step: HistoryStep | null } {
  const step = stack.undo.at(-1) ?? null;
  if (!step) return { stack, step: null };
  return {
    stack: { undo: stack.undo.slice(0, -1), redo: [...stack.redo, step] },
    step,
  };
}

/** Saca el último paso deshecho para rehacerlo (o null si no hay nada). */
export function popRedoStep(stack: HistoryStack): { stack: HistoryStack; step: HistoryStep | null } {
  const step = stack.redo.at(-1) ?? null;
  if (!step) return { stack, step: null };
  return {
    stack: { undo: [...stack.undo, step].slice(-HISTORY_LIMIT), redo: stack.redo.slice(0, -1) },
    step,
  };
}

export function canUndo(stack: HistoryStack): boolean {
  return stack.undo.length > 0;
}

export function canRedo(stack: HistoryStack): boolean {
  return stack.redo.length > 0;
}
