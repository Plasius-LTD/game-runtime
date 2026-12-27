import { describe, expect, it } from "vitest";
import { createPersistentActor, restorePersistentActor } from "../src/actors.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlOptions, ActorControlView } from "../src/actor-control.js";
const body = { embodimentId: "body", contextId: "reach" };
const dream = { embodimentId: "dream", contextId: "dream" };
const options = (): ActorControlOptions => ({ actor: {
  actorId: "traveller", worldId: "reach", rulesVersion: "1.0.0", continuityRef: "private-save",
  authority: { providerId: "player-provider", epoch: 1, kind: "player" },
  embodiments: [{ id: "body", kind: "physical" }, { id: "dream", kind: "nonphysical" }],
  contexts: ["reach", "dream"], bindings: [body, dream], initialFocus: body, queueLimit: 2,
}, policyVersion: "fixture", completionProviderId: "completion", maxReceipts: 16 });
type Actor = ReturnType<typeof createPersistentActor>;
function authorize(input: ActorControlInput, view: ActorControlView): ActorControlDecision {
  const source = ["resume", "receipt"].includes(input.operation.kind) ? "world" : view.providerKind;
  const providerId = source === "world" ? "world" : view.providerId;
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture", providerId, decisionProviderId: providerId, source, origin: source === "player" ? "direct-player" : source, reference: "proof-" + input.id };
}
function packet(actor: Actor, id: string, operation: ActorControlOperation): ActorControlInput {
  const v = actor.view(), at = actor.snapshot().at + 1;
  return { type: "actorControlInput", version: "1.0.0", id, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: at + 100 }, operation };
}
const command = (intent = "walk"): ActorControlOperation => ({ kind: "command", commandKind: "direct-action", intent, target: body, phases: ["perform"], targetRef: "known-target" });
const create = (config = options()) => createPersistentActor(config, { authorize });
function accept(actor: Actor, id: string, operation: ActorControlOperation) {
  const result = actor.apply(packet(actor, id, operation));
  expect(result.status).toBe("accepted");
  if (result.status !== "accepted") throw Error("fixture not admitted");
  return result;
}
function finish(actor: Actor, operationId: string, id: string, worldRevision: number) {
  return accept(actor, id, { kind: "receipt", operationId, worldRevision, phase: "completed", occurredAt: actor.snapshot().at + 1, outcomeRef: "world-" + worldRevision });
}
describe("persistent actor boundary", () => {
  it("bounds command intent before queuing or restoring work", () => {
    const actor = create();
    expect(actor.apply(packet(actor, "too-long", command("x".repeat(129)))).status).toBe("invalid-input");
    expect(actor.snapshot().actor.pending).toEqual([]);
    accept(actor, "valid", command());
    const invalid = actor.snapshot();invalid.actor.pending[0]!.command = { ...invalid.actor.pending[0]!.command, intent: "x".repeat(129) };
    expect(() => restorePersistentActor(options(), invalid)).toThrow("invalid-actor-snapshot");
  });
  it("requires a revision and keeps old packets rejected after bounded receipts expire", () => {
    const actor = create(), first = packet(actor, "first", command());
    const missing = { ...first } as Partial<ActorControlInput>;delete missing.expectedRevision;
    expect(actor.apply(missing).status).toBe("invalid-input");
    for (let n = 0; n < 40; n++) {
      expect(actor.apply(n === 0 ? first : packet(actor, "command-" + n, command())).status).toBe("accepted");
      const reserved = accept(actor, "reserve-" + n, { kind: "reserve" });
      finish(actor, reserved.output!.operationId!, "receipt-" + n, n + 1);
    }
    expect(actor.snapshot().actor.seenCommandIds.length).toBeLessThanOrEqual(16);
    expect(actor.snapshot().receipts).toHaveLength(16);
    expect(actor.apply(first).status).toBe("revision-conflict");
    expect(actor.snapshot().actor.pending).toEqual([]);
  });
  it("restores identity and queued work while fencing old proposals and reassessing execution", () => {
    const actor = create(), old = packet(actor, "first", command());
    expect(actor.apply(old).status).toBe("accepted");
    const snapshot = JSON.parse(JSON.stringify(actor.snapshot()));
    const restored = restorePersistentActor(options(), snapshot, { authorize });
    expect(restored.snapshot()).toEqual(snapshot);
    expect(restored.apply(packet(restored, "no-auto-start", { kind: "reserve" })).status).toBe("resume-required");
    accept(restored, "resume", { kind: "resume" });
    expect(restored.view()).toMatchObject({ actorId: "traveller", authorityEpoch: 2, focusEpoch: 2 });
    expect(restored.apply({ ...old, id: "stale-new-request", expectedRevision: restored.view().revision, at: restored.snapshot().at + 1 }).status).toBe("stale-lease");
    expect(restored.snapshot().actor.pending).toHaveLength(1);
    const reserved = accept(restored, "current-world-reassessment", { kind: "reserve" });
    finish(restored, reserved.output!.operationId!, "actual-outcome", 1);
    expect(restored.snapshot().actor.pending).toEqual([]);
    expect(actor.snapshot()).toEqual(snapshot);
  });
  it("fences receipt identity, revision and a focus that has since returned", () => {
    const actor = create();accept(actor, "first", command());accept(actor, "second", command());
    const stale = packet(actor, "stale-focus", command());
    const reserved = accept(actor, "reserve", { kind: "reserve" });
    const before = actor.snapshot();
    expect(actor.apply(packet(actor, "unissued", { kind: "receipt", operationId: "unissued-operation", worldRevision: 1, phase: "completed", occurredAt: before.at + 1, outcomeRef: "unissued" })).status).toBe("reconcile-required");
    expect(actor.snapshot()).toEqual(before);
    expect(actor.apply({ ...packet(actor, "old-revision", command()), expectedRevision: 0 }).status).toBe("revision-conflict");
    accept(actor, "dream", { kind: "focus", target: dream });accept(actor, "return", { kind: "focus", target: body });
    expect(actor.apply({ ...stale, expectedRevision: actor.view().revision, at: actor.snapshot().at + 1 }).status).toBe("stale-lease");
    // Already-issued actual outcomes reconcile despite a later focus generation.
    finish(actor, reserved.output!.operationId!, "late-actual", 1);
    expect(actor.snapshot().actor.pending.map(item => item.command.commandId)).toEqual(["second"]);
    accept(actor, "explicit-cancel", { kind: "cancel", sequences: [actor.snapshot().actor.pending[0]!.sequence], reasonRef: "world-cancel" });
    expect(actor.snapshot().work["2"]!.cancelRef).toBe("world-cancel");
    expect(accept(actor, "retire-cancelled-head", { kind: "reserve" }).output).toBeNull();
    expect(actor.snapshot().actor.pending).toEqual([]);
  });
  it("rejects incomplete, oversized and foreign snapshots without replacing a good baseline", () => {
    const actor = create();accept(actor, "first", command());const raw = actor.snapshot();
    const cases = [null, [], { ...raw, version: "2.0.0" }, { ...raw, extra: true }, { ...raw, actor: { ...raw.actor, actorId: "other" } }, { ...raw, actor: { ...raw.actor, worldId: "other" } }, { ...raw, actor: { ...raw.actor, continuityRef: "other" } }, { ...raw, actor: { ...raw.actor, rulesVersion: "other" } }, { ...raw, extra: "x".repeat(300000) },
      { ...raw, actor: { ...raw.actor, revision: -1 } }, { ...raw, actor: { ...raw.actor, focusEpoch: NaN } },
      { ...raw, actor: { ...raw.actor, seenCommandIds: Array(17).fill("repeat") } },
      { ...raw, actor: { ...raw.actor, pending: [...raw.actor.pending, ...raw.actor.pending] } },
      { ...raw, actor: { ...raw.actor, adapters: {} } }, { ...raw, adapters: {} }];
    for (const invalid of cases) expect(() => restorePersistentActor(options(), invalid)).toThrow("invalid-actor-snapshot");
    const restored = restorePersistentActor(options(), raw);
    expect(restored.apply(packet(restored, "unverified-resume", { kind: "resume" })).status).toBe("unauthorized");
    expect(restored.snapshot()).toEqual(raw);expect(actor.snapshot()).toEqual(raw);
  });
  it("rejects malformed topology, focus, receipts and queued authority while preserving the source", () => {
    const actor = create();accept(actor, "first", command());const original = actor.snapshot();
    const variants: ((state: typeof original) => void)[] = [
      s => { s.actor.contexts = [] as never; }, s => { s.actor.authority = null as never; },
      s => { s.actor.focusEpoch = -1 as never; }, s => { s.actor.focusEpoch = 0 as never; }, s => { s.actor.focusEpoch = Number.MAX_SAFE_INTEGER as never; },
      s => { s.actor.focus = { embodimentId: "foreign", contextId: "reach" } as never; },
      s => { s.actor.seenCommandIds = [""] as never; }, s => { s.actor.seenCommandIds = [] as never; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, type: "foreign" } as never; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, expectedRevision: 1 }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, actorId: "foreign" }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, authorityEpoch: 2 }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, providerId: "foreign" }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, focusEpoch: 2 }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, focusEpoch: 0 }; },
      s => { s.actor.pending[0]!.command = { ...s.actor.pending[0]!.command, embodimentId: "foreign" }; },
    ];
    for (const mutate of variants) { const snapshot = structuredClone(original);mutate(snapshot);expect(() => restorePersistentActor(options(), snapshot)).toThrow("invalid-actor-snapshot"); }
    expect(actor.snapshot()).toEqual(original);
  });
  it("restores non-player and unfocused baselines without inventing player focus", () => {
    const base = options(), config: ActorControlOptions = { ...base, actor: { ...base.actor, initialFocus: null, authority: { providerId: "npc-provider", kind: "npc", epoch: 1 } } };
    const actor = create(config), snapshot = actor.snapshot(), restored = restorePersistentActor(config, snapshot, { authorize });
    expect(restored.view()).toMatchObject({ focus: null, focusEpoch: 0, authorityEpoch: 1 });
    accept(restored, "resume", { kind: "resume" });
    expect(restored.view()).toMatchObject({ focus: null, focusEpoch: 1, authorityEpoch: 2 });
    for (const invalid of [{ ...snapshot, actor: { ...snapshot.actor, focusEpoch: -1 } }, { ...snapshot, actor: { ...snapshot.actor, focus: body } }]) expect(() => restorePersistentActor(config, invalid)).toThrow("invalid-actor-snapshot");
    const player = create();accept(player, "unfocus", { kind: "focus", target: null });
    const unfocused = restorePersistentActor(options(), player.snapshot(), { authorize });accept(unfocused, "resume-player", { kind: "resume" });
    expect(unfocused.view().focus).toBeNull();
  });
});
