import { describe, expect, it } from "vitest";
import { createActorFoundation } from "../src/actor-foundation.js";
import { createPersistentActor, restorePersistentActor } from "../src/actors.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOperation, ActorControlView } from "../src/actor-control.js";
const body = { embodimentId: "body", contextId: "present" };
const dream = { embodimentId: "dream", contextId: "elsewhere" };
const options = (kind: "player" | "npc" = "player") => ({ actorId: "actor", worldId: "world", continuityRef: "continuity", rulesVersion: "v1", authority: { providerId: kind, kind, epoch: 1 }, embodiments: [{ id: "body", kind: "physical" as const }, { id: "dream", kind: "nonphysical" as const }], contexts: ["present", "elsewhere"], bindings: [body, dream], initialFocus: kind === "player" ? body : null, queueLimit: 4 });
const command = (actor: ReturnType<typeof createActorFoundation>, id: string) => { const v = actor.view(); return { type: "actorCommand", version: "1.0.0", commandId: id, actorId: v.actorId, providerId: v.providerId, authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, expectedRevision: v.revision, ...body, kind: "direct-action", intent: "inspect" }; };
describe("trusted actor lifecycle primitives", () => {
  it("preserves one actor and ordered intentions while authority/focus advance across player and NPC providers", () => {
    const actor = createActorFoundation(options()), original = command(actor, "one");
    actor.submit(original);
    actor.submit(command(actor, "two"));
    const before = actor.snapshot();
    expect(actor.transferAuthority({ expectedRevision: 2, expectedAuthorityEpoch: 1, expectedFocusEpoch: 1, providerId: "npc", kind: "npc", target: null })).toMatchObject({ status: "changed", authorityEpoch: 2, focusEpoch: 2, revision: 3 });
    expect(actor.submit(original)).toEqual({ status: "stale-authority" });
    expect(actor.snapshot().pending).toEqual(before.pending);
    expect(actor.snapshot().continuityRef).toBe(before.continuityRef);
    expect(actor.transferAuthority({ expectedRevision: 3, expectedAuthorityEpoch: 2, expectedFocusEpoch: 2, providerId: "returning-player", kind: "player", target: body })).toMatchObject({ status: "changed", authorityEpoch: 3, focusEpoch: 3, revision: 4 });
    expect(actor.snapshot().pending).toEqual(before.pending);
    expect(actor.view().actorId).toBe("actor");
  });
  it("rejects stale or malformed lifecycle requests without altering a good baseline", () => {
    const actor = createActorFoundation(options()), before = actor.snapshot();
    const valid = { expectedRevision: 0, expectedAuthorityEpoch: 1, expectedFocusEpoch: 1, providerId: "npc", kind: "npc" as const, target: null };
    for (const invalid of [{ ...valid, expectedRevision: 1 }, { ...valid, expectedAuthorityEpoch: 0 }, { ...valid, expectedFocusEpoch: 0 }, { ...valid, providerId: "" }, { ...valid, kind: "invented" }, { ...valid, target: body }, { ...valid, kind: "player", target: { ...body, contextId: "foreign" } }])
      expect(actor.transferAuthority(invalid as never).status).not.toBe("changed");
    expect(actor.snapshot()).toEqual(before);
  });
  it("fences metadata updates and keeps receipt reconciliation private to the trusted controller", () => {
    const actor = createActorFoundation(options());
    actor.submit(command(actor, "one"));
    expect(actor.touch(0).status).toBe("revision-conflict");
    expect(actor.touch(1)).toMatchObject({ status: "changed", revision: 2 });
    actor.transferAuthority({ expectedRevision: 2, expectedAuthorityEpoch: 1, expectedFocusEpoch: 1, providerId: "npc", kind: "npc", target: null });
    expect(actor.settle(1, 3, "committed").status).toBe("stale-authority");
    expect(actor.retire(1, 3)).toMatchObject({ status: "settled", revision: 4 });
    const publicActor = createPersistentActor({ actor: options(), policyVersion: "fixture", completionProviderId: "completion" });
    expect(publicActor).not.toHaveProperty("retire");
    expect(publicActor).not.toHaveProperty("touch");
    expect(publicActor).not.toHaveProperty("transferAuthority");
  });
  it("restores NPC focus history and old NPC queue entries after a player handover", () => {
    const config = (kind: "player" | "npc") => ({ actor: options(kind), policyVersion: "fixture", completionProviderId: "completion" });
    const authorize = (input: ActorControlInput, view: ActorControlView): ActorControlDecision => {
      const source = ["resume", "return-player"].includes(input.operation.kind) ? "world" : view.providerKind;
      const providerId = source === "world" ? "world" : view.providerId;
      return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture", providerId, decisionProviderId: providerId, source, origin: source === "player" ? "direct-player" : source, reference: "proof-" + input.id };
    };
    const apply = (actor: ReturnType<typeof createPersistentActor>, id: string, operation: ActorControlOperation) => {
      const v = actor.view(), at = actor.snapshot().at + 1;
      const result = actor.apply({ type: "actorControlInput", version: "1.0.0", id, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: at + 100 }, operation });
      expect(result.status).toBe("accepted");
    };
    const actor = createPersistentActor(config("npc"), { authorize });
    apply(actor, "npc-choice", { kind: "command", commandKind: "direct-action", intent: "inspect", target: body, phases: ["perform"], targetRef: null });
    apply(actor, "player-handover", { kind: "return-player", providerId: "player", target: body });
    const restored = restorePersistentActor(config("npc"), actor.snapshot(), { authorize });
    apply(restored, "resume-player", { kind: "resume" });
    expect(restored.snapshot().actor.pending[0]!.command.focusEpoch).toBe(0);
    expect(restored.view().focusEpoch).toBe(2);
    expect(restored).not.toHaveProperty("retire");
    const npc = createPersistentActor(config("player"), { authorize });
    apply(npc, "consented-handover", { kind: "grant", grantId: "standing", providerId: "npc", scopeRefs: ["known-actions"], takeover: true });
    const again = restorePersistentActor(config("player"), npc.snapshot(), { authorize });
    apply(again, "resume-npc", { kind: "resume" });
    expect(again.view()).toMatchObject({ authorityEpoch: 3, focusEpoch: 3, focus: null });
  });
});
