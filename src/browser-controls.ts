/** Generic intentions; each game maps these to its own tick input and axes. */
export interface BrowserControlSample {
  pointer: { x: number; y: number } | null;
  direction: { x: number; y: number };
  buttons: number;
  /** Present only when gestures are enabled; consumed once per sample. */
  gesture?: BrowserGestureSample;
}
/** Semantic gestures; the game decides their context-sensitive meaning. */
export interface BrowserGestureSample {
  tap: boolean;
  swipe: "left" | "right" | "up" | "down" | null;
}
/** Additive controls; omitted options preserve the legacy sample shape. */
export interface BrowserControlOptions { gestures?: boolean }
const clamp = (value: number) => Math.max(-1, Math.min(1, value));
const keys = new Set(["ArrowLeft", "KeyA", "ArrowRight", "KeyD", "ArrowUp", "KeyW", "ArrowDown", "KeyS", "Space"]);

/** Bind one focusable aiming surface. Hosts supply labelled semantic buttons and touch-action. */
export function createBrowserGameControls(surface: HTMLElement, options: BrowserControlOptions = {}) {
  const doc = surface.ownerDocument;
  const win = doc.defaultView;
  if (!win) throw new Error("browser-unavailable");
  let disposed = false;
  let pointerId: number | null = null;
  let position: BrowserControlSample["pointer"] = null;
  let pulses = 0;
  let nudge = { x: 0, y: 0 };
  const gestures = options.gestures === true;
  let origin: { x: number; y: number; started: number; latest: number; distance: number } | null = null;
  let endpoint: BrowserControlSample["pointer"] = null;
  let gesture: BrowserGestureSample = { tap: false, swipe: null };
  const held = new Set<string>();
  const listeners: (() => void)[] = [];
  const on = (target: EventTarget, name: string, listener: EventListener) => {
    target.addEventListener(name, listener);
    listeners.push(() => target.removeEventListener(name, listener));
  };
  const release = () => {
    const id = pointerId; pointerId = null; position = null; origin = null;
    if (id !== null) {
      // Capture may already be gone after cancellation or element removal.
      try { if (surface.hasPointerCapture(id)) surface.releasePointerCapture(id); } catch { /* cleared locally */ }
    }
  };
  const cancelPointer = () => { release(); endpoint = null; gesture = { tap: false, swipe: null }; };
  const clear = () => { cancelPointer(); held.clear(); pulses = 0; nudge = { x: 0, y: 0 }; };
  const validTime = (time: number) => Number.isFinite(time) && time >= 0;
  const track = (event: PointerEvent) => {
    if (!gestures) return true;
    if (!origin || !validTime(event.timeStamp) || event.timeStamp < origin.latest) return false;
    origin.latest = event.timeStamp;
    origin.distance = Math.max(origin.distance, Math.hypot(event.clientX - origin.x, event.clientY - origin.y));
    return true;
  };
  const readPosition = (event: PointerEvent): BrowserControlSample["pointer"] => {
    const rect = surface.getBoundingClientRect();
    if (![event.clientX, event.clientY, rect.left, rect.top, rect.width, rect.height].every(Number.isFinite)
      || rect.width <= 0 || rect.height <= 0) return null;
    return { x: clamp((event.clientX - rect.left) / rect.width * 2 - 1), y: clamp(1 - (event.clientY - rect.top) / rect.height * 2) };
  };
  on(surface, "pointerdown", (raw) => {
    const event = raw as PointerEvent;
    if (disposed || doc.hidden || event.defaultPrevented || event.target !== surface || pointerId !== null
      || event.button !== 0 || !event.isPrimary || !Number.isSafeInteger(event.pointerId)) return;
    const next = readPosition(event);
    if (!next || (gestures && !validTime(event.timeStamp))) return;
    try { surface.setPointerCapture(event.pointerId); } catch { return; }
    pointerId = event.pointerId; position = next;
    if (gestures) origin = { x: event.clientX, y: event.clientY, started: event.timeStamp, latest: event.timeStamp, distance: 0 };
    surface.focus({ preventScroll: true }); event.preventDefault();
  });
  on(surface, "pointermove", (raw) => {
    const event = raw as PointerEvent;
    if (event.pointerId !== pointerId) return;
    const next = readPosition(event);
    if (!next || doc.hidden || !track(event)) { cancelPointer(); return; }
    position = next; event.preventDefault();
  });
  on(surface, "pointerup", raw => {
    const event = raw as PointerEvent;
    if (event.pointerId !== pointerId) return;
    if (gestures) {
      const next = readPosition(event);
      if (!next || doc.hidden || !track(event)) { cancelPointer(); return; }
      const start = origin!;
      const duration = event.timeStamp - start.started;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (duration <= 350 && start.distance <= 12) gesture.tap = true;
      else if (duration <= 650 && Math.hypot(dx, dy) >= 32) {
        gesture.swipe = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? "left" : "right") : (dy < 0 ? "up" : "down");
      }
      endpoint = next;
    }
    release();
  });
  for (const name of ["pointercancel", "lostpointercapture"]) {
    on(surface, name, (raw) => { if ((raw as PointerEvent).pointerId === pointerId) cancelPointer(); });
  }
  on(surface, "keydown", (raw) => {
    const event = raw as KeyboardEvent;
    if (disposed || doc.hidden || event.target !== surface || doc.activeElement !== surface || event.defaultPrevented
      || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || !keys.has(event.code)) return;
    if (event.code === "Space" && !event.repeat && !held.has(event.code)) pulses |= 1;
    held.add(event.code); event.preventDefault();
  });
  on(win, "keyup", (raw) => { held.delete((raw as KeyboardEvent).code); });
  on(surface, "focusout", clear);
  on(win, "blur", clear);
  on(win, "pagehide", clear);
  on(doc, "visibilitychange", () => { if (doc.hidden) clear(); });
  const down = (first: string, second: string) => Number(held.has(first) || held.has(second));
  return {
    /** Consume coalesced semantic activations once per simulation tick; held input remains sampled. */
    sample(): BrowserControlSample {
      if (doc.hidden) clear();
      const target = position ?? endpoint;
      const sample: BrowserControlSample = { pointer: target ? { ...target } : null,
        direction: { x: clamp(down("ArrowRight", "KeyD") - down("ArrowLeft", "KeyA") + nudge.x),
          y: clamp(down("ArrowUp", "KeyW") - down("ArrowDown", "KeyS") + nudge.y) },
        buttons: Number(held.has("Space")) | pulses };
      if (gestures) sample.gesture = { ...gesture };
      endpoint = null; gesture = { tap: false, swipe: null };
      pulses = 0; nudge = { x: 0, y: 0 };
      return sample;
    },
    /** Semantic button click, including keyboard/switch activation. No unbounded event queue. */
    pulse(buttons: number) {
      if (!Number.isSafeInteger(buttons) || buttons < 1 || buttons > 65535) throw new RangeError("invalid-buttons");
      if (!disposed && !doc.hidden) pulses |= buttons;
    },
    /** One-tick alternative to dragging; each axis is -1, 0 or 1. */
    nudge(x: number, y: number) {
      if (![x, y].every((value) => Number.isInteger(value) && Math.abs(value) <= 1)) throw new RangeError("invalid-direction");
      if (!disposed && !doc.hidden) nudge = { x, y };
    },
    clear,
    dispose() {
      if (disposed) return;
      disposed = true; clear();
      for (const remove of listeners) remove();
      listeners.length = 0;
    },
  };
}
