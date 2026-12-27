import { describe, expect, it, vi } from "vitest";
import { createActorControl, replayActorControl, restoreActorControl } from "../src/actor-control.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlView } from "../src/actor-control.js";

const body = { embodimentId: "body", contextId: "present" };
const dream = { embodimentId: "dream", contextId: "elsewhere" };
const settings = (worldId = "island", queueLimit = 8) => ({
  actor: { actorId: "actor", worldId, rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 }, embodiments: [{ id: "body", kind: "physical" as const }, { id: "dream", kind: "nonphysical" as const }], contexts: ["present", "elsewhere"], bindings: [body, dream], initialFocus: body, queueLimit },
  policyVersion: "fixture-v1", completionProviderId: "completion",
});
function approval(input: ActorControlInput, view: ActorControlView): ActorControlDecision {
  const human = ["grant", "revoke", "return-player"].includes(input.operation.kind);
  const source = ["resume", "receipt", "takeover"].includes(input.operation.kind) ? "world" : human ? "player" : view.providerKind;
  const providerId = source === "world" ? "world" : human ? "player" : view.providerId;
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture-v1", providerId, source, origin: source === "player" ? "direct-player" : source, decisionProviderId: providerId, reference: "authority-" + input.id };
}
type Control = ReturnType<typeof createActorControl>;
const batch = (suffix = "") => ({ kind: "commands" as const, actions: ["inspect", "walk", "inspect"].map((intent, index) => ({ id: `occurrence${suffix}-${index}`, intent, target: body, phases: ["perform"], targetRef: `typed${suffix}-${index}` })) });
function packet(control: Control, id: string, operation: ActorControlOperation, version: "1.0.0" | "1.1.0" = "1.1.0"): ActorControlInput {
  const view = control.view();
  return { type: "actorControlInput", version, id, actorId: view.actorId, worldId: view.worldId, expectedRevision: view.revision, at: view.revision + 1, lease: { authorityEpoch: view.authorityEpoch, focusEpoch: view.focusEpoch, taskGeneration: view.taskGeneration, consentEpoch: view.consentEpoch, expiresAt: view.revision + 100 }, operation };
}
function accept(control: Control, input: ActorControlInput) {
  const result = control.apply(input);
  expect(result.status).toBe("accepted");
  if (result.status !== "accepted") throw Error("fixture not accepted");
  return result.record;
}

