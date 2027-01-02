/**
 * Ciclos de cambio de estado por swipe lateral corto (punto 5).
 *
 * Derecha (palet): Azul incompleto -> Verde separado -> Rosa completo ->
 * reinicia al color que tenia la fila antes del primer swipe a derecha.
 * Izquierda: Etiquetado (persiste) -> Naranja primer control -> Celeste
 * segundo control -> reinicio total (quita etiquetado y vuelve al color
 * que tenia justo antes de pintarse de naranja).
 *
 * La "memoria" por fila guarda el color base de cada ciclo. Es solo de
 * sesion: al recargar, la base es el color actual de la hoja.
 */
export type SwipeState = { color: string | null; tagged: boolean };
export type SwipeMemory = {
  /** Color previo al primer swipe a derecha de la secuencia actual. */
  rightBase?: string | null;
  /** Color previo a pintarse de naranja (paso 2 de izquierda). */
  preOrangeColor?: string | null;
  /** Si el ciclo de derecha esta activo (ya hubo al menos un swipe). */
  rightActive?: boolean;
  /** Si el ciclo de izquierda esta activo (ya hubo al menos un swipe). */
  leftActive?: boolean;
};

export type SwipeResult = { state: SwipeState; memory: SwipeMemory; changed: boolean };

const RIGHT_CYCLE = ["incompleto", "separado", "completo"] as const;

/**
 * Aplica un swipe. Devuelve el nuevo estado y la memoria actualizada.
 * Sobre un pedido cancelado el swipe no actua (eso se maneja en el modal).
 */
export function applySwipe(
  current: SwipeState,
  direction: "left" | "right",
  memory: SwipeMemory,
): SwipeResult {
  if (current.color === "cancelado") return { state: current, memory, changed: false };

  // Autocorrección de la memoria de sesión: si el color actual ya no está
  // donde el ciclo cree que debería estar (recarga a mitad de secuencia,
  // cambio hecho desde el modal u otro usuario), la memoria vieja deja el
  // swipe "atascado" (reinicia al mismo color o no cambia). En ese caso se
  // descarta la memoria del lado que se está deslizando y se arranca de
  // nuevo desde el color visible.
  if (direction === "right" && memory.rightActive) {
    const inCycle = (RIGHT_CYCLE as readonly string[]).includes(current.color ?? "");
    if (!inCycle) {
      const mem: SwipeMemory = { ...memory, rightActive: true, rightBase: current.color };
      return { state: { color: "incompleto", tagged: current.tagged }, memory: mem, changed: true };
    }
  }
  if (direction === "left" && memory.leftActive) {
    const consistent = (current.color === "control1" || current.color === "control2" || current.tagged === true);
    if (!consistent) {
      const mem: SwipeMemory = { ...memory, leftActive: true, preOrangeColor: undefined };
      return { state: { color: current.color, tagged: true }, memory: mem, changed: true };
    }
  }

  if (direction === "right") {
    if (!memory.rightActive) {
      const mem: SwipeMemory = { ...memory, rightActive: true, rightBase: current.color };
      return { state: { color: "incompleto", tagged: current.tagged }, memory: mem, changed: true };
    }
    const idx = RIGHT_CYCLE.indexOf((current.color ?? "") as (typeof RIGHT_CYCLE)[number]);
    if (idx === 0) return { state: { color: "separado", tagged: current.tagged }, memory, changed: true };
    if (idx === 1) return { state: { color: "completo", tagged: current.tagged }, memory, changed: true };
    if (idx === 2) {
      const mem: SwipeMemory = { ...memory, rightActive: false, rightBase: undefined };
      return { state: { color: memory.rightBase ?? null, tagged: current.tagged }, memory: mem, changed: true };
    }
    // Color fuera del ciclo (p. ej. control1 puesto por otro camino):
    // reiniciar la secuencia desde azul, conservando la base original.
    return { state: { color: "incompleto", tagged: current.tagged }, memory, changed: true };
  }

  // Izquierda
  if (!memory.leftActive) {
    const mem: SwipeMemory = { ...memory, leftActive: true };
    return { state: { color: current.color, tagged: true }, memory: mem, changed: current.tagged !== true };
  }
  if (current.tagged && current.color !== "control1" && current.color !== "control2") {
    const mem: SwipeMemory = { ...memory, preOrangeColor: current.color };
    return { state: { color: "control1", tagged: true }, memory: mem, changed: true };
  }
  if (current.color === "control1") {
    return { state: { color: "control2", tagged: true }, memory, changed: true };
  }
  if (current.color === "control2") {
    const mem: SwipeMemory = { ...memory, leftActive: false, preOrangeColor: undefined };
    return { state: { color: memory.preOrangeColor ?? null, tagged: false }, memory: mem, changed: true };
  }
  return { state: current, memory, changed: false };
}

/** Umbral de desplazamiento horizontal para considerar que hubo swipe. */
export const SWIPE_MIN_DISTANCE = 48;
/** Tope visual del arrastre (la card no se mueve mas que esto). */
export const SWIPE_MAX_OFFSET = 56;

/**
 * Clasifica el gesto al soltar: "right"/"left" solo si el desplazamiento
 * es horizontal dominante y alcanza el umbral corto. Si predomina lo
 * vertical, devuelve null para no interferir con el scroll.
 */
export function classifySwipe(deltaX: number, deltaY: number): "left" | "right" | null {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return null;
  if (Math.abs(deltaX) < SWIPE_MIN_DISTANCE) return null;
  if (Math.abs(deltaX) < Math.abs(deltaY) * 1.5) return null;
  return deltaX > 0 ? "right" : "left";
}

/** Offset visual con tope corto (la card se frena y rebota al soltar). */
export function swipeOffset(deltaX: number): number {
  if (!Number.isFinite(deltaX)) return 0;
  return Math.max(-SWIPE_MAX_OFFSET, Math.min(SWIPE_MAX_OFFSET, deltaX));
}
