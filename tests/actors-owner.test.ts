import { describe, expect, it } from "vitest";
import { createPersistentActor, restorePersistentActor, replayPersistentActor } from "../src/actors.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlOptions, ActorControlRecord, ActorControlView } from "../src/actor-control.js";

const body = { embodimentId: "body", contextId: "present" };
const dream = { embodimentId: "dream", contextId: "dream" };
const options = (worldId = "island"): ActorControlOptions => ({
  actor: { actorId: "traveller", worldId, rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player", epoch: 1 }, embodiments: [{ id: "body", kind: "physical" }, { id: "dream", kind: "nonphysical" }], contexts: ["present", "dream"], bindings: [body, dream], initialFocus: body, queueLimit: 8 },
  policyVersion: "neutral-v1", completionProviderId: "completion", maxReceipts: 16,
});
type Actor = ReturnType<typeof createPersistentActor>;
function approval(input: ActorControlInput, view: ActorControlView): ActorControlDecision {
  const human = ["grant", "revoke", "return-player"].includes(input.operation.kind);
  const source = ["resume", "receipt", "continuity", "disconnect", "archive", "absence-upgrade"].includes(input.operation.kind) ? "world" : human ? "player" : input.operation.kind === "plan" ? "delegated" : view.providerKind;
  const providerId = source === "world" ? "world" : human ? "player" : view.providerId;
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "neutral-v1", providerId, source, origin: source === "player" ? "direct-player" : source === "delegated" ? "delegated-ai" : source, decisionProviderId: source === "delegated" ? "planner" : providerId, reference: "proof-" + input.id };
}
function packet(actor: Actor, id: string, operation: ActorControlOperation): ActorControlInput {
  const v = actor.view(), at = actor.snapshot().at + 1;
  return { type: "actorControlInput", version: operation.kind === "commands" ? "1.1.0" : "1.0.0", id, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: at + 100 }, operation };
}
function accept(actor: Actor, input: ActorControlInput, records: ActorControlRecord[] = []) {
  const result = actor.apply(input);
  expect(result.status).toBe("accepted");
  if (result.status !== "accepted") throw Error("fixture not accepted");
  records.push(result.record);
  return result;
}
const command = (intent = "inspect"): ActorControlOperation => ({ kind: "command", commandKind: "direct-action", intent, target: body, phases: ["perform"], targetRef: "known-target" });

describe("one public persistent Control owner", () => {
  it.each(["island", "orbital-station"])("retains repeats and exact replay through the same FIFO in %s", worldId => {
    const config = options(worldId), actor = createPersistentActor(config, { authorize: approval }), records: ActorControlRecord[] = [];
    expect(Object.keys(actor).sort()).toEqual(["apply", "snapshot", "view"]);
    const input = packet(actor, "batch", { kind: "commands", actions: ["inspect", "walk", "inspect"].map((intent, index) => ({ id: "occurrence-" + index, intent, target: body, phases: ["perform"], targetRef: "typed-" + index })) });
    accept(actor, input, records);
    expect(actor.snapshot().actor.pending.map(item => item.command.intent)).toEqual(["inspect", "walk", "inspect"]);
    expect(actor.apply(input).status).toBe("duplicate");
    expect(replayPersistentActor(config, records)).toEqual(actor.snapshot());
    for (const method of ["load", "retire", "settle", "transferAuthority", "submit", "moveFocus"]) expect(method in actor).toBe(false);
  });

  it("requires trusted admission and stages restore until authorised resume", () => {
    const config = options(), denied = createPersistentActor(config);
    expect(denied.apply(packet(denied, "no-authority", command())).status).toBe("unauthorized");
    const actor = createPersistentActor(config, { authorize: approval });
    accept(actor, packet(actor, "old-command", command()));
    const snapshot = actor.snapshot(), restored = restorePersistentActor(config, snapshot, { authorize: approval });
    expect(restored.snapshot()).toEqual(snapshot);
    expect(restored.apply(packet(restored, "no-auto-execution", { kind: "reserve" })).status).toBe("resume-required");
    accept(restored, packet(restored, "resume", { kind: "resume" }));
    expect(restored.view().authorityEpoch).toBeGreaterThan(snapshot.actor.authority.epoch);
    expect(restored.view().focusEpoch).toBeGreaterThan(snapshot.actor.focusEpoch);
    expect(restored.snapshot().actor.pending).toHaveLength(1);
    expect(actor.snapshot()).toEqual(snapshot);
  });

  it("keeps private knowledge and goals through consented NPC restore and player return", () => {
    const config = options(), records: ActorControlRecord[] = [];
    let calls = 0;
    const ports = { authorize: (input: ActorControlInput, view: ActorControlView) => { calls++; return approval(input, view); } };
    const actor = createPersistentActor(config, ports);
    accept(actor, packet(actor, "goal", { kind: "command", commandKind: "delegate-goal", intent: "patrol", target: body, phases: [], targetRef: "region" }), records);
    accept(actor, packet(actor, "activate", { kind: "activate-goal" }), records);
    const goal = actor.view().activeGoal!;
    const root = { reference: "private-memory-root", revision: 1, schemaVersion: "1.0.0", policyVersion: "memory-policy", sourceGeneration: 1, sourceCursor: 12 };
    accept(actor, packet(actor, "memory", { kind: "continuity", slot: "knowledge", expected: null, next: root }), records);
    accept(actor, packet(actor, "consent", { kind: "grant", grantId: "standing", providerId: "clone", scopeRefs: ["known-actions"], takeover: true }), records);
    const snapshot = actor.snapshot(), restored = restorePersistentActor(config, snapshot, ports);
    expect(restored.view().mode).toBe("temporary-npc");
    expect(restored.snapshot().goals[String(goal)]!.status).toBe("needs-reassessment");
    accept(restored, packet(restored, "resume-npc", { kind: "resume" }), records);
    accept(restored, packet(restored, "player-return", { kind: "return-player", providerId: "player", target: body, command: { id: "direct-return", intent: "inspect", target: body, phases: ["perform"], targetRef: "known-target" } }), records);
    expect(restored.view().mode).toBe("player");
    expect(restored.snapshot().goals[String(goal)]!.status).toBe("cancelled");
    expect(restored.snapshot().continuity.knowledge).toEqual(root);
    expect(restored.snapshot().actor.pending.map(item => item.command.commandId)).toEqual(["direct-return"]);
    expect(JSON.stringify(restored.view())).not.toContain("private-memory-root");
    const before = calls;
    expect(replayPersistentActor(config, records)).toEqual(restored.snapshot());
    expect(calls).toBe(before);
    expect(actor.snapshot()).toEqual(snapshot);
  });

  it("rejects thin, foreign and oversized checkpoints without rewriting the source", () => {
    const config = options(), actor = createPersistentActor(config, { authorize: approval });
    accept(actor, packet(actor, "first", command()));
    const snapshot = actor.snapshot();
    for (const invalid of [snapshot.actor, null, [], { ...snapshot, version: "9.0.0" }, { ...snapshot, extra: true }, { ...snapshot, actor: { ...snapshot.actor, actorId: "foreign" } }, { ...snapshot, actor: { ...snapshot.actor, worldId: "foreign" } }, { ...snapshot, extra: "x".repeat(300000) }]) {
      expect(() => restorePersistentActor(config, invalid, { authorize: approval })).toThrow("invalid-actor-snapshot");
      expect(actor.snapshot()).toEqual(snapshot);
    }
  });
});
