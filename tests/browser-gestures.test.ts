import { describe, expect, it, vi } from "vitest";
import { createBrowserGameControls } from "../src/browser.js";
import { dispatch, pointer, Surface } from "./browser-fixtures.js";

const make = () => {
  const surface = new Surface();
  const controls = createBrowserGameControls(surface as unknown as HTMLElement, { gestures: true });
  const point = (type: string, x = 60, y = 45, timeStamp = 100, extra = {}) =>
    dispatch(surface, type, { ...pointer(1, x, y), timeStamp, ...extra });
  return { surface, controls, point, doc: surface.ownerDocument, win: surface.ownerDocument.defaultView };
};
const empty = { tap: false, swipe: null };

describe("native gestures", () => {
  it.each(["touch", "pen", "mouse"])("retains a quick %s tap and its direct target exactly once without key events", pointerType => {
    const { surface, controls, point } = make();
    const key = vi.fn(); surface.addEventListener("keydown", key);
    point("pointerdown", 60, 45, 100, { pointerType }); point("pointerup", 60, 45, 150);
    expect(controls.sample()).toEqual({ pointer: { x: -.5, y: .5 }, direction: { x: 0, y: 0 }, buttons: 0, gesture: { tap: true, swipe: null } });
    expect(controls.sample()).toEqual({ pointer: null, direction: { x: 0, y: 0 }, buttons: 0, gesture: empty });
    expect(key).not.toHaveBeenCalled(); expect(surface.captured.size).toBe(0);
  });
  it.each([[10, 45, "left"], [160, 45, "right"], [60, 0, "up"], [60, 100, "down"]] as const)("reports a %s/%s swipe as %s without simulating a direction key", (x, y, swipe) => {
    const { controls, point } = make(); point("pointerdown"); point("pointermove", x, y, 130); point("pointerup", x, y, 170);
    expect(controls.sample()).toMatchObject({ direction: { x: 0, y: 0 }, buttons: 0, gesture: { tap: false, swipe } });
    expect(controls.sample().gesture).toEqual(empty);
  });
  it("provides continuous direct press/drag targets and clamps a completed target", () => {
    const { controls, point } = make(); point("pointerdown"); expect(controls.sample().pointer).toEqual({ x: -.5, y: .5 });
    point("pointermove", 1000, -100, 150); expect(controls.sample().pointer).toEqual({ x: 1, y: 1 });
    point("pointerup", 1000, -100, 200); expect(controls.sample().pointer).toEqual({ x: 1, y: 1 });
    expect(controls.sample().pointer).toBeNull();
  });
  it("does not turn a hold, small drag or returning drag into a tap", () => {
    for (const path of [[[60, 45, 600]], [[80, 45, 130]], [[140, 45, 130], [60, 45, 150]]]) {
      const { controls, point } = make(); point("pointerdown");
      for (const [x, y, t] of path) point("pointermove", x, y, t);
      const [x, y, t] = path.at(-1)!; point("pointerup", x, y, t! + 1);
      expect(controls.sample().gesture).toEqual(empty); controls.dispose();
    }
  });
  it("coalesces completed gestures and preserves an active pointer over an older endpoint", () => {
    const { controls, point } = make();
    for (let i = 0; i < 100; i++) { point("pointerdown"); point("pointerup", 60, 45, 150); }
    point("pointerdown", 110, 70, 200);
    const sample = controls.sample(); expect(sample.pointer).toEqual({ x: 0, y: 0 }); expect(sample.gesture?.tap).toBe(true);
    sample.gesture!.tap = false; expect(controls.sample().gesture).toEqual(empty);
  });
  it.each(["pointercancel", "lostpointercapture", "blur", "focusout", "hidden", "pagehide", "clear", "dispose"])("drops both held and queued gestures on %s", reason => {
    const { controls, point, surface, doc, win } = make();
    point("pointerdown"); point("pointerup", 60, 45, 150); point("pointerdown", 80, 45, 200);
    if (reason === "clear" || reason === "dispose") controls[reason]();
    else if (reason === "hidden") { doc.hidden = true; dispatch(doc, "visibilitychange"); }
    else if (["blur", "pagehide"].includes(reason)) dispatch(win, reason);
    else dispatch(surface, reason, pointer());
    expect(controls.sample()).toMatchObject({ pointer: null, gesture: empty });
    expect(surface.captured.size).toBe(0);
  });
  it("excludes a second pointer's movement, completion and cancellation", () => {
    const { controls, point, surface } = make(); point("pointerdown");
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) dispatch(surface, type, { ...pointer(2, 210, 120), timeStamp: 130 });
    expect(controls.sample().pointer).toEqual({ x: -.5, y: .5 }); point("pointerup", 60, 45, 150);
    expect(controls.sample().gesture?.tap).toBe(true);
  });
  it.each([NaN, Infinity, -1, 99])("rejects invalid or backwards completion time %s", timeStamp => {
    const { controls, point } = make(); point("pointerdown"); point("pointerup", 60, 45, timeStamp);
    expect(controls.sample()).toMatchObject({ pointer: null, gesture: empty });
  });
  it("rejects invalid starts, invalid endpoints, backwards moves and stale swipes", () => {
    const { controls, point } = make(); point("pointerdown", 60, 45, NaN); expect(controls.sample().pointer).toBeNull();
    point("pointerdown"); point("pointerup", NaN, 45, 130); expect(controls.sample().gesture).toEqual(empty);
    point("pointerdown"); point("pointermove", 80, 45, 90); point("pointerup", 60, 45, 150); expect(controls.sample().gesture).toEqual(empty);
    point("pointerdown"); point("pointerup", 140, 45, 900); expect(controls.sample().gesture).toEqual(empty);
  });
});
