/** Normalized relative tilt and in-plane rotation. Hosts give direct touch priority. */
export interface BrowserTiltSample { x: number; y: number; rotation: number }
/** No sensor data is available to the caller before explicit enable and calibration. */
export type BrowserTiltState = "disabled" | "requesting" | "calibrating" | "ready" | "denied" | "unavailable" | "disposed";
/** A cancelled request can never enable a later session. */
export type BrowserTiltPermission = "granted" | "denied" | "unavailable" | "cancelled";
type Matrix = [number, number, number, number, number, number, number, number, number];
const radians = Math.PI / 180;
// W3C Device Orientation Z-X'-Y'' rotation. Relative matrices avoid Euler wraparound.
const matrix = (alpha: number, beta: number, gamma: number): Matrix => {
  const a = alpha * radians, b = beta * radians, g = gamma * radians;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  return [ca * cg - sa * sb * sg, -sa * cb, ca * sg + sa * sb * cg,
    sa * cg + ca * sb * sg, ca * cb, sa * sg - ca * sb * cg,
    -cb * sg, sb, cb * cg];
};
const scaled = (angle: number) => {
  const magnitude = Math.max(0, Math.abs(angle) / radians - 3);
  return magnitude === 0 ? 0 : Math.sign(angle) * Math.min(1, magnitude / 22);
};

/** Opt-in local sensor adapter. Call enable from a user gesture, then calibrate at a comfortable pose. */
export function createBrowserGameTilt(surface: HTMLElement) {
  const doc = surface.ownerDocument, win = doc.defaultView;
  if (!win) throw new Error("browser-unavailable");
  const browser = win as unknown as {
    isSecureContext?: boolean;
    DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
    orientation?: number;
  };
  const screenOrientation = win.screen?.orientation;
  let state: BrowserTiltState = "disabled", disposed = false, enabled = false;
  let enabledAt = 0;
  let latest: { pose: Matrix; time: number; angle: number } | null = null;
  let centre: { pose: Matrix; angle: number } | null = null;
  let pending: Promise<BrowserTiltPermission> | null = null;
  let cancelPending: (() => void) | null = null;
  const removers: (() => void)[] = [];
  const on = (target: EventTarget, name: string, handler: EventListener) => {
    target.addEventListener(name, handler); removers.push(() => target.removeEventListener(name, handler));
  };
  const angle = () => {
    const value = screenOrientation?.angle ?? browser.orientation ?? 0;
    return Number.isFinite(value) && value % 90 === 0 ? ((value % 360) + 360) % 360 : null;
  };
  const reset = () => { latest = null; centre = null; if (enabled) state = "calibrating"; };
  const now = () => win.performance.now();
  const fresh = () => {
    if (doc.hidden) { disable(); return false; }
    if (!enabled || !latest || angle() !== latest.angle) {
      reset(); return false;
    }
    return true;
  };
  const reading: EventListener = raw => {
    if (doc.hidden) { disable(); return; }
    if (!enabled) return;
    const { alpha, beta, gamma } = raw as DeviceOrientationEvent;
    const rotation = angle();
    const timestamp = raw.timeStamp, receivedAt = now();
    if (!Number.isFinite(timestamp) || timestamp < enabledAt || timestamp > receivedAt || receivedAt - timestamp > 500
      || (latest !== null && timestamp < latest.time)
      || typeof alpha !== "number" || !Number.isFinite(alpha) || alpha < 0 || alpha >= 360
      || typeof beta !== "number" || !Number.isFinite(beta) || beta < -180 || beta >= 180
      || typeof gamma !== "number" || !Number.isFinite(gamma) || gamma < -90 || gamma >= 90 || rotation === null) { reset(); return; }
    if (latest && latest.angle !== rotation) reset();
    latest = { pose: matrix(alpha, beta, gamma), time: timestamp, angle: rotation };
  };
  const disable = () => {
    enabled = false; win.removeEventListener("deviceorientation", reading);
    cancelPending?.(); reset(); state = disposed ? "disposed" : "disabled";
  };
  on(win, "blur", disable);
  on(win, "pagehide", disable);
  on(doc, "visibilitychange", () => { if (doc.hidden) disable(); });
  on(win, "orientationchange", reset);
  if (screenOrientation) on(screenOrientation, "change", reset);
  return {
    /** Inspect only control readiness; raw sensor values are never exposed. */
    get state(): BrowserTiltState { if (enabled) fresh(); return state; },
    /** No automatic prompts or retries. Concurrent callers share one bounded request. */
    enable(): Promise<BrowserTiltPermission> {
      if (disposed || doc.hidden) return Promise.resolve("cancelled");
      if (pending) return pending;
      if (enabled) return Promise.resolve("granted");
      const api = browser.DeviceOrientationEvent;
      if (browser.isSecureContext !== true || !api) { state = "unavailable"; return Promise.resolve("unavailable"); }
      state = "requesting";
      let resolve!: (result: BrowserTiltPermission) => void;
      const promise = new Promise<BrowserTiltPermission>(done => { resolve = done; });
      pending = promise;
      let settled = false;
      const finish = (result: BrowserTiltPermission) => {
        if (settled) return;
        settled = true; clearTimeout(timer); pending = null; cancelPending = null;
        if (disposed || doc.hidden) result = "cancelled";
        if (result === "granted") {
          enabledAt = now(); enabled = true; state = "calibrating"; win.addEventListener("deviceorientation", reading);
        } else state = disposed ? "disposed" : result === "cancelled" ? "disabled" : result;
        resolve(result);
      };
      const timer = setTimeout(() => finish("unavailable"), 30000);
      cancelPending = () => finish("cancelled");
      // Invoke synchronously so Safari receives the originating user activation.
      try {
        const result = api.requestPermission ? api.requestPermission() : Promise.resolve("granted");
        void Promise.resolve(result).then(value => finish(value === "granted" || value === "denied" ? value : "unavailable"), () => finish("unavailable"));
      } catch { finish("unavailable"); }
      return promise;
    },
    /** Capture the latest valid pose as neutral. Change-triggered sensors need no heartbeat. */
    calibrate() {
      if (!fresh()) return false;
      centre = { pose: [...latest!.pose], angle: latest!.angle }; state = "ready"; return true;
    },
    /** Sample current normalized intentions; invalid or uncentred sensors yield null. */
    sample(): BrowserTiltSample | null {
      if (!fresh() || !centre) return null;
      const base = centre.pose, current = latest!.pose;
      const relative = (row: number, column: number) => base[row]! * current[column]! + base[3 + row]! * current[3 + column]! + base[6 + row]! * current[6 + column]!;
      const x = Math.atan2(relative(0, 2), relative(2, 2));
      const y = Math.atan2(relative(1, 2), relative(2, 2));
      const turn = centre.angle * radians;
      return { x: scaled(x * Math.cos(turn) + y * Math.sin(turn)), y: scaled(-x * Math.sin(turn) + y * Math.cos(turn)),
        rotation: scaled(Math.atan2(relative(1, 0), relative(0, 0))) };
    },
    disable,
    /** Cancel requests, stop sensing and remove every listener owned by this adapter. */
    dispose() { if (disposed) return; disposed = true; disable(); for (const remove of removers) remove(); removers.length = 0; },
  };
}
