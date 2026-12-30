const DAY_GESTURE_MIN_DISTANCE = 24;
const DAY_GESTURE_AXIS_RATIO = 1.2;

/** Devuelve true para gesto hacia abajo, false hacia arriba, o null si no es vertical suficiente. */
export function dayArrowVisibilityForSwipe(deltaX: number, deltaY: number): boolean | null {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return null;
  if (Math.abs(deltaY) < DAY_GESTURE_MIN_DISTANCE) return null;
  if (Math.abs(deltaY) < Math.abs(deltaX) * DAY_GESTURE_AXIS_RATIO) return null;
  return deltaY > 0;
}

/** Descarta si el desplazamiento horizontal alcanza el umbral en cualquiera de las dos direcciones. */
export function shouldDismissNotificationSwipe(deltaX: number, cardWidth: number): boolean {
  if (!Number.isFinite(deltaX) || !Number.isFinite(cardWidth) || cardWidth <= 0) return false;
  const threshold = Math.max(70, cardWidth * 0.28);
  return Math.abs(deltaX) >= threshold;
}

/** Mantiene la barra compacta al navegar por pedidos y la oculta solo al llegar a filtros o al inicio. */
export function compactContextVisibilityAfterScroll(
  currentlyVisible: boolean,
  scrollingUp: boolean,
  filterZoneVisible: boolean,
  scrollY: number,
): boolean {
  if (!Number.isFinite(scrollY) || scrollY <= 0 || filterZoneVisible) return false;
  return currentlyVisible || scrollingUp;
}
