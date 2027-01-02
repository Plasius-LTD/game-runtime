import { describe, expect, it } from "vitest";
import { canonicalActorData } from "../src/actor-data.js";
import { createPersistentActor, replayPersistentActor, restorePersistentActor } from "../src/actors.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlRecord, ActorRetirementProof, PersistentActor, PersistentActorOptions, PersistentActorSnapshot } from "../src/actors.js";

const body = { embodimentId: "body", contextId: "present" };
const options = (id = "old-actor"): PersistentActorOptions => ({
  actor: { actorId: id, worldId: "fixture-world", continuityRef: "continuity-" + id, rulesVersion: "fixture-v1", authority: { providerId: "player", kind: "player", epoch: 1 }, embodiments: [{ id: "body", kind: "physical" }], contexts: ["present"], bindings: [body], initialFocus: body, queueLimit: 8 },
  policyVersion: "fixture-v1", completionProviderId: "completion",
});
const proof: ActorRetirementProof = {
  oldActorId: "old-actor", oldWorldId: "fixture-world", oldPlayerProviderId: "player", nextActorId: "new-actor", nextWorldId: "fixture-world",
  npcProviderId: "former-npc", expectedRosterRevision: 7, selectionRef: "verified-selection", confirmationRef: "verified-confirmation",
};
const retirement: ActorControlOperation = { kind: "retire-player", npcProviderId: proof.npcProviderId, nextActorId: proof.nextActorId, nextWorldId: proof.nextWorldId, expectedRosterRevision: proof.expectedRosterRevision, selectionRef: proof.selectionRef, confirmationRef: proof.confirmationRef };
const command = (intent = "study"): ActorControlOperation => ({ kind: "command", commandKind: "direct-action", intent, target: body, phases: ["study"], targetRef: "known-object" });
function packet(actor: PersistentActor, id: string, operation: ActorControlOperation, overrides: Partial<ActorControlInput> = {}): ActorControlInput {
  const v = actor.view(), at = actor.snapshot().at + 1;
  return { type: "actorControlInput", version: operation.kind === "retire-player" ? "1.2.0" : "1.0.0", id, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at,
    lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: at + 100 }, operation, ...overrides };
}
type Authorize = (input: ActorControlInput, view: ReturnType<PersistentActor["view"]>) => ActorControlDecision | null;
const authority: Authorize = (input, view) => {
  const kind = input.operation.kind;
  const source = kind === "receipt" || kind === "continuity" || kind === "takeover" ? "world" : kind === "return-player" || kind === "retire-player" || kind === "grant" ? "player" : view.providerKind;
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture-v1",
    providerId: source === "world" ? "world" : source === "player" ? "player" : view.providerId,
    decisionProviderId: source === "world" ? "world" : source === "player" ? "player" : view.providerId,
    source, origin: source === "player" ? "direct-player" : source, reference: "verified-" + input.id,
    ...(kind === "retire-player" ? { retirementProof: proof } : {}) };
};
function fixture(authorize: Authorize = authority) {
  const actor = createPersistentActor(options(), { authorize }), history: ActorControlRecord[] = [];
  const accept = (id: string, operation: ActorControlOperation) => {
    const result = actor.apply(packet(actor, id, operation));
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") throw Error("Fixture rejected");
    history.push(result.record);
    return result;
  };
  return { actor, accept, history };
}
function worldResume(input: ActorControlInput, view: ReturnType<PersistentActor["view"]>): ActorControlDecision | null {
  const decision = authority(input, view);
  if (!decision || input.operation.kind !== "resume") return decision;
  return { ...decision, source: "world", origin: "world", providerId: "world", decisionProviderId: "world" };
}
function priorStudy(f: ReturnType<typeof fixture>) {
  f.accept("initial-choice", command());
  const issued = f.accept("initial-reserve", { kind: "reserve" }).output!.operationId!;
  f.accept("initial-receipt", { kind: "receipt", operationId: issued, phase: "completed", worldRevision: 1, occurredAt: f.actor.snapshot().operations[issued]!.issuedAt, outcomeRef: "prior-world-effect" });
  f.accept("initial-concepts", { kind: "continuity", slot: "concepts", expected: null,
    next: { reference: "concept-page", revision: 1, schemaVersion: "1", policyVersion: "fixture-study", sourceGeneration: 1, sourceCursor: 1 } });
}

