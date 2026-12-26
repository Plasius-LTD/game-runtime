import { describe, expect, it } from "vitest";
import { actorResourceOwner, createActorControl, restoreActorControl, replayActorControl } from "../src/actor-control.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlRecord, ActorControlSnapshot } from "../src/actor-control.js";
const body = { embodimentId: "body", contextId: "present" };
const dream = { embodimentId: "dream", contextId: "elsewhere" };
function options(worldId: string) {
  return {
    actor: { actorId: "mage", worldId, continuityRef: "continuity", rulesVersion: "v1", authority: { providerId: "player", kind: "player" as const, epoch: 1 }, initialFocus: body, embodiments: [{ id: "body", kind: "physical" as const }, { id: "dream", kind: "nonphysical" as const }], contexts: ["present", "elsewhere"], bindings: [body, dream], queueLimit: 8 },
    policyVersion: "world-fixture", completionProviderId: "completion",
  };
}
type Control = ReturnType<typeof createActorControl>;
function authorize(input: ActorControlInput, view: ReturnType<Control["view"]>): ActorControlDecision {
  const world = ["receipt", "resume"].includes(input.operation.kind);
  return { allowed: true, worldId: input.worldId, actorId: input.actorId, requestId: input.id, policyVersion: "world-fixture", providerId: world ? "world" : view.providerId, decisionProviderId: world ? "world" : view.providerId, source: world ? "world" : view.providerKind, origin: world ? "world" : view.providerKind === "player" ? "direct-player" : view.providerKind, reference: "verified-" + input.id };
}
function input(control: Control, requestId: string, operation: ActorControlOperation): ActorControlInput {
  const v = control.view();
  return { type: "actorControlInput", version: "1.0.0", id: requestId, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at: v.revision + 1, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: v.revision + 100 }, operation };
}
const command = (target = body): ActorControlOperation => ({ kind: "command", commandKind: "direct-action", intent: "cast", target, phases: ["cast"], targetRef: "training-target" });
function accepted(control: Control, request: ActorControlInput) {
  const result = control.apply(request);
  expect(result.status).toBe("accepted");
  if (result.status !== "accepted")
    throw Error("fixture rejection");
  return result;
}
/** A fault-injectable transactional fixture, not a production store or a core permission port. */
function database(initial: ActorControlSnapshot) {
  let actor = structuredClone(initial), balance = 3;
  const effects = new Map<string, string>(), history: ActorControlRecord[] = [];
  return {
    snapshot: () => structuredClone(actor), balance: () => balance, count: () => effects.size, history: () => structuredClone(history),
    commit(before: number, next: ActorControlSnapshot, record: ActorControlRecord, effect?: {
      operationId: string;
      owner: string;
    }, fault?: "before-write" | "lost-ack") {
      if (before !== actor.actor.revision || record.beforeRevision !== before || record.afterRevision !== next.actor.revision)
        return "conflict";
      if (fault === "before-write")
        return "unavailable";
      const cost = effect && !effects.has(effect.operationId) ? 1 : 0;
      if (cost > balance)
        return "blocked";
      // Publish the actor, world balance, idempotency receipt and replay journal together.
      actor = structuredClone(next);
      balance -= cost;
      if (effect)
        effects.set(effect.operationId, effect.owner);
      history.push(structuredClone(record));
      return fault === "lost-ack" ? "uncertain" : "committed";
    },
  };
}
describe.each(["island", "orbital-station"])("actor/world transaction fixture in %s", worldId => {
  it("allows only one competing actor revision to commit and makes the loser reload", () => {
    const config = options(worldId), left = createActorControl(config, { authorize }), right = createActorControl(config, { authorize });
    const db = database(left.snapshot());
    const a = accepted(left, input(left, "left", command())), b = accepted(right, input(right, "right", command()));
    expect(db.commit(a.record.beforeRevision, left.snapshot(), a.record)).toBe("committed");
    expect(db.commit(b.record.beforeRevision, right.snapshot(), b.record)).toBe("conflict");
    expect(db.snapshot().actor.pending.map(p => p.command.commandId)).toEqual(["left"]);
    const reload = restoreActorControl(config, db.snapshot(), { authorize });
    expect(reload.apply(input(reload, "must-resume", command())).status).toBe("resume-required");
    const resumed = accepted(reload, input(reload, "resume-loser", { kind: "resume" }));
    expect(db.commit(resumed.record.beforeRevision, reload.snapshot(), resumed.record)).toBe("committed");
    const next = accepted(reload, input(reload, "new-choice", command()));
    expect(db.commit(next.record.beforeRevision, reload.snapshot(), next.record)).toBe("committed");
    expect(db.snapshot().actor.pending.map(p => p.command.commandId)).toEqual(["left", "new-choice"]);
    expect(db.count()).toBe(0);
  });
  it.each(["before-write", "lost-ack"] as const)("retains a truthful outcome after %s and never spends twice", fault => {
    const config = options(worldId);
    let control = createActorControl(config, { authorize });
    const db = database(control.snapshot());
    for (const [id, op] of [["cast", command()], ["reserve", { kind: "reserve" }]] as const) {
      const result = accepted(control, input(control, id, op));
      expect(db.commit(result.record.beforeRevision, control.snapshot(), result.record)).toBe("committed");
    }
    const operationId = Object.keys(control.snapshot().operations)[0]!;
    const owner = JSON.stringify(actorResourceOwner(worldId, "mage", body, { id: "mana", owner: "actor" }));
    const outcome = input(control, "world-outcome", { kind: "receipt", operationId, phase: "completed", worldRevision: 1, occurredAt: control.snapshot().operations[operationId]!.issuedAt, outcomeRef: "world-cast-receipt" });
    const result = accepted(control, outcome);
    expect(db.commit(result.record.beforeRevision, control.snapshot(), result.record, { operationId, owner }, fault)).toBe(fault === "before-write" ? "unavailable" : "uncertain");
    // Discard speculative local state. Only acknowledged or subsequently read durable state is authoritative.
    control = restoreActorControl(config, db.snapshot(), { authorize });
    if (fault === "lost-ack")
      expect(control.apply(outcome).status).toBe("duplicate");
    else {
      const recovered = accepted(control, outcome);
      expect(db.commit(recovered.record.beforeRevision, control.snapshot(), recovered.record, { operationId, owner })).toBe("committed");
    }
    expect(db.balance()).toBe(2);
    expect(db.count()).toBe(1);
    expect(db.snapshot().actor.pending).toEqual([]);
    expect(replayActorControl(config, db.history())).toEqual(db.snapshot());
  });
  it("shares actor resources between forms without duplicating progression or using a stale focus", () => {
    const config = options(worldId), control = createActorControl(config, { authorize }), db = database(control.snapshot());
    for (const [prefix, target] of [["body", body], ["dream", dream]] as const) {
      if (target === dream) {
        const changed = accepted(control, input(control, "focus-dream", { kind: "focus", target }));
        expect(db.commit(changed.record.beforeRevision, control.snapshot(), changed.record)).toBe("committed");
      }
      const choice = accepted(control, input(control, prefix + "-command", command(target)));
      expect(db.commit(choice.record.beforeRevision, control.snapshot(), choice.record)).toBe("committed");
      const reservation = accepted(control, input(control, prefix + "-reserve", { kind: "reserve" }));
      expect(db.commit(reservation.record.beforeRevision, control.snapshot(), reservation.record)).toBe("committed");
      const operationId = reservation.output!.operationId!;
      const owner = JSON.stringify(actorResourceOwner(worldId, "mage", target, { id: "mana", owner: "actor" }));
      const packet = input(control, prefix + "-receipt", { kind: "receipt", operationId, phase: "completed", worldRevision: 1, occurredAt: control.snapshot().operations[operationId]!.issuedAt, outcomeRef: prefix + "-award" });
      const outcome = accepted(control, packet);
      expect(db.commit(outcome.record.beforeRevision, control.snapshot(), outcome.record, { operationId, owner })).toBe("committed");
      expect(control.apply(packet).status).toBe("duplicate");
    }
    expect(db.balance()).toBe(1);
    expect(db.count()).toBe(2);
    expect(replayActorControl(config, db.history())).toEqual(control.snapshot());
  });
});
