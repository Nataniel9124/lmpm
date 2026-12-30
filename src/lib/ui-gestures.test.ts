import assert from "node:assert/strict";
import test from "node:test";
import { compactContextVisibilityAfterScroll, dayArrowVisibilityForSwipe, shouldDismissNotificationSwipe } from "./ui-gestures.ts";

test("el selector muestra flechas al deslizar hacia abajo y las oculta al subir", () => {
  assert.equal(dayArrowVisibilityForSwipe(2, 40), true);
  assert.equal(dayArrowVisibilityForSwipe(-2, -40), false);
});

test("el selector ignora toques cortos y gestos predominantemente horizontales", () => {
  assert.equal(dayArrowVisibilityForSwipe(0, 20), null);
  assert.equal(dayArrowVisibilityForSwipe(35, 25), null);
  assert.equal(dayArrowVisibilityForSwipe(Number.NaN, 40), null);
});

test("el descarte de una notificación funciona hacia izquierda y derecha", () => {
  assert.equal(shouldDismissNotificationSwipe(-100, 320), true);
  assert.equal(shouldDismissNotificationSwipe(100, 320), true);
  assert.equal(shouldDismissNotificationSwipe(60, 320), false);
});

test("el descarte rechaza tamaños inválidos y valores no numéricos", () => {
  assert.equal(shouldDismissNotificationSwipe(100, 0), false);
  assert.equal(shouldDismissNotificationSwipe(Number.NaN, 320), false);
  assert.equal(shouldDismissNotificationSwipe(100, Number.POSITIVE_INFINITY), false);
});

test("la barra compacta persiste entre pedidos hasta volver a la zona de filtros", () => {
  const shownWhileReturning = compactContextVisibilityAfterScroll(false, true, false, 420);
  assert.equal(shownWhileReturning, true);
  assert.equal(compactContextVisibilityAfterScroll(shownWhileReturning, false, false, 460), true);
  assert.equal(compactContextVisibilityAfterScroll(shownWhileReturning, true, false, 320), true);
  assert.equal(compactContextVisibilityAfterScroll(shownWhileReturning, false, true, 150), false);
  assert.equal(compactContextVisibilityAfterScroll(shownWhileReturning, true, false, 0), false);
});
