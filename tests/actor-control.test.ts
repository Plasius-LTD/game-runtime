import { describe, expect, it, vi } from "vitest";
import { createActorControl, replayActorControl, restoreActorControl, actorResourceOwner } from "../src/actor-control.js";
import type { ActorControlInput, ActorControlOperation, ActorControlRecord, ActorControlDecision } from "../src/actor-control.js";
const body = { embodimentId: "body", contextId: "present" };
const dream = { embodimentId: "dream", contextId: "elsewhere" };
const settings = (worldId = "island") => ({
  actor: { actorId: "actor", worldId, rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 }, embodiments: [{ id: "body", kind: "physical" as const }, { id: "dream", kind: "nonphysical" as const }], contexts: ["present", "elsewhere"], bindings: [body, dream], initialFocus: body, queueLimit: 8 },
  policyVersion: "fixture-v1", completionProviderId: "completion", maxReceipts: 16,
});
type Control = ReturnType<typeof createActorControl>;
function approval(input: ActorControlInput, view: ReturnType<Control["view"]>): ActorControlDecision {
  const kind = input.operation.kind;
  const source = ["receipt", "disconnect", "absence-upgrade", "resume", "goal-done", "archive"].includes(kind) ? "world"
    : kind === "plan" ? "delegated" : kind === "takeover" ? "world"
      : ["grant", "revoke", "return-player"].includes(kind) ? "player" : view.providerKind;
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture-v1", providerId: source === "player" ? "player" : source === "world" ? "world" : view.providerId, source, origin: source === "player" ? "direct-player" : source === "delegated" ? "delegated-ai" : source, decisionProviderId: source === "delegated" ? "planner" : source === "world" ? "world" : source === "player" ? "player" : view.providerId, reference: "approval-" + input.id };
}
function fixture(world = "island") {
  const authorize = vi.fn(approval), control = createActorControl(settings(world), { authorize });
  let sequence = 0, at = 0;
  const records: ActorControlRecord[] = [];
  const packet = (operation: ActorControlOperation, overrides: Partial<ActorControlInput> = {}): ActorControlInput => {
    const v = control.view();
    const time = overrides.at ?? at + 1;
    at = Math.max(at, time);
    return { type: "actorControlInput", version: "1.0.0", id: "request-" + ++sequence, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at: time, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: time + 100 }, operation, ...overrides };
  };
  const apply = (operation: ActorControlOperation, overrides: Partial<ActorControlInput> = {}) => control.apply(packet(operation, overrides));
  const accept = (operation: ActorControlOperation, overrides: Partial<ActorControlInput> = {}) => {
    const result = apply(operation, overrides);
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted")
      throw Error("not accepted");
    records.push(result.record);
    expect(restoreActorControl(settings(world), control.snapshot()).snapshot()).toEqual(control.snapshot());
    return result;
  };
  return { control, authorize, packet, apply, accept, records };
}
const action = (intent = "inspect", phases = ["perform"]) => ({ kind: "command" as const, commandKind: "direct-action" as const, intent, target: body, phases, targetRef: null });
function operationId(result: ReturnType<Control["apply"]>) {
  if (result.status !== "accepted" || typeof result.output?.operationId !== "string")
    throw Error("missing operation");
  return result.output.operationId;
}
const receipt = (control: Control, id: string, phase: "started" | "completed" | "failed" | "not-started" | "uncertain", worldRevision: number, occurredAt = control.snapshot().operations[id]?.issuedAt ?? control.snapshot().at) => ({ kind: "receipt" as const, operationId: id, phase, worldRevision, occurredAt, outcomeRef: "world-" + worldRevision });
describe("actor control and accepted outcome replay", () => {
  it.each(["island", "station"])("preserves FIFO repetitions and distinguishes replay from a changed request in %s", world => {
    const f = fixture(world), input = f.packet(action("inspect"));
    const accepted = f.control.apply(input);
    expect(accepted.status).toBe("accepted");
    const before = f.control.snapshot();
    expect(f.control.apply(input).status).toBe("duplicate");
    expect(f.control.snapshot()).toEqual(before);
    expect(f.control.apply({ ...input, operation: action("different") }).status).toBe("conflict");
    f.accept(action("walk"));
    f.accept(action("inspect"));
    expect(f.control.snapshot().actor.pending.map(e => e.command.intent)).toEqual(["inspect", "walk", "inspect"]);
  });
  it("denies missing, model-derived or unavailable authority before any state change", () => {
    const f = fixture(), input = f.packet(action());
    const denied = createActorControl(settings());
    const before = denied.snapshot();
    expect(denied.apply(input).status).toBe("unauthorized");
    expect(denied.snapshot()).toEqual(before);
    f.authorize.mockImplementation(() => { throw Error("private authority diagnostic"); });
    expect(f.control.apply(input).status).toBe("unauthorized");
    f.authorize.mockImplementation(() => ({ ...approval(input, f.control.view()), source: "model" as never }));
    expect(f.control.apply(input).status).toBe("unauthorized");
    expect(f.control.snapshot()).toEqual(before);
  });
  it("keeps standing consent until cancellation and permits authorized NPC actions without repeated player approval", () => {
    const f = fixture();
    f.accept({ kind: "grant", grantId: "grant", providerId: "npc", scopeRefs: ["known-actions"], takeover: true });
    expect(f.control.view()).toMatchObject({ mode: "temporary-npc", providerId: "npc" });
    f.accept(action("inspect"), { at: 100000 });
    expect(f.control.snapshot().consent?.active).toBe(true);
    f.accept({ kind: "absence-upgrade", grantId: "grant", ruleRef: "absence-rule" }, { at: 100001 });
    expect(f.control.view().mode).toBe("full-npc");
    const unchanged = f.control.snapshot();
    expect(f.apply({ kind: "absence-upgrade", grantId: "grant", ruleRef: "absence-rule" }, { at: 100002 }).status).toBe("duplicate");
    expect(f.control.snapshot()).toEqual(unchanged);
    f.accept({ kind: "revoke", grantId: "grant" }, { at: 100003 });
    expect(f.control.snapshot().consent?.active).toBe(false);
    expect(f.apply(action("new-work"), { at: 100004 }).status).not.toBe("accepted");
    expect(f.apply({ kind: "absence-upgrade", grantId: "grant", ruleRef: "absence-rule" }, { at: 100005 }).status).not.toBe("accepted");
  });
  it("does not allow an NPC to manufacture player consent", () => {
    const f = fixture();
    f.authorize.mockImplementation((input, view) => ({ ...approval(input, view), source: "npc" }));
    expect(f.apply({ kind: "grant", grantId: "forged", providerId: "npc", scopeRefs: ["known-actions"], takeover: true }).status).toBe("unauthorized");
    expect(f.control.snapshot().consent).toBeNull();
  });
  it("cancels delegated work on direct input, rejects old plans and never resumes that goal automatically", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!, lease = f.packet(action()).lease;
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "planned-one", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] });
    f.accept(action("wait"));
    expect(f.control.snapshot().goals[String(goal)]!.status).toBe("cancelled");
    expect(f.apply({ kind: "plan", goalSequence: goal, actions: [{ id: "late", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] }, { lease }).status).not.toBe("accepted");
    f.accept({ kind: "reserve" });
    expect(f.control.snapshot().actor.pending.map(e => e.command.intent)).toEqual(["wait"]);
  });
  it("retains a goal through handover but requires fresh reassessment before extending its plan", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    f.accept({ kind: "grant", grantId: "grant", providerId: "npc", scopeRefs: ["known-actions"], takeover: true });
    expect(f.control.snapshot().goals[String(goal)]!.status).toBe("needs-reassessment");
    expect(f.apply({ kind: "plan", goalSequence: goal, actions: [{ id: "unassessed", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] }).status).not.toBe("accepted");
    f.accept({ kind: "reassess-goal", goalSequence: goal });
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "reassessed", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] });
    expect(f.control.snapshot().actor.pending).toHaveLength(1);
  });
  it("lets a returning authorized player take control and submit the first action atomically", () => {
    const f = fixture();
    f.accept({ kind: "grant", grantId: "grant", providerId: "npc", scopeRefs: ["known-actions"], takeover: true });
    const old = f.packet(action("stale"));
    f.accept({ kind: "return-player", providerId: "player", target: body, command: { id: "return-action", intent: "inspect", target: body, phases: ["perform"], targetRef: null } });
    expect(f.control.view()).toMatchObject({ mode: "player", providerId: "player" });
    expect(f.control.snapshot().actor.pending.map(e => e.command.commandId)).toEqual(["return-action"]);
    expect(f.control.apply(old).status).not.toBe("accepted");
  });
  it("finishes only proven-underway A after disconnect, retaining B/C in order without granting takeover", () => {
    const f = fixture();
    f.accept(action("A", ["begin", "finish"]));
    f.accept(action("B"));
    f.accept(action("C"));
    const a = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, a, "started", 1));
    const disconnect = f.packet({ kind: "disconnect" });
    expect(f.control.apply(disconnect).status).toBe("accepted");
    const epoch = f.control.view().authorityEpoch;
    expect(f.control.apply(disconnect).status).toBe("duplicate");
    expect(f.control.view().authorityEpoch).toBe(epoch);
    expect(f.control.view().mode).toBe("completion-only");
    expect(f.control.snapshot().consent).toBeNull();
    expect(f.apply(action("new-work")).status).not.toBe("accepted");
    f.accept(receipt(f.control, a, "completed", 2));
    const second = operationId(f.accept({ kind: "reserve" }));
    expect(second).not.toBe(a);
    f.accept(receipt(f.control, second, "started", 1));
    const complete = f.packet(receipt(f.control, second, "completed", 2));
    expect(f.control.apply(complete).status).toBe("accepted");
    const before = f.control.snapshot();
    expect(f.control.apply(complete).status).toBe("duplicate");
    expect(f.control.snapshot()).toEqual(before);
    expect(f.control.view().mode).toBe("disconnected");
    expect(f.apply({ kind: "reserve" }).status).not.toBe("accepted");
    expect(f.control.snapshot().actor.pending.map(e => e.command.intent)).toEqual(["B", "C"]);
  });
  it("does not start merely reserved or uncertain work after disconnect", () => {
    const f = fixture();
    f.accept(action("A"));
    f.accept(action("B"));
    const a = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, a, "uncertain", 1));
    f.accept({ kind: "disconnect" });
    expect(f.control.view().mode).toBe("disconnected");
    expect(f.apply({ kind: "reserve" }).status).not.toBe("accepted");
    expect(f.control.snapshot().actor.pending).toHaveLength(2);
    f.accept(receipt(f.control, a, "completed", 2));
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("B");
    expect(f.apply({ kind: "reserve" }).status).not.toBe("accepted");
  });
  it("accepts late proof of prior start but does not grant completion from a post-disconnect start", () => {
    for (const afterDisconnect of [false, true]) {
      const f = fixture();f.accept(action("A", ["one", "two"]));const a = operationId(f.accept({ kind: "reserve" }));const issuedAt = f.control.snapshot().operations[a]!.issuedAt;f.accept({ kind: "disconnect" });
      f.accept(receipt(f.control, a, "started", 1, afterDisconnect ? 100 : issuedAt), { at: 101 });expect(f.control.view().mode).toBe(afterDisconnect ? "disconnected" : "completion-only");
    }
  });
  it("fences the completion owner on reconnect while reconciling the old operation once", () => {
    const f = fixture();
    f.accept(action("A"));
    f.accept(action("B"));
    const a = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, a, "started", 1));
    f.accept({ kind: "disconnect" });
    const oldLease = f.packet(action()).lease;
    f.accept({ kind: "return-player", providerId: "player", target: body });
    expect(f.apply({ kind: "reserve" }, { lease: oldLease }).status).not.toBe("accepted");
    f.accept(receipt(f.control, a, "completed", 2));
    expect(f.control.snapshot().actor.pending.map(e => e.command.intent)).toEqual(["B"]);
    expect(f.control.view().providerId).toBe("player");
  });
  it("rejects expired proposals and old focus even after returning to the same body", () => {
    const f = fixture(), old = f.packet(action());
    f.accept({ kind: "focus", target: dream });
    f.accept({ kind: "focus", target: body });
    expect(f.apply(action(), { lease: old.lease }).status).not.toBe("accepted");
    const expired = f.packet(action());
    expect(f.control.apply({ ...expired, lease: { ...expired.lease!, expiresAt: expired.at - 1 } }).status).toBe("expired");
  });
  it("replays accepted input/outcomes without policy or world calls and resumes restored state explicitly", () => {
    const f = fixture();
    f.accept(action());
    const a = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, a, "started", 1));
    f.accept(receipt(f.control, a, "completed", 2));
    const expected = f.control.snapshot(), calls = f.authorize.mock.calls.length;
    expect(replayActorControl(settings(), f.records)).toEqual(expected);
    expect(f.authorize).toHaveBeenCalledTimes(calls);
    const restored = restoreActorControl(settings(), expected, { authorize: approval });
    const request = f.packet(action("after-restore"));
    expect(restored.apply(request).status).toBe("resume-required");
    expect(restored.apply(f.packet({ kind: "resume" })).status).toBe("accepted");
    expect(restored.view().authorityEpoch).toBeGreaterThan(expected.actor.authority.epoch);
    expect(restored.snapshot().actor.pending).toEqual(expected.actor.pending);
    expect(() => replayActorControl(settings(), [{ ...f.records[0]!, afterRevision: 100 }])).toThrow();
    expect(() => restoreActorControl(settings(), { ...expected, version: "unknown" })).toThrow();
  });
  it("uses explicit per-resource owners rather than duplicating actor resources between forms", () => {
    const actor = { id: "mana", owner: "actor" as const }, form = { id: "health", owner: "embodiment" as const }, context = { id: "reserve", owner: "context" as const };
    expect(actorResourceOwner("world", "actor", body, actor)).toEqual(actorResourceOwner("world", "actor", dream, actor));
    expect(actorResourceOwner("world", "actor", body, form)).not.toEqual(actorResourceOwner("world", "actor", dream, form));
    expect(actorResourceOwner("world", "actor", body, context)).not.toEqual(actorResourceOwner("world", "actor", dream, context));
    expect(actorResourceOwner("world", "actor-one", body, form)).not.toEqual(actorResourceOwner("world", "actor-two", body, form));
  });
  it("rejects cross-world replay even when actor IDs and policy labels coincide", () => {
    const f = fixture("island");
    f.accept(action());
    expect(() => replayActorControl(settings("station"), f.records)).toThrow();
  });
  it("rejects corrupted control metadata and impossible consent modes without replacing a good checkpoint", () => {
    const f = fixture();
    f.accept(action());
    const saved = f.control.snapshot(), key = String(saved.actor.pending[0]!.sequence);
    const variants = [
      { ...saved, mode: "full-npc" },
      { ...saved, activeGoal: 999 },
      { ...saved, actor: { ...saved.actor, pending: [{ ...saved.actor.pending[0], command: { ...saved.actor.pending[0]!.command, actorId: "foreign" } }] } },
      { ...saved, work: { ...saved.work, [key]: { ...saved.work[key], target: { ...body, contextId: "foreign" } } } },
      { ...saved, work: { ...saved.work, [key]: { ...saved.work[key], step: 999 } } },
      { ...saved, receipts: [{ ...saved.receipts[0], fingerprint: "invalid" }] },
    ];
    for (const invalid of variants)
      expect(() => restoreActorControl(settings(), invalid)).toThrow();
    expect(f.control.snapshot()).toEqual(saved);
  });
  it("prevents authority callbacks from re-entering a transition or replacing its baseline", () => {
    const f = fixture();
    let nested: ReturnType<Control["apply"]> | undefined;
    f.authorize.mockImplementationOnce((input, view) => { nested = f.control.apply({ ...input, id: "nested" }); return approval(input, view); });
    f.accept(action());
    expect(nested?.status).toBe("revision-conflict");
    expect(f.control.snapshot().actor.pending).toHaveLength(1);
    const before = f.control.snapshot();
    f.authorize.mockImplementationOnce(() => { f.control.load(before); throw Error("unreachable"); });
    expect(f.apply(action()).status).toBe("unauthorized");
    expect(f.control.snapshot()).toEqual(before);
  });
  it("requires explicit pure migrations and never mutates the retained source on failure", () => {
    const f = fixture(), source = { ...f.control.snapshot(), version: "legacy" };
    const saved = structuredClone(source);
    expect(() => restoreActorControl(settings(), source)).toThrow();
    expect(() => restoreActorControl(settings(), source, {}, { legacy: () => { throw Error("private migration detail"); } })).toThrow("invalid-actor-control-snapshot");
    const restored = restoreActorControl(settings(), source, {}, { legacy: old => ({ ...(old as typeof source), version: "1.2.0" }) });
    expect(restored.snapshot().version).toBe("1.2.0");
    expect(source).toEqual(saved);
  });
  it("retries a proven-not-started operation under the same identity and ignores its old acknowledgement", () => {
    const f = fixture();
    f.accept(action());
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "not-started", 1));
    expect(operationId(f.accept({ kind: "reserve" }))).toBe(id);
    const before = f.control.snapshot();
    expect(f.apply(receipt(f.control, id, "not-started", 1)).status).toBe("duplicate");
    expect(f.control.snapshot()).toEqual(before);
    f.accept(receipt(f.control, id, "started", 2));
    f.accept(receipt(f.control, id, "completed", 3));
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });
  it("does not label a world-created command as a direct player choice", () => {
    const f = fixture();
    f.authorize.mockImplementation((input, view) => ({ ...approval(input, view), source: "world", origin: "world", providerId: "world", decisionProviderId: "world" }));
    expect(f.apply({ kind: "return-player", providerId: "player", target: body, command: { id: "forged-player-choice", intent: "inspect", target: body, phases: ["perform"], targetRef: null } }).status).toBe("unauthorized");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });
  it("cancels queue occurrences explicitly while preserving an already-issued outcome", () => {
    const f = fixture();
    f.accept(action("A"));
    f.accept(action("B"));
    f.accept(action("A"));
    const issued = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, issued, "started", 1));
    const [a, b] = f.control.snapshot().actor.pending.map(e => e.sequence);
    f.accept({ kind: "cancel", sequences: [a!, b!], reasonRef: "player-stop" });
    expect(f.apply({ kind: "reserve" }).status).toBe("reconcile-required");
    f.accept(receipt(f.control, issued, "completed", 2));
    f.accept({ kind: "reserve" });
    expect(f.control.snapshot().actor.pending.map(e => e.command.intent)).toEqual(["A"]);
    expect(operationId(f.accept({ kind: "reserve" }))).not.toBe(issued);
  });
  it("never cancels a repeated phrase merely because another occurrence was cancelled", () => {
    const f = fixture();
    f.accept(action("A"));
    f.accept(action("A"));
    const [first, second] = f.control.snapshot().actor.pending;
    f.accept({ kind: "cancel", sequences: [first!.sequence], reasonRef: "skip-first" });
    f.accept({ kind: "reserve" });
    expect(f.control.snapshot().actor.pending.map(e => e.sequence)).toEqual([second!.sequence]);
    expect(f.accept({ kind: "reserve" }).output?.commandSequence).toBe(second!.sequence);
  });
  it("archives only reconciled terminal history, unblocking capacity without reusing an identity", () => {
    const options = { ...settings(), maxOperations: 1 }, control = createActorControl(options, { authorize: approval });
    let number = 0;
    const apply = (operation: ActorControlOperation) => { const v = control.view(); return control.apply({ type: "actorControlInput", version: "1.0.0", id: "archive-test-" + ++number, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at: number, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: number + 1 }, operation }); };
    expect(apply(action()).status).toBe("accepted");
    const first = operationId(apply({ kind: "reserve" }));
    expect(apply({ kind: "archive", operationIds: [first], goalSequences: [], archiveRef: "journal-page-1" }).status).toBe("blocked");
    expect(apply(receipt(control, first, "completed", 1)).status).toBe("accepted");
    expect(apply(action()).status).toBe("accepted");
    expect(apply({ kind: "reserve" }).status).toBe("capacity");
    expect(apply({ kind: "archive", operationIds: [first], goalSequences: [], archiveRef: "journal-page-1" }).status).toBe("accepted");
    expect(control.snapshot().archiveRef).toBe("journal-page-1");
    const next = operationId(apply({ kind: "reserve" }));
    expect(next).not.toBe(first);
    expect(apply(receipt(control, first, "completed", 1)).status).toBe("reconcile-required");
    expect(restoreActorControl(options, control.snapshot()).snapshot()).toEqual(control.snapshot());
  });
  it("bounds replay pages, requires the matching baseline and rejects changed policies or lineage", () => {
    const f = fixture();
    for (let n = 0; n < 8; n++) {
      f.accept(action("A"));
      const id = operationId(f.accept({ kind: "reserve" }));
      f.accept(receipt(f.control, id, "completed", 1));
    }
    const baseline = replayActorControl(settings(), f.records.slice(0, 12));
    expect(replayActorControl(settings(), f.records.slice(12), baseline)).toEqual(f.control.snapshot());
    expect(() => replayActorControl({ ...settings(), maxOperations: 1 }, f.records)).toThrow();
    expect(() => replayActorControl({ ...settings(), actor: { ...settings().actor, continuityRef: "other" } }, f.records)).toThrow();
    expect(() => replayActorControl(settings(), [...f.records, ...f.records])).toThrow();
    expect(() => replayActorControl(settings(), Array(257).fill(f.records[0]))).toThrow();
    expect(() => restoreActorControl({ ...settings(), maxGoals: 1 }, baseline)).toThrow();
  });
  it("keeps one stable operation uncertain until a real world receipt resolves it", () => {
    const f = fixture();
    f.accept(action("A"));
    f.accept(action("B"));
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "started", 1));
    f.accept(receipt(f.control, id, "uncertain", 2));
    const saved = f.control.snapshot();
    expect(f.apply({ kind: "reserve" }).status).toBe("reconcile-required");
    expect(f.apply(receipt(f.control, id, "not-started", 3)).status).toBe("conflict");
    expect(f.control.snapshot()).toEqual(saved);
    f.accept(receipt(f.control, id, "completed", 3));
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("B");
    expect(f.apply(receipt(f.control, id, "failed", 4)).status).toBe("conflict");
    expect(f.apply(receipt(f.control, id, "started", 1)).status).toBe("conflict");
  });
  it("binds operation identity to the world and keeps the accepted chooser through completion AI", () => {
    const left = fixture("island"), right = fixture("station");
    left.accept(action());
    right.accept(action());
    const id = operationId(left.accept({ kind: "reserve" }));
    expect(id).not.toBe(operationId(right.accept({ kind: "reserve" })));
    left.accept(receipt(left.control, id, "started", 1));
    left.accept({ kind: "disconnect" });
    const result = left.accept(receipt(left.control, id, "completed", 2));
    expect(result.output).toMatchObject({ source: "player", origin: "direct-player", decisionProviderId: "player", originProviderId: "player" });
  });
  it("rejects malformed and oversized requests without invoking authority or changing state", () => {
    const f = fixture(), valid = f.packet(action()), before = f.control.snapshot();
    let getters = 0;
    const getter = Object.defineProperty({}, "type", { get() { getters++; return "actorControlInput"; }, enumerable: true });
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    for (const value of [null, [], {}, getter, cycle, { ...valid, extra: true }, { ...valid, at: -1 }, { ...valid, at: Number.MAX_SAFE_INTEGER + 1 }, { ...valid, operation: action("x".repeat(129)) }, { ...valid, operation: { ...action(), phases: Array(65).fill("phase") } }, { ...valid, lease: { ...valid.lease, extra: 1 } }, { ...valid, id: "__proto__" }, { ...valid, operation: { ...action(), target: { ...body, extra: true } } }])
      expect(f.control.apply(value).status).toBe("invalid-input");
    expect(getters).toBe(0);
    expect(f.authorize).not.toHaveBeenCalled();
    expect(f.control.snapshot()).toEqual(before);
  });
  it.each(["authorityEpoch", "focusEpoch", "taskGeneration", "consentEpoch"] as const)("fences a stale %s independently", key => {
    const f = fixture();
    const input = f.packet(action());
    expect(f.control.apply({ ...input, lease: { ...input.lease!, [key]: input.lease![key] + 1 } }).status).toBe("stale-lease");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });
  it("rolls back an entire oversized plan and keeps a previously admitted direct interruption cancelled", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    const before = f.control.snapshot();
    expect(f.apply({ kind: "plan", goalSequence: goal, actions: Array.from({ length: 9 }, (_, n) => ({ id: "step-" + n, intent: "inspect", target: body, phases: ["perform"], targetRef: null })) }).status).toBe("capacity");
    expect(f.control.snapshot()).toEqual(before);
    f.accept(action("unavailable-action"));
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "failed", 1));
    expect(f.control.snapshot().goals[String(goal)]!.status).toBe("cancelled");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });
  it("completes and archives goals only after their work and operation references are retired", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "study-step", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] });
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "completed", 1));
    f.accept({ kind: "goal-done", goalSequence: goal, outcomeRef: "understood" });
    expect(f.apply({ kind: "archive", operationIds: [], goalSequences: [goal], archiveRef: "history" }).status).toBe("blocked");
    f.accept({ kind: "archive", operationIds: [id], goalSequences: [goal], archiveRef: "history" });
    expect(f.control.snapshot().goals).toEqual({});
    expect(replayActorControl(settings(), f.records)).toEqual(f.control.snapshot());
  });
  it("keeps snapshots and projections detached and excludes private continuity from cognitive routing", () => {
    const f = fixture();
    f.accept(action());
    const snapshot = f.control.snapshot();
    snapshot.work["1"]!.intent = "changed";
    snapshot.actor.pending[0]!.command.intent = "changed";
    const view = f.control.view();
    Object.assign(view.focus!, { embodimentId: "changed" });
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("inspect");
    expect(f.control.view().focus).toEqual(body);
    for (const key of ["continuityRef", "work", "receipts", "goals", "operations", "consent"])
      expect(f.control.view()).not.toHaveProperty(key);
  });
  it("keeps NPC and scripted actors on the same contracts without manufacturing a player association", () => {
    for (const kind of ["npc", "script"] as const) {
      const options = settings();
      const control = createActorControl({ ...options, actor: { ...options.actor, authority: { providerId: "native", kind, epoch: 0 }, initialFocus: null } }, { authorize: approval });
      const v = control.view();
      const input: ActorControlInput = { type: "actorControlInput", version: "1.0.0", id: "native-command", actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at: 1, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: 0, consentEpoch: 0, expiresAt: 2 }, operation: action() };
      expect(control.apply(input).status).toBe("accepted");
      expect(control.view().mode).toBe("autonomous");
      expect(control.snapshot().playerAssociated).toBe(false);
    }
  });
  it("cannot use an evicted transport receipt or an old writer revision to readmit an action", () => {
    const f = fixture();
    const old = f.packet(action());
    expect(f.control.apply(old).status).toBe("accepted");
    for (let n = 0; n < 20; n++) {
      const id = operationId(f.accept({ kind: "reserve" }));
      f.accept(receipt(f.control, id, "completed", 1));
      f.accept(action());
    }
    expect(f.control.snapshot().receipts.some(r => r.id === old.id)).toBe(false);
    expect(f.control.apply(old).status).toBe("revision-conflict");
  });
  it("supports a separate consent grant then takeover, but rejects unsafe lifecycle changes", () => {
    const f = fixture();
    expect(f.apply({ kind: "takeover", providerId: "npc" }).status).toBe("unauthorized");
    f.accept({ kind: "grant", grantId: "consent", providerId: "npc", scopeRefs: ["all-authorized", "all-authorized"] });
    f.accept({ kind: "takeover", providerId: "npc" });
    expect(f.control.view().mode).toBe("temporary-npc");
    expect(f.apply({ kind: "grant", grantId: "new-provider", providerId: "other-npc", scopeRefs: ["all"] }).status).toBe("blocked");
    f.accept({ kind: "revoke", grantId: "consent" });
    expect(f.control.view().mode).toBe("suspended");
    expect(f.apply(action()).status).toBe("unauthorized");
    expect(f.apply({ kind: "revoke", grantId: "consent" }).status).toBe("blocked");
    f.accept({ kind: "return-player", providerId: "player", target: body });
    f.accept({ kind: "focus", target: body });
    f.accept({ kind: "focus", target: null });
    expect(f.apply(action()).status).toBe("blocked");
  });
  it("rejects invalid control policies and resource identities", () => {
    for (const option of [{ policyVersion: "" }, { completionProviderId: "" }, { maxReceipts: 0 }, { maxOperations: 4097 }, { maxGoals: 1.5 }, { replayPageSize: -1 }])
      expect(() => createActorControl({ ...settings(), ...option })).toThrow("invalid-actor-control-options");
    expect(() => actorResourceOwner("", "actor", body, { id: "mana", owner: "actor" })).toThrow("invalid-actor-resource");
  });
  it("rejects unsupported operations, non-JSON values and overdeep or oversized payloads", () => {
    const f = fixture(), packet = f.packet(action());
    let deep: unknown = {};
    for (let n = 0; n < 18; n++)
      deep = { inner: deep };
    const symbol = { ...packet, [Symbol("foreign")]: true };
    const huge = Object.fromEntries(Array.from({ length: 20001 }, (_, n) => [String(n), 0]));
    for (const operation of [null, { kind: "unknown" }, {}, new Date(), { ...action(), phases: ["perform", undefined] }])
      expect(f.control.apply({ ...packet, operation }).status).toBe("invalid-input");
    for (const value of [symbol, { ...packet, extra: deep }, { ...packet, extra: huge }, { ...packet, extra: "x".repeat(262145) }, { ...packet, at: Infinity }, { ...packet, extra: () => 0 }])
      expect(f.control.apply(value).status).toBe("invalid-input");
  });
  it("fails closed on counter exhaustion, receipt conflict and stale decision identities", () => {
    const f = fixture();
    f.accept(action());
    const source = f.control.snapshot();
    const controller = restoreActorControl(settings(), { ...source, taskGeneration: Number.MAX_SAFE_INTEGER }, { authorize: approval });
    expect(controller.apply(f.packet({ kind: "resume" })).status).toBe("capacity");
    expect(controller.snapshot().actor.revision).toBe(source.actor.revision);
    for (const patch of [{ allowed: false }, { worldId: "foreign" }, { requestId: "foreign" }, { policyVersion: "foreign" }, { providerId: "foreign" }]) {
      const g = fixture();
      g.authorize.mockImplementation((input, view) => ({ ...approval(input, view), ...patch }));
      expect(g.apply(action()).status).toBe("unauthorized");
    }
    f.accept(action());
    const id = operationId(f.accept({ kind: "reserve" }));
    expect(f.apply(receipt(f.control, id, "completed", 1, 999)).status).toBe("invalid-input");
    expect(f.apply(receipt(f.control, "unknown", "completed", 1)).status).toBe("reconcile-required");
  });
  it("validates all private checkpoint metadata before accepting a replacement", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "study-step", intent: "inspect", target: body, phases: ["one", "two"], targetRef: "target" }] });
    const operation = operationId(f.accept({ kind: "reserve" }));
    const source = f.control.snapshot();
    const work = String(source.actor.pending[0]!.sequence), g = String(goal);
    const reject = (mutate: (saved: typeof source) => void) => { const saved = structuredClone(source); mutate(saved); expect(() => restoreActorControl(settings(), saved)).toThrow("invalid-actor-control-snapshot"); expect(f.control.snapshot()).toEqual(source); };
    reject(s => { s.archiveRef = ""; });
    reject(s => { s.at = -1; });
    reject(s => { s.mode = "full-npc"; });
    reject(s => { s.consentEpoch = 1; });
    reject(s => { s.consent = { id: "grant", providerId: "npc", scopeRefs: [], active: true, sourceRef: "grant-proof", playerProviderId: "player", decisionProviderId: "player", origin: "direct-player", grantedAt: 0 }; });
    reject(s => { s.disconnect = { at: s.at + 1, commandSequence: null }; });
    reject(s => { s.disconnect = { at: 0, commandSequence: null }; });
    reject(s => { s.goals[g]!.sourceRef = ""; });
    reject(s => { s.goals[g]!.generation = s.taskGeneration + 1; });
    reject(s => { s.goals[g]!.status = "completed"; });
    reject(s => { s.work[work]!.goalSequence = 999; });
    reject(s => { s.work[work]!.cancelRef = ""; });
    reject(s => { s.work[work]!.operationId = "unknown"; });
    reject(s => { s.operations[operation]!.phaseRef = "different"; });
    reject(s => { s.operations[operation]!.lease.taskGeneration = s.taskGeneration + 1; });
    reject(s => { s.operations[operation]!.worldRevision = 0; });
    reject(s => { s.operations[operation]!.state = "completed"; });
    reject(s => { s.operations[operation]!.receiptPhase = "started"; s.operations[operation]!.state = "started"; s.operations[operation]!.occurredAt = s.operations[operation]!.issuedAt; s.operations[operation]!.worldRevision = 0; s.operations[operation]!.outcomeRef = "start"; s.work[work]!.operationId = null; });
    reject(s => { s.receipts.push(s.receipts[0]!); });
    reject(s => { s.receipts[0]!.output = { operationId: "bad" }; });
    reject(s => { s.receipts[0]!.output = { goalSequence: -1 }; });
    reject(s => { s.receipts[0]!.output = {}; });
    reject(s => { s.receipts[0]!.fingerprint = JSON.stringify({ ...f.packet(action()), id: s.receipts[0]!.id }); });
    f.accept(receipt(f.control, operation, "started", 1));
    const started = f.control.snapshot();
    const malformed = structuredClone(started);
    malformed.operations[operation]!.state = "reserved";
    expect(() => restoreActorControl(settings(), malformed)).toThrow();
    f.accept(receipt(f.control, operation, "completed", 2));
    const stepped = f.control.snapshot();
    stepped.operations[operation]!.step = 1;
    expect(() => restoreActorControl(settings(), stepped)).toThrow();
    f.accept({ kind: "disconnect" });
    const disconnected = f.control.snapshot();
    disconnected.disconnect!.commandSequence = null;
    expect(() => restoreActorControl(settings(), disconnected)).toThrow();
  });
  it("allows a proven-not-started later phase to retry inside the same underway action", () => {
    const f = fixture();
    f.accept(action("A", ["one", "two"]));
    f.accept(action("B"));
    const first = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, first, "started", 1));
    f.accept(receipt(f.control, first, "completed", 2));
    f.accept({ kind: "disconnect" });
    const second = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, second, "not-started", 1));
    expect(operationId(f.accept({ kind: "reserve" }))).toBe(second);
    f.accept(receipt(f.control, second, "completed", 2));
    expect(f.control.view().mode).toBe("disconnected");
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("B");
  });
  it("recognises a completed phase as proof of prior execution when its acknowledgement arrives late", () => {
    const f = fixture();
    f.accept(action("A", ["one", "two"]));
    f.accept(action("B"));
    const first = operationId(f.accept({ kind: "reserve" }));
    f.accept({ kind: "disconnect" });
    f.accept(receipt(f.control, first, "completed", 1));
    expect(f.control.view().mode).toBe("completion-only");
    const second = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, second, "completed", 1));
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("B");
    expect(replayActorControl(settings(), f.records)).toEqual(f.control.snapshot());
  });
  it("reassesses an active goal when a queued occurrence is explicitly cancelled", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "study-one", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] });
    const sequence = f.control.snapshot().actor.pending[0]!.sequence;
    f.accept({ kind: "cancel", sequences: [sequence], reasonRef: "player-skip" });
    expect(f.control.snapshot().goals[String(goal)]!.status).toBe("needs-reassessment");
    f.accept({ kind: "reserve" });
  });
  it("can stop an unstarted remaining phase without promoting the next action after disconnect", () => {
    const f = fixture();
    f.accept(action("A", ["one", "two"]));
    f.accept(action("B"));
    const first = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, first, "completed", 1));
    f.accept({ kind: "disconnect" });
    const sequence = f.control.snapshot().actor.pending[0]!.sequence, second = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, second, "not-started", 1));
    f.authorize.mockImplementation((input, view) => ({ ...approval(input, view), source: "world", origin: "world", providerId: "world", decisionProviderId: "world" }));
    f.accept({ kind: "cancel", sequences: [sequence], reasonRef: "world-stop" });
    f.authorize.mockImplementation(approval);
    f.accept({ kind: "reserve" });
    expect(f.control.view().mode).toBe("disconnected");
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe("B");
    expect(f.apply({ kind: "reserve" }).status).toBe("unauthorized");
  });
  it.each(Array.from({ length: 12 }, (_, n) => n + 1))("preserves control invariants and exact replay for generated trace %i", seed => {
    const f = fixture();
    let random = seed, replayed = f.control.snapshot(), acceptedCount = 0;
    const choose = (bound: number) => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random % bound; };
    for (let n = 0; n < 100; n++) {
      const before = f.control.snapshot(), goal = before.activeGoal ?? 1, sequence = before.actor.pending[0]?.sequence ?? 1;
      const issued = Object.values(before.operations).find(o => !["completed", "failed", "not-started"].includes(o.state));
      const proposals: ActorControlOperation[] = [action("A"), action("A"), { kind: "reserve" }, { kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null }, { kind: "activate-goal" },
        { kind: "plan", goalSequence: goal, actions: [{ id: "generated-" + seed + "-" + n, intent: "inspect", target: body, phases: ["perform"], targetRef: null }] },
        { kind: "reassess-goal", goalSequence: goal }, { kind: "goal-done", goalSequence: goal, outcomeRef: "done" }, { kind: "cancel", sequences: [sequence], reasonRef: "stop" },
        { kind: "grant", grantId: "grant-" + n, providerId: "npc", scopeRefs: ["all"], takeover: choose(2) === 0 }, { kind: "takeover", providerId: "npc" },
        { kind: "revoke", grantId: before.consent?.id ?? "none" }, { kind: "absence-upgrade", grantId: before.consent?.id ?? "none", ruleRef: "absence" },
        { kind: "return-player", providerId: "player", target: body }, { kind: "disconnect" }, { kind: "focus", target: choose(2) ? dream : body }, { kind: "resume" },
        receipt(f.control, issued?.id ?? "unknown", (["started", "uncertain", "not-started", "completed", "failed"] as const)[choose(5)]!, (issued?.worldRevision ?? 0) + 1),
      ];
      const result = f.control.apply(f.packet(proposals[choose(proposals.length)]!));
      if (result.status !== "accepted") {
        expect(f.control.snapshot()).toEqual(before);
        continue;
      }
      acceptedCount++;
      const after = f.control.snapshot();
      expect(after.actor.actorId).toBe(before.actor.actorId);
      expect(after.actor.worldId).toBe(before.actor.worldId);
      expect(after.actor.revision).toBeGreaterThan(before.actor.revision);
      expect(after.actor.authority.epoch).toBeGreaterThanOrEqual(before.actor.authority.epoch);
      expect(after.actor.focusEpoch).toBeGreaterThanOrEqual(before.actor.focusEpoch);
      expect(after.taskGeneration).toBeGreaterThanOrEqual(before.taskGeneration);
      expect(after.consentEpoch).toBeGreaterThanOrEqual(before.consentEpoch);
      const previous = new Set(before.actor.pending.map(p => p.sequence)), retained = after.actor.pending.filter(p => previous.has(p.sequence)).map(p => p.sequence);
      expect(retained).toEqual(before.actor.pending.map(p => p.sequence).slice(before.actor.pending.length - retained.length));
      expect(restoreActorControl(settings(), after).snapshot()).toEqual(after);
      replayed = replayActorControl(settings(), [result.record], replayed);
      expect(replayed).toEqual(after);
    }
    expect(acceptedCount).toBeGreaterThan(5);
  });
  it("fails closed on host-denied routing, foreign worlds, backwards time and invalid focus", () => {
    const f = fixture();
    expect(f.apply({ kind: "reserve" }).status).toBe("blocked");
    f.accept(action());
    expect(f.apply({ kind: "reserve" }, { worldId: "foreign" }).status).toBe("unauthorized");
    expect(f.apply({ kind: "reserve" }, { at: 0 }).status).toBe("invalid-input");
    expect(f.apply({ kind: "focus", target: { ...body, contextId: "foreign" } }).status).toBe("blocked");
    expect(f.apply({ kind: "return-player", providerId: "other-player", target: body }).status).toBe("unauthorized");
    f.authorize.mockImplementation((input, view) => ({ ...approval(input, view), providerId: "foreign" }));
    expect(f.apply({ kind: "reserve" }).status).toBe("unauthorized");
    f.authorize.mockImplementation(approval);
    f.accept({ kind: "focus", target: dream });
    expect(f.apply({ kind: "reserve" }).status).toBe("blocked");
    f.authorize.mockImplementation((input, view) => ({ ...approval(input, view), source: "npc", origin: "npc" }));
    expect(f.apply({ kind: "resume" }).status).toBe("unauthorized");
  });
  it("does not dispatch an unactivated goal or a plan awaiting reassessment", () => {
    const f = fixture();
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    expect(f.apply({ kind: "reserve" }).status).toBe("blocked");
    f.accept({ kind: "activate-goal" });
    const goal = f.control.view().activeGoal!;
    f.accept({ kind: "plan", goalSequence: goal, actions: [{ id: "plan", intent: "inspect", target: body, phases: ["perform"], targetRef: null }] });
    f.accept({ kind: "grant", grantId: "grant", providerId: "npc", scopeRefs: ["all"], takeover: true });
    expect(f.apply({ kind: "reserve" }).status).toBe("blocked");
    f.accept({ kind: "cancel", sequences: [goal], reasonRef: "cancel-goal" });
    expect(f.control.view().activeGoal).toBeNull();
    f.accept({ kind: "reserve" });
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });
  it("does not escalate a grant before takeover or manufacture a player disconnect for a native NPC", () => {
    const f = fixture();
    f.accept({ kind: "grant", grantId: "grant", providerId: "npc", scopeRefs: ["all"] });
    expect(f.apply({ kind: "absence-upgrade", grantId: "grant", ruleRef: "absence" }).status).toBe("blocked");
    const options = settings(), npc = createActorControl({ ...options, actor: { ...options.actor, authority: { providerId: "npc", kind: "npc", epoch: 1 }, initialFocus: null } }, { authorize: approval });
    expect(npc.apply({ ...f.packet({ kind: "disconnect" }), expectedRevision: 0, at: 1, lease: null }).status).toBe("blocked");
  });
  it("requires a new reservation before executing work proved not started", () => {
    const f = fixture();
    f.accept(action());
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "not-started", 1));
    expect(f.apply(receipt(f.control, id, "started", 2)).status).toBe("reconcile-required");
  });
  it("bounds accumulated goals and serialized state without committing a partial transition", () => {
    const options = { ...settings(), maxGoals: 1 }, control = createActorControl(options, { authorize: approval });
    let n = 0;
    const f = fixture();
    const run = (operation: ActorControlOperation) => { const v = control.view(); return control.apply({ ...f.packet(operation), id: "goal-limit-" + ++n, at: n, expectedRevision: v.revision, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: 1000 } }); };
    expect(run({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null }).status).toBe("accepted");
    expect(run({ kind: "activate-goal" }).status).toBe("accepted");
    expect(run({ kind: "command", commandKind: "delegate-goal", intent: "again", target: body, phases: [], targetRef: null }).status).toBe("accepted");
    expect(run({ kind: "activate-goal" }).status).toBe("capacity");
    const bigOptions = { ...settings(), actor: { ...settings().actor, queueLimit: 64 } }, big = createActorControl(bigOptions, { authorize: approval });
    let overflow = false;
    for (let n = 0; n < 64; n++) {
      const v = big.view(), before = big.snapshot();
      const result = big.apply({ ...f.packet(action("large", Array(64).fill("p".repeat(64)))), id: "large-" + n, at: n + 1, expectedRevision: v.revision, lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: 1000 } });
      if (result.status === "capacity") {
        overflow = true;
        expect(big.snapshot()).toEqual(before);
        break;
      }
      expect(result.status).toBe("accepted");
    }
    expect(overflow).toBe(true);
    expect(big.snapshot().actor.pending.length).toBeLessThan(64);
  });
  it("handles exhausted lifecycle epochs without resetting authority or queue identity", () => {
    const options = settings();
    const controller = createActorControl({ ...options, actor: { ...options.actor, authority: { ...options.actor.authority, epoch: Number.MAX_SAFE_INTEGER } } }, { authorize: approval });
    const f = fixture();
    const before = controller.snapshot();
    expect(controller.apply({ ...f.packet({ kind: "return-player", providerId: "player", target: body }), lease: null }).status).toBe("capacity");
    expect(controller.snapshot()).toEqual(before);
    expect(f.apply({ kind: "return-player", providerId: "player", target: { ...body, contextId: "foreign" } }).status).toBe("blocked");
  });
  it("rejects missing receipts, changed goal generations and stale operation pointers", () => {
    const f = fixture();
    f.accept(action());
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept(receipt(f.control, id, "completed", 1));
    f.accept(action("second"));
    const saved = f.control.snapshot();
    expect(() => restoreActorControl(settings(), { ...saved, receipts: [] })).toThrow();
    expect(() => restoreActorControl(settings(), { ...saved, work: {} })).toThrow();
    const stale = structuredClone(saved);
    stale.work[String(stale.actor.pending[0]!.sequence)]!.operationId = id;
    expect(() => restoreActorControl(settings(), stale)).toThrow();
    f.accept({ kind: "cancel", sequences: [f.control.snapshot().actor.pending[0]!.sequence], reasonRef: "skip" });
    f.accept({ kind: "reserve" });
    f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });
    f.accept({ kind: "activate-goal" });
    const goal = f.control.snapshot();
    goal.goals[String(goal.activeGoal)]!.generation = 0;
    expect(() => restoreActorControl(settings(), goal)).toThrow();
    const pending = fixture();
    pending.accept(action());
    pending.accept({ kind: "reserve" });
    pending.accept({ kind: "disconnect" });
    const invalid = pending.control.snapshot();
    invalid.mode = "suspended";
    invalid.disconnect!.commandSequence = invalid.actor.pending[0]!.sequence;
    expect(() => restoreActorControl(settings(), invalid)).toThrow();
  });
  it.each([1, 2])("rolls back a late %i-phase receipt when the retained revision window is exhausted", phases => {
    const f = fixture();
    f.accept(action("A", Array.from({ length: phases }, (_, n) => "phase-" + n)));
    const id = operationId(f.accept({ kind: "reserve" }));
    f.accept({ kind: "disconnect" });
    const snapshot = f.control.snapshot();
    // Synthetic retained baseline at the safe-integer boundary; old queue occurrence/operation identities stay fixed.
    const resume = f.packet({ kind: "resume" });
    resume.expectedRevision = Number.MAX_SAFE_INTEGER - 2;
    resume.at = snapshot.at;
    resume.lease = null;
    const canonicalJson = (value: unknown): string => Array.isArray(value) ? "[" + value.map(canonicalJson).join(",") + "]" : value !== null && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + canonicalJson((value as Record<string, unknown>)[key])).join(",") + "}" : JSON.stringify(value);
    snapshot.actor.revision = Number.MAX_SAFE_INTEGER - 1;
    snapshot.receipts = [{ id: resume.id, fingerprint: canonicalJson(resume), beforeRevision: resume.expectedRevision, afterRevision: snapshot.actor.revision, output: null }];
    const controller = restoreActorControl(settings(), snapshot, { authorize: approval });
    const outcome = { ...f.packet(receipt(f.control, id, "completed", 1)), expectedRevision: snapshot.actor.revision };
    expect(controller.apply(outcome).status).toBe("capacity");
    expect(controller.snapshot()).toEqual(snapshot);
  });
  it("rejects inconsistent execution proof and an altered empty baseline", () => {
    const f = fixture();const empty = f.control.snapshot();empty.at = 1;expect(() => restoreActorControl(settings(), empty)).toThrow();
    f.accept(action());const id = operationId(f.accept({ kind: "reserve" }));f.accept(receipt(f.control, id, "started", 1));const source = f.control.snapshot(), sequence = String(source.actor.pending[0]!.sequence);
    const missing = structuredClone(source);missing.work[sequence]!.begunAt = null;expect(() => restoreActorControl(settings(), missing)).toThrow();
    const terminal = structuredClone(source);terminal.operations[id]!.state = "completed";terminal.operations[id]!.receiptPhase = "completed";terminal.work[sequence]!.operationId = null;expect(() => restoreActorControl(settings(), terminal)).toThrow();
    expect(f.control.snapshot()).toEqual(source);
  });

  it("retains the consent authority reference after the admission cache rolls over", () => {
    const f = fixture();const grant = f.accept({ kind: "grant", grantId: "standing", providerId: "npc", scopeRefs: ["known-actions"] });
    for (let n = 0; n < 18; n++) f.accept({ kind: "focus", target: body });
    expect(f.control.snapshot().receipts.some(r => r.id === grant.record.input.id)).toBe(false);
    expect(f.control.snapshot().consent).toMatchObject({ sourceRef: grant.record.decision.reference, playerProviderId: "player", decisionProviderId: "player", origin: "direct-player", grantedAt: grant.record.input.at });
  });

  it("rejects execution evidence dated before the operation was issued", () => {
    const f = fixture();f.accept(action("A", ["one", "two"]));f.accept(action("B"));const reservation = f.accept({ kind: "reserve" }), id = operationId(reservation);f.accept({ kind: "disconnect" });const before = f.control.snapshot();
    expect(f.apply(receipt(f.control, id, "started", 1, reservation.record.input.at - 1)).status).toBe("invalid-input");expect(f.control.snapshot()).toEqual(before);
    f.accept(receipt(f.control, id, "started", 1, reservation.record.input.at));expect(f.control.view().mode).toBe("completion-only");
  });

  it("keeps the original issue time through retry, restore and late outcome reconciliation", () => {
    const f = fixture();f.accept(action());const reserved = f.accept({ kind: "reserve" }), id = operationId(reserved), issuedAt = reserved.record.input.at;
    f.accept(receipt(f.control, id, "not-started", 1));f.accept({ kind: "focus", target: body });f.accept({ kind: "reserve" });expect(f.control.snapshot().operations[id]!.issuedAt).toBe(issuedAt);
    f.accept(receipt(f.control, id, "started", 2, issuedAt + 1));f.accept(receipt(f.control, id, "completed", 3, issuedAt + 1));
    expect(replayActorControl(settings(), f.records)).toEqual(f.control.snapshot());
  });
  it("rebuilds the draft1.0 issue metadata only through explicit retained-history migration", () => {
    const f = fixture();f.accept(action());f.accept({ kind: "reserve" });const current = f.control.snapshot(), original = structuredClone(current);
    const legacy = { ...structuredClone(current), version: "1.0.0", policyBinding: "draft-policy", operations: structuredClone(current.operations) as unknown as Record<string, Record<string, unknown>> };
    for (const op of Object.values(legacy.operations)) delete op.issuedAt;
    const records = f.records.map(record => ({ ...record, version: "1.0.0", policyBinding: "draft-policy" }));const calls = f.authorize.mock.calls.length;
    expect(() => restoreActorControl(settings(), legacy)).toThrow();expect(() => replayActorControl(settings(), records as unknown as ActorControlRecord[])).toThrow();
    const rebuild = () => replayActorControl(settings(), records.map(record => ({ ...record, version: "1.2.0" as const, policyBinding: current.policyBinding })));
    const restored = restoreActorControl(settings(), legacy, {}, { "1.0.0": rebuild });expect(restored.snapshot()).toEqual(current);
    expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => replayActorControl(settings(), f.records.slice(0, 1)) })).toThrow("invalid-actor-control-snapshot");
    expect(f.control.snapshot()).toEqual(original);expect(f.authorize).toHaveBeenCalledTimes(calls);
  });
  it("rejects missing, future or backdated operation issue/proof timestamps on restore", () => {
    const f = fixture();f.accept(action());const id = operationId(f.accept({ kind: "reserve" }));f.accept(receipt(f.control, id, "started", 1));const source = f.control.snapshot();
    for (const value of [-1, source.at + 1]) {const invalid = structuredClone(source);invalid.operations[id]!.issuedAt = value;expect(() => restoreActorControl(settings(), invalid)).toThrow();}
    const invalid = structuredClone(source);invalid.operations[id]!.startedAt = invalid.operations[id]!.issuedAt - 1;expect(() => restoreActorControl(settings(), invalid)).toThrow();
  });

  it("cannot mint new control generations or consent during a schema migration", () => {
    const f = fixture(), source = f.control.snapshot(), legacy = { ...source, version: "1.0.0" };
    for (const patch of [{ consentEpoch: 1 }, { taskGeneration: 1 }, { mode: "full-npc" }, { at: 1 }]) expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => ({ ...source, ...patch }) })).toThrow("invalid-actor-control-snapshot");
    expect(f.control.snapshot()).toEqual(source);
  });

  it("rejects non-record migration results without replacing the retained source", () => {
    const f = fixture(), source = { ...f.control.snapshot(), version: "1.0.0" }, before = structuredClone(source);
    for (const result of [null, [], "invalid"]) expect(() => restoreActorControl(settings(), source, {}, { "1.0.0": () => result })).toThrow("invalid-actor-control-snapshot");
    expect(source).toEqual(before);
  });

  it.each(["remove-outcome", "rewrite-outcome", "rewrite-provenance", "invent-archive"])("rejects a migration that silently changes retained history: %s", variant => {
    const f = fixture();f.accept(action());const opId = operationId(f.accept({ kind: "reserve" }));f.accept(receipt(f.control, opId, "completed", 1));
    const current = f.control.snapshot(), before = structuredClone(current);
    const legacy = { ...structuredClone(current), version: "1.0.0", policyBinding: "draft-policy", operations: structuredClone(current.operations) as unknown as Record<string, Record<string, unknown>> };
    for (const op of Object.values(legacy.operations)) delete op.issuedAt;
    const changed = structuredClone(current);
    if (variant === "remove-outcome") changed.operations = {};
    if (variant === "rewrite-outcome") changed.operations[opId]!.outcomeRef = "invented-outcome";
    if (variant === "rewrite-provenance") changed.operations[opId]!.sourceRef = "invented-source";
    if (variant === "invent-archive") changed.archiveRef = "not-an-accepted-archive";
    expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => changed })).toThrow("invalid-actor-control-snapshot");
    expect(f.control.snapshot()).toEqual(before);
  });
  it.each(["remove-goal", "rewrite-goal"])("preserves completed-goal provenance through schema migration: %s", variant => {
    const f = fixture();f.accept({ kind: "command", commandKind: "delegate-goal", intent: "study", target: body, phases: [], targetRef: null });f.accept({ kind: "activate-goal" });
    const sequence = f.control.snapshot().activeGoal!;f.accept({ kind: "goal-done", goalSequence: sequence, outcomeRef: "completed-study" });
    const current = f.control.snapshot(), legacy = { ...structuredClone(current), version: "1.0.0", policyBinding: "draft-policy" }, changed = structuredClone(current);
    if (variant === "remove-goal") changed.goals = {};else changed.goals[String(sequence)]!.sourceRef = "invented-source";
    expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => changed })).toThrow("invalid-actor-control-snapshot");
    expect(f.control.snapshot()).toEqual(current);
  });

  it("rejects malformed prior history even when a migration returns a structurally valid replacement", () => {
    const f = fixture();f.accept(action());const opId = operationId(f.accept({ kind: "reserve" }));f.accept(receipt(f.control, opId, "completed", 1));
    const current = f.control.snapshot();
    for (const operations of [null, [], { [opId]: null }]) {
      const legacy = { ...structuredClone(current), version: "1.0.0", operations }, before = structuredClone(legacy);
      expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => current })).toThrow("invalid-actor-control-snapshot");
      expect(legacy).toEqual(before);
    }
  });

  it("preserves a previously accepted archive across migration without recreating retired outcomes", () => {
    const f = fixture();f.accept(action());const opId = operationId(f.accept({ kind: "reserve" }));f.accept(receipt(f.control, opId, "completed", 1));
    f.accept({ kind: "archive", operationIds: [opId], goalSequences: [], archiveRef: "durable-source-history" });
    const current = f.control.snapshot(), legacy = { ...structuredClone(current), version: "1.0.0", policyBinding: "draft-policy" };
    expect(restoreActorControl(settings(), legacy, {}, { "1.0.0": () => current }).snapshot()).toEqual(current);
    expect(() => restoreActorControl(settings(), legacy, {}, { "1.0.0": () => ({ ...current, archiveRef: null }) })).toThrow("invalid-actor-control-snapshot");
    expect(replayActorControl(settings(), f.records)).toEqual(current);
  });

  it("rejects inherited array serialization hooks before invoking them or authority", () => {
    const f = fixture();let called = 0;
    const phases = Object.setPrototypeOf(["perform"], { toJSON() { called++;return ["perform"]; } });
    const before = f.control.snapshot();
    expect(f.apply(action("inspect", phases)).status).toBe("invalid-input");
    expect(called).toBe(0);expect(f.authorize).not.toHaveBeenCalled();expect(f.control.snapshot()).toEqual(before);
  });

});
