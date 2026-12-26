import { expect, it } from "vitest";
import { createActorControl, replayActorControl, restoreActorControl } from "../src/actor-control.js";
import type { ActorControlDecision, ActorControlInput, ActorControlOptions } from "../src/actor-control.js";

const body = { embodimentId: "body", contextId: "present" };
const options = () => ({ actor: { actorId: "actor", worldId: "island", rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 }, embodiments: [{ id: "body", kind: "physical" as const }], contexts: ["present"], bindings: [body], initialFocus: body, queueLimit: 4 }, policyVersion: "fixture-v1", completionProviderId: "completion", maxContinuityRefs: 2 });
const root = (revision = 1, sourceCursor = 1, sourceGeneration = 1) => ({ reference: "private-memory-root-" + sourceGeneration + "-" + revision, revision, schemaVersion: "1.0.0", policyVersion: "memory-v1", sourceGeneration, sourceCursor });
function fixture(allowed = true, source: "world" | "npc" = "world", defaults = false) {
  const config: ActorControlOptions = options();if (defaults) delete config.maxContinuityRefs;let n = 0;
  const control = createActorControl(config, { authorize(input, view): ActorControlDecision { return { allowed, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: config.policyVersion,
    providerId: input.operation.kind === "command" ? view.providerId : "world", decisionProviderId: "verified-host", source: input.operation.kind === "command" ? "player" : source,
    origin: input.operation.kind === "command" ? "direct-player" : source, reference: "host-proof-" + input.id }; } });
  const packet = (operation: Record<string, unknown>) => { const v = control.view();return { type: "actorControlInput", version: "1.0.0", id: "input-" + ++n, actorId: v.actorId, worldId: v.worldId, expectedRevision: v.revision, at: n,
    lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: 100 }, operation }; };
  const records: Parameters<typeof replayActorControl>[1][number][] = [];
  const accept = (operation: Record<string, unknown>) => { const result = control.apply(packet(operation));expect(result.status).toBe("accepted");if (result.status !== "accepted") throw Error("not accepted");records.push(result.record);return result; };
  return { control, packet, accept, records, config };
}
it("publishes page references through the same actor revision without leaking them or changing FIFO", () => {
  const f = fixture();f.accept({ kind: "command", commandKind: "direct-action", intent: "inspect", target: body, phases: ["perform"], targetRef: null });
  const pending = structuredClone(f.control.snapshot().actor.pending), before = f.control.view();
  f.accept({ kind: "continuity", slot: "memory", expected: null, next: root() });
  expect(f.control.snapshot().continuity.memory).toEqual(root());expect(f.control.snapshot().actor.pending).toEqual(pending);
  expect(f.control.view()).toMatchObject({ authorityEpoch: before.authorityEpoch, focusEpoch: before.focusEpoch, consentEpoch: before.consentEpoch });
  expect(JSON.stringify(f.control.view())).not.toContain("private-memory-root");
  expect(replayActorControl(f.config, f.records)).toEqual(f.control.snapshot());
  expect(restoreActorControl(f.config, f.control.snapshot()).snapshot()).toEqual(f.control.snapshot());
});
it("keeps staged memory invisible when publication lacks host authority or rollout admission", () => {
  for (const f of [fixture(false), fixture(true, "npc")]) {
    const before = f.control.snapshot();expect(f.control.apply(f.packet({ kind: "continuity", slot: "memory", expected: null, next: root() })).status).toBe("unauthorized");
    expect(f.control.snapshot()).toEqual(before);
  }
});
it("fences old baselines, source cursors, erasure generations and immutable reference reuse", () => {
  const f = fixture();f.accept({ kind: "continuity", slot: "memory", expected: null, next: root(4, 8, 2) });const before = f.control.snapshot();
  expect(f.control.apply(f.packet({ kind: "continuity", slot: "memory", expected: root(), next: root(5, 9, 2) })).status).toBe("revision-conflict");
  for (const next of [root(5, 7, 2), root(3, 9, 2), root(5, 9, 1)]) expect(f.control.apply(f.packet({ kind: "continuity", slot: "memory", expected: root(4, 8, 2), next })).status).toBe("stale-lease");
  expect(f.control.apply(f.packet({ kind: "continuity", slot: "memory", expected: root(4, 8, 2), next: { ...root(5, 9, 2), reference: root(4, 8, 2).reference } })).status).toBe("invalid-input");
  expect(f.control.snapshot()).toEqual(before);
  f.accept({ kind: "continuity", slot: "memory", expected: root(4, 8, 2), next: root(0, 0, 3) });
});
it("bounds continuity roots without retiring retained state", () => {
  const f = fixture();f.accept({ kind: "continuity", slot: "memory", expected: null, next: root() });f.accept({ kind: "continuity", slot: "concepts", expected: null, next: root() });
  const before = f.control.snapshot();expect(f.control.apply(f.packet({ kind: "continuity", slot: "behaviour", expected: null, next: root() })).status).toBe("capacity");expect(f.control.snapshot()).toEqual(before);
});
it("validates restored continuity maps and uses the explicit default budget", () => {
  const f = fixture(true, "world", true);f.accept({ kind: "continuity", slot: "memory", expected: null, next: root() });
  expect(restoreActorControl(f.config, f.control.snapshot()).snapshot()).toEqual(f.control.snapshot());
  for (const continuity of [null, { memory: { ...root(), sourceGeneration: 0 } }, { "bad/key": root() }]) {
    expect(() => restoreActorControl(f.config, { ...f.control.snapshot(), continuity })).toThrow("invalid-actor-control-snapshot");
  }
  const bounded = fixture();expect(() => restoreActorControl(bounded.config, { ...bounded.control.snapshot(), continuity: { a: root(), b: root(), c: root() } })).toThrow("invalid-actor-control-snapshot");
});
it("requires explicit old-draft migration and cannot mint knowledge references during migration", () => {
  const f = fixture();f.accept({ kind: "command", commandKind: "direct-action", intent: "inspect", target: body, phases: ["perform"], targetRef: null });
  const current = f.control.snapshot(), legacy = { ...structuredClone(current), version: "1.1.0", policyBinding: "old-draft" } as Record<string, unknown>;delete legacy.continuity;
  expect(() => restoreActorControl(f.config, legacy)).toThrow();
  expect(restoreActorControl(f.config, legacy, {}, { "1.1.0": () => current }).snapshot()).toEqual(current);
  expect(() => restoreActorControl(f.config, legacy, {}, { "1.1.0": () => ({ ...current, continuity: { memory: root() } }) })).toThrow("invalid-actor-control-snapshot");
});