describe("one ordered atomic Control batch", () => {
  it.each(["island", "orbital-station"])("retains A/B/A, provenance and exact callback-free replay in %s", worldId => {
    const options = settings(worldId), authorize = vi.fn(approval);
    const control = createActorControl(options, { authorize });
    const input = packet(control, "transaction", batch());
    const record = accept(control, input), state = control.snapshot();
    expect(state.actor.pending.map(item => item.command.intent)).toEqual(["inspect", "walk", "inspect"]);
    expect(state.actor.pending.map(item => item.command.commandId)).toEqual(["occurrence-0", "occurrence-1", "occurrence-2"]);
    expect(Object.values(state.work).map(item => item.targetRef)).toEqual(["typed-0", "typed-1", "typed-2"]);
    expect(Object.values(state.work).every(item => item.origin === "direct-player" && item.sourceRef === "authority-transaction")).toBe(true);
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(replayActorControl(options, [record])).toEqual(state);
    expect(authorize).toHaveBeenCalledTimes(1);
    expect(control.apply(input).status).toBe("duplicate");
    expect(control.apply({ ...input, operation: batch("changed") }).status).toBe("conflict");
    expect(control.snapshot()).toEqual(state);
    accept(control, packet(control, "new-intentional-repeat", batch("new")));
    expect(control.snapshot().actor.pending.map(item => item.command.intent)).toEqual(["inspect", "walk", "inspect", "inspect", "walk", "inspect"]);
  });

  it("preserves the complete baseline when a later command exceeds capacity or conflicts", () => {
    for (const queueLimit of [2, 8]) {
      const control = createActorControl(settings("island", queueLimit), { authorize: approval });
      const before = control.snapshot(), operation = batch();
      if (queueLimit === 8) operation.actions[2]!.id = operation.actions[0]!.id;
      expect(control.apply(packet(control, "too-many-or-reused", operation)).status).toBe(queueLimit === 2 ? "capacity" : "invalid-input");
      expect(control.snapshot()).toEqual(before);
      expect(control.apply(packet(control, "invalid-later", { ...batch(), actions: [batch().actions[0]!, { ...batch().actions[1]!, target: { embodimentId: "missing", contextId: "present" } }] })).status).toBe("blocked");
      expect(control.snapshot()).toEqual(before);
    }
  });

  it("keeps legacy input1.0 and rejects batch injection into its old wire version", () => {
    const control = createActorControl(settings(), { authorize: approval });
    expect(control.apply(packet(control, "legacy-batch", batch(), "1.0.0")).status).toBe("invalid-input");
    const single = batch().actions[0]!;
    const { id: _, ...action } = single;
    const record = accept(control, packet(control, "legacy-command", { kind: "command", commandKind: "direct-action", ...action }, "1.0.0"));
    expect(record.input.version).toBe("1.0.0");
    expect(replayActorControl(settings(), [record])).toEqual(control.snapshot());
  });

  it("requires actual authority, current leases and explicit resume after restore", () => {
    const options = settings(), control = createActorControl(options, { authorize: approval });
    const initial = packet(control, "stale", batch());
    expect(createActorControl(options).apply(initial).status).toBe("unauthorized");
    accept(control, packet(control, "focus", { kind: "focus", target: dream }, "1.0.0"));
    const state = control.snapshot();
    expect(control.apply({ ...initial, expectedRevision: control.view().revision }).status).toBe("stale-lease");
    expect(control.snapshot()).toEqual(state);
    const restored = restoreActorControl(options, state, { authorize: approval });
    expect(restored.apply(packet(restored, "no-auto-work", batch())).status).toBe("resume-required");
    accept(restored, packet(restored, "explicit-resume", { kind: "resume" }, "1.0.0"));
    const current = packet(restored, "expired", { ...batch(), actions: batch().actions.map(action => ({ ...action, target: dream })) });
    current.lease!.expiresAt = current.at - 1;
    const before = restored.snapshot();
    expect(restored.apply(current).status).toBe("expired");
    expect(restored.snapshot()).toEqual(before);
  });

  it("cancels one interrupted delegated generation while retaining all new direct entries", () => {
    const control = createActorControl(settings(), { authorize: approval });
    accept(control, packet(control, "goal", { kind: "command", commandKind: "delegate-goal", intent: "patrol", target: body, phases: [], targetRef: "patrol-region" }, "1.0.0"));
    accept(control, packet(control, "activate", { kind: "activate-goal" }, "1.0.0"));
    const before = control.view();
    accept(control, packet(control, "direct-plan", batch()));
    expect(control.view().taskGeneration).toBe(before.taskGeneration + 1);
    expect(control.view().activeGoal).toBe(null);
    expect(control.snapshot().goals[String(before.activeGoal)]!.status).toBe("cancelled");
    expect(control.snapshot().actor.pending.map(item => item.command.intent)).toEqual(["inspect", "walk", "inspect"]);
  });

  it("does not manufacture takeover consent from a typed or batched request", () => {
    const control = createActorControl(settings(), { authorize: approval });
    const before = control.snapshot();
    expect(control.apply(packet(control, "no-consent", { kind: "takeover", providerId: "npc" }, "1.0.0")).status).toBe("unauthorized");
    expect(control.snapshot()).toEqual(before);
    accept(control, packet(control, "grant", { kind: "grant", grantId: "consent", providerId: "npc", scopeRefs: ["movement"], takeover: true }, "1.0.0"));
    accept(control, packet(control, "npc-plan", batch()));
    expect(Object.values(control.snapshot().work).every(work => work.origin === "npc")).toBe(true);
  });

  it("rejects a later command identity already in the FIFO without leaking earlier batch entries", () => {
    const control = createActorControl(settings(), { authorize: approval });
    accept(control, packet(control, "original", batch()));
    const before = control.snapshot(), next = batch("new");
    next.actions[2]!.id = "occurrence-0";
    expect(control.apply(packet(control, "partial-replay", next)).status).toBe("blocked");
    expect(control.snapshot()).toEqual(before);
    for (const actions of [[], Array.from({ length: 65 }, (_, i) => ({ ...batch().actions[0]!, id: "id-" + i }))]) {
      expect(control.apply(packet(control, "invalid-size", { kind: "commands", actions })).status).toBe("invalid-input");
      expect(control.snapshot()).toEqual(before);
    }
  });

  it("denies an apparently current batch from the wrong chooser or after consent withdrawal", () => {
    const foreign = createActorControl(settings(), { authorize: (input, view) => ({ ...approval(input, view), providerId: "another-player" }) });
    const original = foreign.snapshot();
    expect(foreign.apply(packet(foreign, "foreign-chooser", batch())).status).toBe("unauthorized");
    expect(foreign.snapshot()).toEqual(original);

    const control = createActorControl(settings(), { authorize: approval });
    accept(control, packet(control, "grant", { kind: "grant", grantId: "standing-consent", providerId: "clone", scopeRefs: ["movement"], takeover: true }, "1.0.0"));
    accept(control, packet(control, "earlier-authorised-work", batch()));
    accept(control, packet(control, "withdraw", { kind: "revoke", grantId: "standing-consent" }, "1.0.0"));
    const before = control.snapshot();
    expect(before.mode).toBe("suspended");
    expect(control.apply(packet(control, "current-but-no-rights", batch("new"))).status).toBe("unauthorized");
    expect(control.snapshot()).toEqual(before);
    expect(before.actor.pending).toHaveLength(3);
  });
});
