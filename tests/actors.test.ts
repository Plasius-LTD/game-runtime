import { describe, expect, it } from "vitest";
import { createPersistentActor, restorePersistentActor } from "../src/actors.js";
import type { ActorFoundationOptions } from "../src/actor-foundation.js";

const options = (): ActorFoundationOptions => ({
  actorId: "traveller", worldId: "reach", rulesVersion: "1.0.0", continuityRef: "private-save",
  authority: { providerId: "player-provider", epoch: 1, kind: "player" },
  embodiments: [{ id: "body", kind: "physical" }, { id: "dream", kind: "nonphysical" }],
  contexts: ["reach", "dream"], bindings: [{ embodimentId: "body", contextId: "reach" }, { embodimentId: "dream", contextId: "dream" }],
  initialFocus: { embodimentId: "body", contextId: "reach" }, queueLimit: 2,
});
function command(actor: ReturnType<typeof createPersistentActor>, commandId = "first") {
  const v = actor.view();
  return { type: "actorCommand", version: "1.0.0", commandId, actorId: v.actorId, providerId: v.providerId,
    authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, expectedRevision: v.revision,
    embodimentId: "body", contextId: "reach", kind: "direct-action", intent: "walk" };
}
describe("persistent actor boundary", () => {
  it("bounds command intent before queuing or restoring work", () => {
    const actor = createPersistentActor(options());
    expect(actor.submit({ ...command(actor), intent: "x".repeat(129) }).status).toBe("invalid-command");
    expect(actor.snapshot().pending).toEqual([]);
  });
  it("requires a revision and keeps old packets rejected after bounded receipts expire", () => {
    const actor = createPersistentActor(options()), first = command(actor);
    const missing = { ...first } as Partial<typeof first>; delete missing.expectedRevision;
    expect(actor.submit(missing).status).toBe("revision-conflict");
    for (let n = 0; n < 40; n++) {
      const input = n === 0 ? first : command(actor, "command-" + n);
      const accepted = actor.submit(input); expect(accepted.status).toBe("accepted");
      if (accepted.status !== "accepted") throw Error("not admitted");
      expect(actor.settle(accepted.sequence, actor.view().revision, "committed").status).toBe("settled");
    }
    expect(actor.snapshot().seenCommandIds.length).toBeLessThanOrEqual(16);
    expect(actor.submit(first).status).toBe("revision-conflict");
    expect(actor.snapshot().pending).toEqual([]);
  });
  it("restores identity and queued work but fences old providers/focus without executing anything", () => {
    const original = createPersistentActor(options()), old = command(original);
    expect(original.submit(old).status).toBe("accepted");
    const snapshot = JSON.parse(JSON.stringify(original.snapshot()));
    const trusted = { ...options(), authority: { ...options().authority, epoch: 2 } };
    const restored = restorePersistentActor(trusted, snapshot);
    expect(restored.view()).toMatchObject({ actorId: "traveller", authorityEpoch: 2, focusEpoch: 2, revision: 2 });
    expect(restored.snapshot().pending).toHaveLength(1);
    expect(restored.submit(old).status).toBe("stale-authority");
    expect(restored.settle(1, restored.view().revision, "committed").status).toBe("stale-authority");
    expect(restored.settle(1, restored.view().revision, "cancelled").status).toBe("settled");
    expect(restored.submit(command(restored, "fresh")).status).toBe("accepted");
    expect(original.snapshot()).toEqual(snapshot);
  });
  it("fences settlement order, revision and a focus that has since returned", () => {
    const actor = createPersistentActor(options());actor.submit(command(actor));actor.submit(command(actor, "second"));
    expect(actor.settle(2, actor.view().revision, "committed").status).toBe("not-head");
    expect(actor.settle(1, 0, "committed").status).toBe("revision-conflict");
    actor.moveFocus(1, { embodimentId: "dream", contextId: "dream" });actor.moveFocus(2, { embodimentId: "body", contextId: "reach" });
    expect(actor.settle(1, actor.view().revision, "committed").status).toBe("stale-focus");
    expect(actor.settle(1, actor.view().revision, "cancelled").status).toBe("settled");
  });
  it("rejects incomplete/oversized/foreign snapshots and authority reuse", () => {
    const actor = createPersistentActor(options());actor.submit(command(actor));
    const raw = actor.snapshot(), trusted = { ...options(), authority: { ...options().authority, epoch: 2 } };
    const cases = [null, [], { ...raw, version: "2.0.0" }, { ...raw, extra: true }, { ...raw, actorId: "other" },
      { ...raw, worldId: "other" }, { ...raw, continuityRef: "other" }, { ...raw, rulesVersion: "other" },
      { ...raw, revision: -1 }, { ...raw, focusEpoch: NaN }, { ...raw, seenCommandIds: Array(17).fill("repeat") },
      { ...raw, pending: [...raw.pending, ...raw.pending] }, { ...raw, adapters: {} }];
    for (const invalid of cases) expect(() => restorePersistentActor(trusted, invalid)).toThrow("invalid-actor-snapshot");
    expect(() => restorePersistentActor(options(), raw)).toThrow("invalid-actor-snapshot");
  });
  it("rejects malformed topology, focus, receipts and queued authority while preserving the original baseline", () => {
    const actor = createPersistentActor(options());actor.submit(command(actor));const original = actor.snapshot();
    const trusted = { ...options(), authority: { ...options().authority, epoch: 2 } };
    const variants: ((s: { -readonly [K in keyof typeof original]: (typeof original)[K] }) => void)[] = [
      s => { s.contexts = [] as never; },
      s => { s.authority = null as never; },
      s => { s.focusEpoch = 0 as never; },
      s => { s.focusEpoch = Number.MAX_SAFE_INTEGER as never; },
      s => { s.focus = { embodimentId: "foreign", contextId: "reach" } as never; },
      s => { s.seenCommandIds = [""] as never; },
      s => { s.seenCommandIds = [] as never; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, type: "foreign" } as never; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, expectedRevision: 1 }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, actorId: "foreign" }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, authorityEpoch: 2 }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, providerId: "foreign" }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, focusEpoch: 2 }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, focusEpoch: 0 }; },
      s => { s.pending[0]!.command = { ...s.pending[0]!.command, embodimentId: "foreign" }; },
    ];
    for (const mutate of variants) { const snapshot = structuredClone(original);mutate(snapshot);expect(() => restorePersistentActor(trusted, snapshot)).toThrow("invalid-actor-snapshot"); }
    expect(actor.snapshot()).toEqual(original);
  });
  it("restores non-player and unfocused baselines without inventing player focus", () => {
    const npcOptions = { ...options(), initialFocus: null, authority: { providerId: "npc-provider", kind: "npc" as const, epoch: 1 } };
    const actor = createPersistentActor(npcOptions), snapshot = actor.snapshot(), trusted = { ...npcOptions, authority: { ...npcOptions.authority, epoch: 2 } };
    expect(restorePersistentActor(trusted, snapshot).view()).toMatchObject({ focus: null, focusEpoch: 1, authorityEpoch: 2 });
    for (const invalid of [{ ...snapshot, focusEpoch: -1 }, { ...snapshot, focus: { embodimentId: "body", contextId: "reach" } }]) expect(() => restorePersistentActor(trusted, invalid)).toThrow("invalid-actor-snapshot");
    const player = createPersistentActor(options());player.moveFocus(1, null);expect(restorePersistentActor({ ...options(), authority: { ...options().authority, epoch: 2 } }, player.snapshot()).view().focus).toBeNull();
  });

});
