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
  it("validates finite host budgets and handles missing ports without invoking anything", async () => {
    for (const policy of [{ timeoutMs: 0 }, { timeoutMs: Infinity }, { timeoutMs: 300001 }, { maxActive: 0 }, { maxActive: 257 }, { maxActive: 1.5 }]) expect(() => createActorPorts(policy)).toThrow("invalid-actor-port-policy");
    const ports = createActorPorts();const invoke = vi.fn();await expect(ports.call("learning", invoke)).resolves.toMatchObject({ reason: "missing" });expect(invoke).not.toHaveBeenCalled();
  });
});
