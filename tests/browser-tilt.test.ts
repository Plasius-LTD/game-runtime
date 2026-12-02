import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserGameTilt } from "../src/browser.js";
import { dispatch, Surface } from "./browser-fixtures.js";

const make = (permission: (() => Promise<string>) | null = () => Promise.resolve("granted")) => {
  const surface = new Surface(), doc = surface.ownerDocument, win = doc.defaultView;
  const orientation = Object.assign(new EventTarget(), { angle: 0 });
  Object.assign(win, { isSecureContext: true, DeviceOrientationEvent: permission ? { requestPermission: permission } : {}, screen: { orientation }, performance });
  const tilt = createBrowserGameTilt(surface as unknown as HTMLElement);
  const read = (alpha: unknown = 0, beta: unknown = 0, gamma: unknown = 0, timeStamp = performance.now()) => dispatch(win, "deviceorientation", { alpha, beta, gamma, timeStamp });
  return { tilt, surface, doc, win, orientation, read };
};
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("optional calibrated tilt", () => {
  it("requires a live browser context", () => {
    const surface = new Surface(); Object.defineProperty(surface.ownerDocument, "defaultView", { value: null });
    expect(() => createBrowserGameTilt(surface as unknown as HTMLElement)).toThrow("browser-unavailable");
  });
  it("does not request permission or read sensors until explicitly enabled, then requires centring", async () => {
    const permission = vi.fn(async () => "granted"); const { tilt, read } = make(permission);
    read(); expect(tilt.state).toBe("disabled"); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false); expect(permission).not.toHaveBeenCalled();
    const result = tilt.enable(); expect(permission).toHaveBeenCalledTimes(1); expect(permission.mock.calls[0]).toEqual([]);
    expect(await result).toBe("granted"); expect(tilt.state).toBe("calibrating"); read(0, 40, 5); expect(tilt.sample()).toBeNull();
    expect(tilt.calibrate()).toBe(true); expect(tilt.state).toBe("ready"); expect(tilt.sample()).toEqual({ x: 0, y: 0, rotation: 0 });
    expect(await tilt.enable()).toBe("granted"); expect(permission).toHaveBeenCalledTimes(1);
  });
  it.each(["denied", "unexpected", "throw", "reject"])("falls back without leaking or retrying permission failure %s", async result => {
    const permission = vi.fn(() => { if (result === "throw") throw new Error("private details"); return result === "reject" ? Promise.reject(new Error("private details")) : Promise.resolve(result); });
    const { tilt, read } = make(permission); expect(await tilt.enable()).toBe(result === "denied" ? "denied" : "unavailable");
    read(); expect(tilt.sample()).toBeNull(); expect(permission).toHaveBeenCalledTimes(1);
  });
  it.each(["insecure", "missing-api"])("does not prompt when %s", async reason => {
    const permission = vi.fn(async () => "granted"); const { tilt, win } = make(permission);
    Object.assign(win, reason === "insecure" ? { isSecureContext: false } : { DeviceOrientationEvent: undefined });
    expect(await tilt.enable()).toBe("unavailable"); expect(permission).not.toHaveBeenCalled();
  });
  it("supports browsers without an explicit permission method", async () => {
    const { tilt, read } = make(null); expect(await tilt.enable()).toBe("granted"); read(); expect(tilt.calibrate()).toBe(true);
  });
  it("deduplicates a pending request and times out without admitting its late result", async () => {
    let allow!: (value: string) => void; const permission = vi.fn(() => new Promise<string>(r => { allow = r; }));
    const { tilt, read } = make(permission); const first = tilt.enable(), second = tilt.enable();
    expect(first).toBe(second); expect(tilt.state).toBe("requesting"); await vi.advanceTimersByTimeAsync(30000);
    expect(await first).toBe("unavailable"); allow("granted"); await Promise.resolve(); read(); expect(tilt.calibrate()).toBe(false);
    expect(permission).toHaveBeenCalledTimes(1); expect(vi.getTimerCount()).toBe(0);
  });
  it.each(["disable", "dispose", "blur", "hidden", "pagehide"])("cancels pending permission on %s and ignores a late grant", async reason => {
    let allow!: (v: string) => void; const { tilt, win, doc, read } = make(() => new Promise<string>(r => { allow = r; })); const result = tilt.enable();
    if (reason === "disable" || reason === "dispose") tilt[reason]();
    else if (reason === "hidden") { doc.hidden = true; dispatch(doc, "visibilitychange"); }
    else dispatch(win, reason);
    expect(await result).toBe("cancelled"); allow("granted"); await Promise.resolve(); read(); expect(tilt.sample()).toBeNull(); expect(vi.getTimerCount()).toBe(0);
  });
  it("maps neutral zone, bounded tilt and in-plane rotation without Euler wrap jumps", async () => {
    const { tilt, read } = make(); await tilt.enable(); read(359); tilt.calibrate(); read(1, 2, 2);
    expect(tilt.sample()).toEqual({ x: 0, y: 0, rotation: 0 });
    read(359, 0, 14); expect(tilt.sample()?.x).toBeCloseTo(.5); read(359, 0, -50); expect(tilt.sample()?.x).toBe(-1);
    read(359, 50, 0); expect(tilt.sample()?.y).toBe(-1); read(359, -50, 0); expect(tilt.sample()?.y).toBe(1);
    read(13); expect(tilt.sample()?.rotation).toBeCloseTo(.5); read(340); expect(tilt.sample()?.rotation).toBeCloseTo(-16 / 22);
    const sample = tilt.sample()!; sample.x = 99; expect(tilt.sample()?.x).toBe(0);
  });
  it("calibrates a comfortable upright pose across the beta/gamma representation boundary", async () => {
    const { tilt, read } = make(); await tilt.enable(); read(40, 89, 0); expect(tilt.calibrate()).toBe(true);
    read(40, 103, 0); expect(tilt.sample()?.y).toBeCloseTo(-.5); expect(tilt.sample()?.x).toBeCloseTo(0);
  });
  it.each([[0, .5, 0], [90, 0, -.5], [180, -.5, 0], [270, 0, .5]])("compensates screen angle %s", async (angle, x, y) => {
    const { tilt, read, orientation } = make(); orientation.angle = angle!; await tilt.enable(); read(); tilt.calibrate(); read(0, 0, 14);
    expect(tilt.sample()?.x).toBeCloseTo(x!); expect(tilt.sample()?.y).toBeCloseTo(y!);
  });
  it("clears centring on screen rotation, including legacy orientationchange", async () => {
    const { tilt, read, orientation, win } = make(); await tilt.enable(); read(); tilt.calibrate();
    orientation.angle = 90; dispatch(orientation, "change"); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false);
    read(); tilt.calibrate(); dispatch(win, "orientationchange"); expect(tilt.sample()).toBeNull();
  });
  it("detects a silent rotation before sampling or accepting a new reading", async () => {
    const { tilt, read, orientation } = make(); await tilt.enable(); read(); tilt.calibrate();
    orientation.angle = 90; expect(tilt.sample()).toBeNull(); read(); tilt.calibrate();
    orientation.angle = 180; read(); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(true);
    orientation.angle = 12; read(); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false);
  });
  it.each([undefined, -90])("uses legacy orientation %s when the Screen Orientation API is unavailable", async orientation => {
    const { tilt: previous, surface, win } = make(); previous.dispose(); Object.assign(win, { screen: undefined, orientation });
    const tilt = createBrowserGameTilt(surface as unknown as HTMLElement); await tilt.enable();
    dispatch(win, "deviceorientation", { alpha: 0, beta: 0, gamma: 0, timeStamp: performance.now() }); tilt.calibrate();
    dispatch(win, "deviceorientation", { alpha: 0, beta: 0, gamma: 14, timeStamp: performance.now() });
    expect(tilt.sample()?.x).toBeCloseTo(orientation === undefined ? .5 : 0);
    expect(tilt.sample()?.y).toBeCloseTo(orientation === undefined ? 0 : .5); tilt.dispose();
  });
  it("ignores sensor events while hidden even before visibility notification", async () => {
    const { tilt, read, doc } = make(); await tilt.enable(); read(); tilt.calibrate(); doc.hidden = true; read(0, 0, 14);
    expect(tilt.sample()).toBeNull(); expect(await tilt.enable()).toBe("cancelled"); doc.hidden = false; dispatch(doc, "visibilitychange");
    expect(tilt.calibrate()).toBe(false); read(); expect(tilt.calibrate()).toBe(false);
    await tilt.enable(); read(); expect(tilt.calibrate()).toBe(true);
  });
  it("retains a stationary pose without assuming sensors send a heartbeat", async () => {
    const { tilt, read } = make(); await tilt.enable(); read(); tilt.calibrate(); read(0, 0, 14); await vi.advanceTimersByTimeAsync(60000);
    expect(tilt.sample()?.x).toBeCloseTo(.5); expect(tilt.calibrate()).toBe(true); expect(tilt.sample()).toEqual({ x: 0, y: 0, rotation: 0 });
  });
  it.each(["late", "future", "backward", "previous-session", "invalid"])("rejects %s readings rather than steering from stale events", async reason => {
    const { tilt, read } = make(); await vi.advanceTimersByTimeAsync(1000); await tilt.enable(); read(); tilt.calibrate();
    await vi.advanceTimersByTimeAsync(600); read(0, 0, 2); const now = performance.now();
    const timestamp = reason === "late" ? now - 501 : reason === "future" ? now + 1 : reason === "backward" ? now - 1 : reason === "previous-session" ? 999 : NaN;
    read(0, 0, 14, timestamp); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false);
  });
  it.each([[null, 0, 0], [NaN, 0, 0], [360, 0, 0], [0, 180, 0], [0, -181, 0], [0, 0, 91], [0, 0, "3"]])("rejects invalid reading %j", async (a, b, c) => {
    const { tilt, read } = make(); await tilt.enable(); read(); tilt.calibrate(); read(a, b, c); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false);
  });
  it.each(["disable", "dispose", "blur", "hidden", "pagehide"])("clears a live sensor on %s until explicitly enabled and centred", async reason => {
    const { tilt, read, win, doc } = make(); await tilt.enable(); read(); tilt.calibrate();
    if (reason === "disable" || reason === "dispose") tilt[reason]();
    else if (reason === "hidden") { doc.hidden = true; dispatch(doc, "visibilitychange"); }
    else dispatch(win, reason);
    read(0, 0, 14); expect(tilt.sample()).toBeNull(); expect(tilt.calibrate()).toBe(false);
    if (reason === "dispose") { tilt.dispose(); expect(await tilt.enable()).toBe("cancelled"); expect(tilt.state).toBe("disposed"); }
  });
  it("removes every listener it owns", async () => {
    const { surface, doc, win } = make();
    const targets = [win, doc, (win as any).screen.orientation];
    const spies = targets.map(t => [vi.spyOn(t, "addEventListener"), vi.spyOn(t, "removeEventListener")]);
    const tilt = createBrowserGameTilt(surface as unknown as HTMLElement); await tilt.enable(); tilt.dispose();
    for (const [add, remove] of spies) expect(remove!.mock.calls).toEqual(expect.arrayContaining(add!.mock.calls));
    expect(vi.getTimerCount()).toBe(0);
  });
  it("rejects a retained sensor callback after disable", async () => {
    const { tilt, win } = make(); const attach = vi.spyOn(win, "addEventListener"); await tilt.enable();
    const callback = attach.mock.calls.find(([name]) => name === "deviceorientation")![1] as EventListener;
    tilt.disable(); const value = new Event("deviceorientation");
    Object.assign(value, { alpha: 0, beta: 0, gamma: 14 }); callback(value);
    expect(tilt.sample()).toBeNull(); expect(tilt.state).toBe("disabled");
  });
});