it("publishes prepared memory only after the authoritative actor CAS succeeds", async () => {
  const memory = await import("../src/actor-memory.js");
  const memoryOptions = { identity: { actorId: "actor", worldId: "island", continuityRef: "continuity", pageId: "memory-page", journalRef: "source-journal", sourceGeneration: 1 },
    policy: { version: "memory-v1", timeBasis: "world-ms", recallCap: 100, weights: { witnessing: 3, experiencing: 9, learning: 6 }, decayNumerator: 1, decayDenominator: 10, compactBelow: 2,
      limits: { traces: 8, contributions: 8, beliefs: 8, textChars: 256, references: 32, replay: 32 } } };
  const baseline = memory.createActorMemoryPage(memoryOptions), first = fixture(), second = fixture();
  const prepared = memory.prepareActorMemory(memoryOptions, first.control.view(), baseline, { type: "actorMemoryInput", version: "1.0.0", id: "memory-event-one", actorId: "actor", worldId: "island", pageId: "memory-page", expectedRevision: 0, parentRevision: 0, at: 0, timeBasis: "world-ms",
    source: { journalRef: "source-journal", generation: 1, sequence: 1, eventId: "world-event-one", originRef: "private-world-source" },
    operation: { kind: "contribute", traceId: "before-body", evidenceId: "visible-evidence", text: "Heard an invented bell before taking form", facets: ["experiencing"], conceptRefs: [], sourceBelief: "a sound nearby", uncertainty: 0.2,
      origin: { contextId: "present", embodimentId: null, controllerId: "world", kind: "experience" } } });
  expect(prepared.status).toBe("prepared");if (prepared.status !== "prepared") throw Error("not prepared");
  const artifacts = new Map([[root().reference, prepared.page]]);let durable = first.control.snapshot();
  const commit = (expectedRevision: number, next: typeof durable, failBefore = false) => { if (failBefore || durable.actor.revision !== expectedRevision) return false;durable = structuredClone(next);return true; };
  first.accept({ kind: "continuity", slot: "memory", expected: null, next: root() });expect(commit(0, first.control.snapshot(), true)).toBe(false);
  expect(durable.continuity).toEqual({});expect(() => memory.projectActorMemory(memoryOptions, prepared.page, { actorId: "actor", worldId: "island", at: 0, timeBasis: "world-ms", expectedRevision: 0, maxTraces: 8, maxBeliefs: 8 })).toThrow();
  const request = second.packet({ kind: "continuity", slot: "memory", expected: null, next: root() });request.id = "second-writer";expect(second.control.apply(request).status).toBe("accepted");
  expect(commit(0, second.control.snapshot())).toBe(true);expect(commit(0, first.control.snapshot())).toBe(false);
  const published = durable.continuity.memory!, page = artifacts.get(published.reference)!;
  expect(page.sourceCursor).toBe(published.sourceCursor);expect(page.identity.sourceGeneration).toBe(published.sourceGeneration);
  expect(memory.projectActorMemory(memoryOptions, page, { actorId: "actor", worldId: "island", at: 0, timeBasis: "world-ms", expectedRevision: published.revision, maxTraces: 8, maxBeliefs: 8 }).memories[0]!.fragments[0]!.text).toContain("before taking form");
  expect(baseline.traces).toEqual({});
});
