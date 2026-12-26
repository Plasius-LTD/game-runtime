import { afterEach, describe, expect, it, vi } from "vitest";
import { createActorPorts, createActorFoundation } from "../src/actor-foundation.js";

afterEach(() => vi.useRealTimers());
describe("bounded optional actor ports", () => {
  it("rejects overlong intents before schema composition can omit its bound", () => {
    const actor = createActorFoundation({ actorId: "actor", worldId: "world", rulesVersion: "v1", continuityRef: "ref", authority: { providerId: "provider", kind: "npc", epoch: 1 }, embodiments: [{ id: "form", kind: "nonphysical" }], contexts: ["context"], bindings: [{ embodimentId: "form", contextId: "context" }], initialFocus: null, queueLimit: 2 });
    const input = { type: "actorCommand", version: "1.0.0", commandId: "one", actorId: "actor", providerId: "provider", authorityEpoch: 1, focusEpoch: 0, embodimentId: "form", contextId: "context", kind: "direct-action", intent: "x".repeat(129) };
    expect(actor.submit(input)).toEqual({ status: "invalid-command" });
    expect(actor.snapshot().pending).toEqual([]);
    expect(actor.submit({ ...input, intent: "x".repeat(128) }).status).toBe("accepted");
  });
  it("times out uncooperative adapters without freeing their outstanding capacity", async () => {
    vi.useFakeTimers(); const ports = createActorPorts<string>({ timeoutMs: 10, maxActive: 1 });ports.attach("analyst", "one");
    let finish!: (value: string) => void;let signal!: AbortSignal;
    const pending = ports.call("analyst", (_port, cancel) => { signal = cancel;return new Promise<string>((resolve) => { finish = resolve; }); });
    await vi.advanceTimersByTimeAsync(10);
    await expect(pending).resolves.toEqual({ status: "unavailable", reason: "timed-out" });expect(signal.aborted).toBe(true);
    const invoke = vi.fn(() => "not started");await expect(ports.call("analyst", invoke)).resolves.toMatchObject({ reason: "busy" });expect(invoke).not.toHaveBeenCalled();
    finish("late");await vi.advanceTimersByTimeAsync(0);
    await expect(ports.call("analyst", (value) => value)).resolves.toEqual({ status: "available", value: "one" });
  });
  it("cancels detached or replaced work and never publishes its late result", async () => {
    const ports = createActorPorts<string>();ports.attach("chat", "old");let finish!: (value: string) => void;
    const old = ports.call("chat", () => new Promise<string>((resolve) => { finish = resolve; }));await Promise.resolve();
    ports.attach("chat", "new");await expect(old).resolves.toMatchObject({ reason: "replaced" });finish("discard");
    await expect(ports.call("chat", (p) => p)).resolves.toEqual({ status: "available", value: "new" });
    const detached = ports.call("chat", () => new Promise<string>(() => {}));await Promise.resolve();ports.detach("chat");await expect(detached).resolves.toMatchObject({ reason: "replaced" });
    await expect(ports.call("chat", (p) => p)).resolves.toMatchObject({ reason: "missing" });
  });
  it("honours cancellation before invocation and during work, isolating private failures", async () => {
    const ports = createActorPorts<string>();ports.attach("memory", "memory");const controller = new AbortController(),invoke = vi.fn(() => "not started");controller.abort();
    await expect(ports.call("memory", invoke, controller.signal)).resolves.toMatchObject({ reason: "cancelled" });expect(invoke).not.toHaveBeenCalled();
    const active = new AbortController();const work = ports.call("memory", (_p, signal) => new Promise<string>((_resolve, reject) => signal.addEventListener("abort", () => reject(Error("private failure")), { once: true })), active.signal);await Promise.resolve();active.abort();
    await expect(work).resolves.toMatchObject({ reason: "cancelled" });
    await expect(ports.call("memory", () => { throw Error("private diagnostic"); })).resolves.toEqual({ status: "unavailable", reason: "failed" });
    await expect(ports.call("memory", async () => { throw Error("private async diagnostic"); })).resolves.toEqual({ status: "unavailable", reason: "failed" });
  });
  it("rejects work cancelled before dispatch and tolerates overlapping cancellation sources", async () => {
    const ports = createActorPorts<string>();ports.attach("memory", "one");const before = new AbortController(), invoke = vi.fn(() => "unstarted");
    const pending = ports.call("memory", invoke, before.signal);before.abort();await expect(pending).resolves.toMatchObject({ reason: "cancelled" });expect(invoke).not.toHaveBeenCalled();
    const active = new AbortController();const overlapping = ports.call("memory", (_p, signal) => new Promise<string>((_resolve, reject) => signal.addEventListener("abort", () => { ports.detach("memory");reject(Error("cancelled")); }, { once: true })), active.signal);
    await Promise.resolve();active.abort();await expect(overlapping).resolves.toMatchObject({ reason: "cancelled" });
  });
  it("refuses counter exhaustion from a trusted restored baseline without mutating state", () => {
    const target = { embodimentId: "form", contextId: "context" }, other = { embodimentId: "form", contextId: "other" };
    const options = { actorId: "actor", worldId: "world", rulesVersion: "v1", continuityRef: "ref", authority: { providerId: "provider", kind: "player" as const, epoch: 2 }, embodiments: [{ id: "form", kind: "physical" as const }], contexts: ["context", "other"], bindings: [target, other], initialFocus: target, queueLimit: 2 };
    const restored = { revision: Number.MAX_SAFE_INTEGER, focusEpoch: 2, focus: target, seenCommandIds: [], pending: [] };
    const actor = createActorFoundation(options, restored), before = actor.snapshot();
    expect(actor.submit({ type: "actorCommand", version: "1.0.0", commandId: "overflow", actorId: "actor", providerId: "provider", authorityEpoch: 2, focusEpoch: 2, ...target, kind: "direct-action", intent: "walk" })).toEqual({ status: "sequence-exhausted" });
    expect(actor.moveFocus(2, other)).toEqual({ status: "sequence-exhausted" });expect(actor.snapshot()).toEqual(before);
    const focused = createActorFoundation(options, { ...restored, revision: 0, focusEpoch: Number.MAX_SAFE_INTEGER });expect(focused.moveFocus(Number.MAX_SAFE_INTEGER, other)).toEqual({ status: "sequence-exhausted" });
    expect(actor.settle(1, Number.MAX_SAFE_INTEGER, "cancelled")).toEqual({ status: "empty" });expect(actor.settle(0, 0, "committed")).toEqual({ status: "invalid-settlement" });
    const queued = createActorFoundation(options, { ...restored, seenCommandIds: ["pending"], pending: [{ sequence: 1, command: { type: "actorCommand", version: "1.0.0", commandId: "pending", actorId: "actor", providerId: "provider", authorityEpoch: 2, focusEpoch: 2, ...target, kind: "direct-action", intent: "walk" } }] });
    expect(queued.settle(1, Number.MAX_SAFE_INTEGER, "cancelled")).toEqual({ status: "sequence-exhausted" });
    const retained = createActorFoundation(options, { ...restored, revision: 20, seenCommandIds: ["pending", ...Array.from({ length: 15 }, (_, n) => "old-" + n)], pending: [{ sequence: 1, command: { type: "actorCommand", version: "1.0.0", commandId: "pending", actorId: "actor", providerId: "provider", authorityEpoch: 2, focusEpoch: 2, ...target, kind: "direct-action", intent: "walk" } }] });
    expect(retained.submit({ type: "actorCommand", version: "1.0.0", commandId: "fresh", actorId: "actor", providerId: "provider", authorityEpoch: 2, focusEpoch: 2, ...target, kind: "direct-action", intent: "walk" }).status).toBe("accepted");
    expect(retained.snapshot().seenCommandIds).toContain("pending");expect(retained.snapshot().seenCommandIds).toHaveLength(16);

  });
  it("validates finite host budgets and handles missing ports without invoking anything", async () => {
    for (const policy of [{ timeoutMs: 0 }, { timeoutMs: Infinity }, { timeoutMs: 300001 }, { maxActive: 0 }, { maxActive: 257 }, { maxActive: 1.5 }]) expect(() => createActorPorts(policy)).toThrow("invalid-actor-port-policy");
    const ports = createActorPorts();const invoke = vi.fn();await expect(ports.call("learning", invoke)).resolves.toMatchObject({ reason: "missing" });expect(invoke).not.toHaveBeenCalled();
  });
});
