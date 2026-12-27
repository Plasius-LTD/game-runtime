import { expect, it } from "vitest";
import * as knowledge from "../src/actors/knowledge.js";
import * as plans from "../src/actors/plans.js";

it("uses optional knowledge helpers without creating another actor or exposing private source metadata", () => {
  const identity = { actorId: "actor", worldId: "island", continuityRef: "private-continuity", pageId: "page", journalRef: "private-journal", sourceGeneration: 1 };
  const memoryOptions = { identity, policy: { version: "fixture", timeBasis: "world-ms", recallCap: 100, weights: { witnessing: 1, experiencing: 2, learning: 3 }, decayNumerator: 1, decayDenominator: 10, compactBelow: 2, limits: { traces: 4, contributions: 4, beliefs: 4, textChars: 256, references: 16, replay: 16 } } };
  const conceptOptions = { identity, policy: { version: "fixture", timeBasis: "world-ms", understandingCap: 100, limits: { concepts: 4, evidenceRefs: 16, replay: 16 } } };
  const behaviourOptions = { identity, policy: { version: "fixture", methodVersion: "fixture-method", timeBasis: "world-ms", valueCap: 100, weightCap: 100, limits: { signals: 4, dimensions: 4, references: 16, replay: 16 } } };
  const memory = knowledge.createActorMemoryPage(memoryOptions), concepts = knowledge.createActorConceptPage(conceptOptions), behaviour = knowledge.createActorBehaviourPage(behaviourOptions);
  expect(knowledge.replayActorMemory(memoryOptions, [], memory)).toEqual(memory);
  expect(knowledge.replayActorConcepts(conceptOptions, [], concepts)).toEqual(concepts);
  expect(knowledge.replayActorBehaviour(behaviourOptions, [], behaviour)).toEqual(behaviour);
  const views = [
    knowledge.projectActorMemory(memoryOptions, memory, { actorId: identity.actorId, worldId: identity.worldId, at: 0, timeBasis: "world-ms", expectedRevision: 0, maxTraces: 4, maxBeliefs: 4 }),
    knowledge.projectActorConcepts(conceptOptions, concepts, { actorId: identity.actorId, worldId: identity.worldId, expectedRevision: 0, maxConcepts: 4 }),
    knowledge.projectActorBehaviour(behaviourOptions, behaviour, { actorId: identity.actorId, worldId: identity.worldId, expectedRevision: 0, maxDimensions: 4, purpose: "player-emulation" }),
  ];
  for (const view of views) expect(JSON.stringify(view)).not.toMatch(/private-continuity|private-journal/);
});

it("keeps disabled plan preparation unavailable and validates malformed shared artifacts", () => {
  expect(plans.prepareActorPlanBinding(null, { enabled: false } as never)).toEqual({ status: "disabled", reasons: ["services-disabled"] });
  expect(() => plans.parseActorPlanBinding(null)).toThrow("invalid-actor-plan-binding");
});
