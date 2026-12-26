import { expect, it, vi } from "vitest";
import { createActorControl, restoreActorControl, replayActorControl } from "../src/actor-control.js";
import type { ActorControlDecision, ActorControlRecord } from "../src/actor-control.js";
import { createActorMemoryPage, prepareActorMemory, projectActorMemory, replayActorMemory } from "../src/actor-memory.js";
import { createActorConceptPage, prepareActorConcepts, projectActorConcepts, replayActorConcepts } from "../src/actor-concepts.js";
import { createActorBehaviourPage, prepareActorBehaviour, projectActorBehaviour, replayActorBehaviour } from "../src/actor-behaviour.js";

it("carries one learned actor through embodiment, fading recall, consented NPC control and corrected understanding", () => {
  const body = { embodimentId: "body", contextId: "present" }, signal = { embodimentId: "signal", contextId: "present" };
  const controlOptions = { actor: { actorId: "actor", worldId: "island", rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 },
    embodiments: [{ id: "body", kind: "physical" as const }, { id: "signal", kind: "nonphysical" as const }], contexts: ["present"], bindings: [body, signal], initialFocus: signal, queueLimit: 8 }, policyVersion: "world-fixture-v1", completionProviderId: "completion" };
  const authorize = vi.fn((input: { id: string; actorId: string; worldId: string; operation: { kind: string } }, view: { providerId: string }): ActorControlDecision => {
    const source = input.operation.kind === "continuity" ? "world" : "player";
    return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: controlOptions.policyVersion, providerId: source === "world" ? "world" : view.providerId,
      decisionProviderId: "verified-host", source, origin: source === "world" ? "world" : "direct-player", reference: "host-proof-" + input.id };
  });
  const actor = createActorControl(controlOptions, { authorize });let now = 0, serial = 0, sourceSequence = 0, manifestRevision = 0;
  const identity = { actorId: "actor", worldId: "island", continuityRef: "continuity", pageId: "memory", journalRef: "journal", sourceGeneration: 1 };
  const memoryOptions = { identity, policy: { version: "memory-fixture-v1", timeBasis: "world-ms", recallCap: 100, weights: { witnessing: 3, experiencing: 9, learning: 6 }, decayNumerator: 1, decayDenominator: 10, compactBelow: 2,
    limits: { traces: 8, contributions: 8, beliefs: 8, textChars: 256, references: 32, replay: 128 } } };
  const conceptOptions = { identity: { ...identity, pageId: "concepts" }, policy: { version: "learning-fixture-v1", timeBasis: "world-ms", understandingCap: 100, limits: { concepts: 8, evidenceRefs: 32, replay: 128 } } };
  const behaviourOptions = { identity: { ...identity, pageId: "behaviour" }, policy: { version: "behaviour-fixture-v1", methodVersion: "classification-v1", timeBasis: "world-ms", valueCap: 100, weightCap: 100, limits: { signals: 8, dimensions: 8, references: 32, replay: 128 } } };
  let memories = createActorMemoryPage(memoryOptions), concepts = createActorConceptPage(conceptOptions), behaviour = createActorBehaviourPage(behaviourOptions);
  const memoryRecords: Parameters<typeof replayActorMemory>[1][number][] = [], conceptRecords: Parameters<typeof replayActorConcepts>[1][number][] = [], behaviourRecords: Parameters<typeof replayActorBehaviour>[1][number][] = [], controlRecords: ActorControlRecord[] = [];
  const source = () => ({ journalRef: "journal", generation: 1, sequence: ++sourceSequence, eventId: "event-" + sourceSequence, originRef: "private-origin-" + sourceSequence });
  const frame = (type: string, pageId: string, revision: number, operation: Record<string, unknown>, supplied: ReturnType<typeof source> | null) => ({ type, version: "1.0.0", id: "input-" + ++serial,
    actorId: "actor", worldId: "island", pageId, expectedRevision: revision, parentRevision: actor.view().revision, at: now, timeBasis: "world-ms", source: supplied, operation });
  const acceptControl = (operation: Record<string, unknown>) => {
    const v = actor.view(), result = actor.apply({ type: "actorControlInput", version: "1.0.0", id: "control-" + ++serial, actorId: "actor", worldId: "island", expectedRevision: v.revision, at: now,
      lease: { authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration, consentEpoch: v.consentEpoch, expiresAt: now + 1000 }, operation });
    expect(result.status).toBe("accepted");if (result.status !== "accepted") throw Error("not accepted");controlRecords.push(result.record);
  };
  const learn = (understanding: number, method = "study") => {
    const old = concepts.concepts.delicate, result = prepareActorConcepts(conceptOptions, actor.view(), concepts, frame("actorConceptInput", "concepts", concepts.revision,
      { kind: "understanding", conceptId: "delicate", expectedConceptRevision: old?.revision ?? 0, previousUnderstanding: old?.understanding ?? 0, understanding, method, facets: ["learning"],
        definitionRef: "delicate-definition-v1", evidenceIds: ["study-evidence-" + sourceSequence], receiptRef: "private-world-study-" + sourceSequence }, source()));
    expect(result.status).toBe("prepared");if (result.status !== "prepared") throw Error("not prepared");concepts = result.page;conceptRecords.push(result.record);
  };
  const tendency = (chooser: string, value: number) => {
    const result = prepareActorBehaviour(behaviourOptions, actor.view(), behaviour, frame("actorBehaviourInput", "behaviour", behaviour.revision,
      { kind: "signal", evidenceId: "choice-" + sourceSequence, dimension: "power-seeking", value, weight: 1, chooser, methodVersion: "classification-v1", inputRef: "private-input-" + sourceSequence, outcomeRef: "private-outcome-" + sourceSequence, contextRef: "private-context" }, source()));
    expect(result.status).toBe("prepared");if (result.status !== "prepared") throw Error("not prepared");behaviour = result.page;behaviourRecords.push(result.record);
  };
  const publish = () => {
    const expected = actor.snapshot().continuity.knowledge ?? null;
    acceptControl({ kind: "continuity", slot: "knowledge", expected, next: { reference: "private-knowledge-manifest-" + ++manifestRevision, revision: manifestRevision, schemaVersion: "knowledge-fixture-v1", policyVersion: "world-fixture-v1", sourceGeneration: 1, sourceCursor: sourceSequence } });
    return structuredClone({ memories, concepts, behaviour });
  };
  tendency("direct-player", 90);
  const experience = prepareActorMemory(memoryOptions, actor.view(), memories, frame("actorMemoryInput", "memory", memories.revision,
    { kind: "contribute", traceId: "before-body", evidenceId: "audible-bell", text: "A bell sounded before taking form", facets: ["experiencing"], conceptRefs: ["delicate"], sourceBelief: "a sound nearby", uncertainty: 0.2,
      origin: { contextId: "private-context", embodimentId: null, controllerId: "private-controller", kind: "experience" } }, source()));
  expect(experience.status).toBe("prepared");if (experience.status !== "prepared") throw Error("not prepared");memories = experience.page;memoryRecords.push(experience.record);
  // Neutral world policy admits five suitable study/practice outcomes; behaviour grants no study credit.
  expect(concepts.concepts).toEqual({});for (let n = 1; n <= 5; n++) { now++;learn(n * 20); }
  const mastery = { delicate: "verified-world-technique" }, first = publish();
  expect(first.concepts.concepts.delicate!.understanding).toBe(100);
  acceptControl({ kind: "focus", target: body });
  for (const intent of ["study-delicate", "inspect", "study-delicate"]) acceptControl({ kind: "command", commandKind: "direct-action", intent, target: body, phases: ["perform"], targetRef: null });
  const queued = structuredClone(actor.snapshot().actor.pending);
  acceptControl({ kind: "grant", grantId: "standing-consent", providerId: "clone", scopeRefs: ["known-actions"], takeover: true });expect(actor.view().mode).toBe("temporary-npc");
  now = 1000;
  const faded = prepareActorMemory(memoryOptions, actor.view(), memories, frame("actorMemoryInput", "memory", memories.revision, { kind: "decay" }, null));
  expect(faded.status).toBe("prepared");if (faded.status !== "prepared") throw Error("not prepared");memories = faded.page;memoryRecords.push(faded.record);
  tendency("delegated-ai", -90);const second = publish();
  expect(projectActorMemory(memoryOptions, second.memories, { actorId: "actor", worldId: "island", at: now, timeBasis: "world-ms", expectedRevision: second.memories.revision, maxTraces: 8, maxBeliefs: 8 }).memories[0]!.recall).toBe(0);
  expect(projectActorConcepts(conceptOptions, second.concepts, { actorId: "actor", worldId: "island", expectedRevision: second.concepts.revision, maxConcepts: 8 }).concepts[0]!.understanding).toBe(100);
  expect(projectActorBehaviour(behaviourOptions, second.behaviour, { actorId: "actor", worldId: "island", expectedRevision: second.behaviour.revision, maxDimensions: 8, purpose: "player-emulation" }).dimensions[0]!.score).toBe(90);
  now++;learn(40, "correction");const final = publish();expect(final.concepts.concepts.delicate!.understanding).toBe(40);expect(mastery.delicate).toBe("verified-world-technique");
  expect(actor.snapshot().actor.pending).toEqual(queued);expect(actor.snapshot().consent?.id).toBe("standing-consent");
  const calls = authorize.mock.calls.length;
  expect(restoreActorControl(controlOptions, actor.snapshot()).snapshot()).toEqual(actor.snapshot());expect(replayActorControl(controlOptions, controlRecords)).toEqual(actor.snapshot());
  expect(replayActorMemory(memoryOptions, memoryRecords)).toEqual(final.memories);expect(replayActorConcepts(conceptOptions, conceptRecords)).toEqual(final.concepts);expect(replayActorBehaviour(behaviourOptions, behaviourRecords)).toEqual(final.behaviour);
  expect(authorize).toHaveBeenCalledTimes(calls);
});
