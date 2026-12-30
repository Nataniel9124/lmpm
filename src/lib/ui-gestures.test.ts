import assert from "node:assert/strict";
import test from "node:test";
import { dayArrowVisibilityForSwipe, shouldDismissNotificationSwipe } from "./ui-gestures.ts";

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