describe("permanent retirement is not temporary NPC consent or automatic reselection", () => {
  it("requires an independent matching host confirmation and current roster evidence", () => {
    const noHost = createPersistentActor(options());
    const input = packet(noHost, "retire", retirement);
    expect(noHost.apply(input).status).toBe("unauthorized");
    for (const mutate of [
      (d: ActorControlDecision) => { delete d.retirementProof; },
      (d: ActorControlDecision) => { d.origin = "approved-proposal"; },
      (d: ActorControlDecision) => { d.providerId = "foreign-provider"; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, nextActorId: "different-next" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, expectedRosterRevision: 8 }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, oldWorldId: "different-world" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, selectionRef: "different-selection" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, confirmationRef: "different-confirmation" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, npcProviderId: "different-npc" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, oldActorId: "foreign-actor" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, oldPlayerProviderId: "foreign-player" }; },
      (d: ActorControlDecision) => { d.retirementProof = { ...proof, nextWorldId: "foreign-world" }; },
    ]) {
      const f = fixture((input, view) => { const d = authority(input, view)!; mutate(d); return d; });
      const before = f.actor.snapshot();
      expect(f.actor.apply(packet(f.actor, "retire", retirement)).status).toBe("unauthorized");
      expect(f.actor.snapshot()).toEqual(before);
    }
    const f = fixture();
    expect(f.actor.apply(packet(f.actor, "retire-old-version", retirement, { version: "1.1.0" })).status).toBe("invalid-input");
    expect(f.actor.apply(packet(f.actor, "retire-stale", retirement, { lease: null })).status).toBe("stale-lease");
    const stale = packet(f.actor, "retire-expired", retirement);
    expect(f.actor.apply({ ...stale, lease: { ...stale.lease!, expiresAt: 0 } }).status).toBe("expired");
  });

  it("fails closed while human queued, active-goal or unresolved world work remains", () => {
    const queued = fixture();
    queued.accept("queued", command());
    const before = queued.actor.snapshot();
    expect(queued.actor.apply(packet(queued.actor, "retire", retirement)).status).toBe("blocked");
    expect(queued.actor.snapshot()).toEqual(before);
    const active = fixture();
    active.accept("goal", { kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    active.accept("activate", { kind: "activate-goal" });
    expect(active.actor.apply(packet(active.actor, "retire", retirement)).status).toBe("blocked");
    const started = fixture();
    started.accept("choice", command());
    const op = started.accept("reserve", { kind: "reserve" }).output!.operationId!;
    started.accept("started", { kind: "receipt", operationId: op, phase: "started", worldRevision: 1, occurredAt: started.actor.snapshot().operations[op]!.issuedAt, outcomeRef: "world-start" });
    expect(started.actor.apply(packet(started.actor, "retire", retirement)).status).toBe("reconcile-required");
    expect(started.actor.snapshot().operations[op]?.state).toBe("started");
  });

  it("retains original identity, completed evidence and knowledge, advances fences, and never executes old player work", () => {
    const f = fixture(worldResume);
    priorStudy(f);
    f.accept("prior-grant", { kind: "grant", grantId: "standing", providerId: "former-npc", scopeRefs: ["study"] });
    const before = f.actor.snapshot(), oldLease = packet(f.actor, "late-human", command());
    const input = packet(f.actor, "retire", retirement);
    const retired = f.actor.apply(input);
    expect(retired.status).toBe("accepted");
    if (retired.status !== "accepted") throw Error("retirement rejected");
    f.history.push(retired.record);
    const state = f.actor.snapshot();
    expect(state.mode).toBe("retired-npc");
    expect(state.playerAssociated).toBe(false);
    expect(state.retirement).toEqual(proof);
    expect(state.consent?.active).toBe(false);
    expect(state.actor.authority).toEqual({ providerId: "former-npc", kind: "npc", epoch: before.actor.authority.epoch + 1 });
    expect(state.actor.focus).toBeNull();
    expect(state.actor.focusEpoch).toBeGreaterThan(before.actor.focusEpoch);
    expect(state.taskGeneration).toBeGreaterThan(before.taskGeneration);
    expect(state.consentEpoch).toBeGreaterThan(before.consentEpoch);
    expect(state.actor.actorId).toBe(before.actor.actorId);
    expect(state.actor.worldId).toBe(before.actor.worldId);
    expect(state.actor.continuityRef).toBe(before.actor.continuityRef);
    expect(state.actor.pending).toEqual([]);
    expect(state.operations).toEqual(before.operations);
    expect(state.continuity).toEqual(before.continuity);
    expect(f.actor.apply(input).status).toBe("duplicate");
    expect(f.actor.apply({ ...input, operation: { ...retirement, selectionRef: "changed" } }).status).toBe("conflict");
    expect(f.actor.apply(oldLease).status).not.toBe("accepted");
    expect(f.actor.apply(packet(f.actor, "return", { kind: "return-player", providerId: "player", target: body })).status).toBe("unauthorized");

    let restored = restorePersistentActor(options(), state, { authorize: worldResume });
    const resume = restored.apply(packet(restored, "resume-world", { kind: "resume" }));
    expect(resume.status).toBe("accepted");
    if (resume.status !== "accepted") throw Error("resume rejected");
    f.history.push(resume.record);
    expect(restored.view().mode).toBe("retired-npc");
    const npcWork = restored.apply(packet(restored, "new-npc-study", command("independent-study")));
    expect(npcWork.status).toBe("accepted");
    if (npcWork.status !== "accepted") throw Error("NPC rejected");
    f.history.push(npcWork.record);
    expect(npcWork.record.decision.origin).toBe("npc");
    expect(restored.snapshot().actor.pending.map(p => p.command.commandId)).toEqual(["new-npc-study"]);
    expect(replayPersistentActor(options(), f.history)).toEqual(restored.snapshot());
    const corrupt = structuredClone(f.history);
    corrupt.find(r => r.input.operation.kind === "retire-player")!.decision.retirementProof!.selectionRef = "tampered";
    expect(() => replayPersistentActor(options(), corrupt)).toThrow();
  });

  it("preserves the private retirement marker after receipt-cache eviction without granting player return", () => {
    const config = { ...options(), maxReceipts: 1 };
    const actor = createPersistentActor(config, { authorize: worldResume });
    const retired = actor.apply(packet(actor, "retire", retirement));
    expect(retired.status).toBe("accepted");
    const npc = actor.apply(packet(actor, "npc-choice", command("new-npc-choice")));
    expect(npc.status).toBe("accepted");
    const saved = actor.snapshot();
    expect(saved.receipts.map(r => r.id)).toEqual(["npc-choice"]);
    expect(saved.retirement).toEqual(proof);
    const restored = restorePersistentActor(config, saved, { authorize: worldResume });
    expect(restored.apply(packet(restored, "resume", { kind: "resume" })).status).toBe("accepted");
    expect(restored.apply(packet(restored, "old-player-return", { kind: "return-player", providerId: "player", target: body })).status).toBe("unauthorized");
    expect(restored.snapshot().retirement).toEqual(proof);
  });

  it("retains a retirement marker during authorized NPC provider handover and rejects malformed snapshots", () => {
    const f = fixture(worldResume);
    f.accept("retire", retirement);
    const state = f.actor.snapshot();
    const stateWithout = structuredClone(state);delete stateWithout.retirement;
    const stripped = { ...stateWithout, mode: "autonomous", consentEpoch: 0 };
    for (const bad of [stateWithout, stripped, { ...state, mode: "autonomous" }, { ...state, playerAssociated: true },
      { ...state, retirement: { ...proof, oldActorId: "foreign" } }, { ...state, retirement: { ...proof, selectionRef: "changed" } }, { ...state, consentEpoch: 0 }]) {
      expect(() => restorePersistentActor(options(), bad)).toThrow();
    }
    expect(f.actor.apply(packet(f.actor, "world-old-player-provider", { kind: "takeover", providerId: "player" })).status).toBe("unauthorized");
    f.accept("npc-provider-change", { kind: "takeover", providerId: "new-npc-provider" });
    expect(f.actor.snapshot().mode).toBe("retired-npc");
    expect(f.actor.snapshot().retirement).toEqual(proof);
    expect(f.actor.apply(packet(f.actor, "return-again", { kind: "return-player", providerId: "player", target: body })).status).toBe("unauthorized");
    expect(replayPersistentActor(options(), f.history)).toEqual(f.actor.snapshot());
    const oldPlayerHost = (input: ActorControlInput, view: ReturnType<PersistentActor["view"]>) => {
      const d = authority(input, view)!;
      return input.operation.kind === "resume" || input.operation.kind === "takeover" || input.operation.kind === "command"
        ? { ...d, source: "player" as const, origin: "direct-player" as const, providerId: "player", decisionProviderId: "player" } : d;
    };
    const restored = restorePersistentActor(options(), f.actor.snapshot(), { authorize: oldPlayerHost });
    expect(restored.apply(packet(restored, "player-resume", { kind: "resume" })).status).toBe("unauthorized");
    const existing = f.actor.snapshot();
    const player = restorePersistentActor(options(), existing, { authorize: (i,v) => i.operation.kind === "resume" ? worldResume(i,v) : oldPlayerHost(i,v) });
    expect(player.apply(packet(player, "world-resume", { kind: "resume" })).status).toBe("accepted");
    expect(player.apply(packet(player, "player-takeover", { kind: "takeover", providerId: "player" })).status).toBe("unauthorized");
    expect(player.apply(packet(player, "old-new-command", command())).status).toBe("unauthorized");
  });
});

describe("retired NPC goal reassessment retains current authority", () => {
  it.each(["resume", "takeover"] as const)("rejects former-player reassessment after world %s with a fresh lease", (transition) => {
    const f = fixture((input, view) => {
      const d = worldResume(input, view)!;
      return input.operation.kind === "reassess-goal" && input.id === "former-player-reassess"
        ? { ...d, source: "player", origin: "direct-player", providerId: "player", decisionProviderId: "player" }
        : d;
    });
    f.accept("retire", retirement);
    f.accept("npc-goal", { kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    const goalSequence = f.accept("activate-npc-goal", { kind: "activate-goal" }).output!.goalSequence!;
    f.accept("world-transfer", transition === "resume" ? { kind: "resume" } : { kind: "takeover", providerId: "next-npc" });
    const before = f.actor.snapshot();
    expect(before.goals[String(goalSequence)]!.status).toBe("needs-reassessment");
    const reassess: ActorControlOperation = { kind: "reassess-goal", goalSequence };
    expect(f.actor.apply(packet(f.actor, "former-player-reassess", reassess)).status).toBe("unauthorized");
    expect(f.actor.snapshot()).toEqual(before);
    f.accept("current-npc-reassess", reassess);
    expect(f.actor.snapshot().goals[String(goalSequence)]!.status).toBe("active");
    expect(replayPersistentActor(options(), f.history)).toEqual(f.actor.snapshot());
  });
});


describe("retirement boundary complete negative and legacy coverage", () => {
  it("denies a matching independent proof for a different current player", () => {
    const f = fixture((input, view) => ({
      ...authority(input, view)!, providerId: "foreign-player", decisionProviderId: "foreign-player",
      retirementProof: { ...proof, oldPlayerProviderId: "foreign-player" },
    }));
    const before = f.actor.snapshot();
    expect(f.actor.apply(packet(f.actor, "foreign-current-owner", retirement)).status).toBe("unauthorized");
    expect(f.actor.snapshot()).toEqual(before);
  });

  it("blocks retirement with no active player focus even with a valid host proof", () => {
    const config = options();
    const actor = createPersistentActor({ ...config, actor: { ...config.actor, initialFocus: null } }, { authorize: authority });
    const before = actor.snapshot();
    expect(actor.apply(packet(actor, "no-player-focus", retirement)).status).toBe("blocked");
    expect(actor.snapshot()).toEqual(before);
  });

  it("preserves autonomous takeover for an actor that was never player-associated", () => {
    const config = options("native-actor");
    const actor = createPersistentActor({ ...config, actor: { ...config.actor, initialFocus: null, authority: { providerId: "native-npc", kind: "npc", epoch: 1 } } }, { authorize: authority });
    expect(actor.apply(packet(actor, "native-takeover", { kind: "takeover", providerId: "next-native-npc" })).status).toBe("accepted");
    expect(actor.view().mode).toBe("autonomous");
    expect(actor.view().providerId).toBe("next-native-npc");
    expect(actor.snapshot().playerAssociated).toBe(false);
    expect(actor.snapshot().retirement).toBeUndefined();
  });

  it("requires all unsettled goal references to match the unique active goal while retaining settled history", () => {
    const f = fixture();
    f.accept("human-goal", { kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    const goalSequence = f.accept("activate-human-goal", { kind: "activate-goal" }).output!.goalSequence!;
    expect(f.actor.apply(packet(f.actor, "active-human-retire", retirement)).status).toBe("blocked");
    f.accept("cancel-human-goal", { kind: "cancel", sequences: [goalSequence], reasonRef: "direct-cancel" });
    const settled = f.actor.snapshot();
    expect(settled.activeGoal).toBeNull();
    expect(settled.goals[String(goalSequence)]!.status).toBe("cancelled");
    for (const status of ["active", "needs-reassessment"] as const) {
      const orphaned = structuredClone(settled);
      orphaned.goals[String(goalSequence)]!.status = status;
      expect(() => restorePersistentActor(options(), orphaned)).toThrow("invalid-actor-snapshot");
    }
    f.accept("retire-settled", retirement);
    expect(f.actor.snapshot().goals).toEqual(settled.goals);
    expect(f.actor.view().mode).toBe("retired-npc");
    expect(replayPersistentActor(options(), f.history)).toEqual(f.actor.snapshot());
  });

  it("rejects a structurally valid forged post-retirement player-only receipt", () => {
    const f = fixture(worldResume);
    f.accept("retire", retirement);
    f.accept("resume-world", { kind: "resume" });
    const saved = f.actor.snapshot();
    expect(restorePersistentActor(options(), saved).snapshot()).toEqual(saved);
    const tampered = structuredClone(saved);
    const receipt = tampered.receipts.at(-1)!;
    const input = JSON.parse(receipt.fingerprint) as ActorControlInput;
    receipt.fingerprint = canonicalActorData({ ...input, operation: { kind: "disconnect" } });
    expect(() => restorePersistentActor(options(), tampered)).toThrow("invalid-actor-snapshot");
  });
});

it("permits an explicit schema migration only when retirement provenance survives unchanged", () => {
  const f = fixture();
  f.accept("retire", retirement);
  const current = f.actor.snapshot();
  const legacy = { ...structuredClone(current), version: "legacy" };
  const original = structuredClone(legacy);
  const migrate = (previous: unknown): PersistentActorSnapshot => ({ ...(previous as PersistentActorSnapshot), version: current.version });
  expect(restorePersistentActor(options(), legacy, {}, { legacy: migrate }).snapshot()).toEqual(current);
  expect(() => restorePersistentActor(options(), legacy, {}, { legacy: previous => {
    const candidate = migrate(previous);
    candidate.retirement = { ...proof, confirmationRef: "forged-confirmation" };
    return candidate;
  } })).toThrow("invalid-actor-snapshot");
  expect(legacy).toEqual(original);
});
