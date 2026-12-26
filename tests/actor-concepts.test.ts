import { expect, it } from "vitest";
import { createActorConceptPage, prepareActorConcepts, projectActorConcepts, replayActorConcepts, restoreActorConceptPage } from "../src/actor-concepts.js";

const options = () => ({ identity: { actorId: "actor", worldId: "island", continuityRef: "continuity", pageId: "concept-page", journalRef: "journal", sourceGeneration: 1 },
  policy: { version: "learning-v1", timeBasis: "world-ms", understandingCap: 100, limits: { concepts: 16, evidenceRefs: 16, replay: 128 } } });
function fixture(config = options()) {
  let page = createActorConceptPage(config), parentRevision = 0, serial = 0;
  const records: Parameters<typeof replayActorConcepts>[1][number][] = [];
  const packet = (conceptId: string, understanding: number, method = "study", overrides: Record<string, unknown> = {}) => ({ type: "actorConceptInput", version: "1.0.0", id: "input-" + ++serial,
    actorId: config.identity.actorId, worldId: config.identity.worldId, pageId: config.identity.pageId, expectedRevision: page.revision, parentRevision, at: serial, timeBasis: config.policy.timeBasis,
    source: { journalRef: config.identity.journalRef, generation: config.identity.sourceGeneration, sequence: serial, eventId: "event-" + serial, originRef: "private-origin-" + serial },
    operation: { kind: "understanding", conceptId, expectedConceptRevision: page.concepts[conceptId]?.revision ?? 0, previousUnderstanding: page.concepts[conceptId]?.understanding ?? 0, understanding,
      method, facets: ["learning"], definitionRef: "definition-" + conceptId, evidenceIds: ["evidence-" + serial], receiptRef: "private-world-receipt-" + serial, ...overrides } });
  const apply = (input: unknown) => prepareActorConcepts(config, { actorId: config.identity.actorId, worldId: config.identity.worldId, revision: parentRevision }, page, input);
  const accept = (conceptId: string, understanding: number, method = "study", overrides: Record<string, unknown> = {}) => {
    const result = apply(packet(conceptId, understanding, method, overrides));expect(result.status).toBe("prepared");if (result.status !== "prepared") throw Error("not prepared");
    page = result.page;records.push(result.record);parentRevision++;expect(restoreActorConceptPage(config, page)).toEqual(page);return result;
  };
  const view = () => projectActorConcepts(config, page, { actorId: config.identity.actorId, worldId: config.identity.worldId, expectedRevision: page.revision, maxConcepts: config.policy.limits.concepts });
  return { config, records, packet, apply, accept, view, page: () => page };
}
it("retains one canonical value through distinct accepted experience and study outcomes", () => {
  const f = fixture();f.accept("light", 10, "experience", { facets: ["experiencing"] });f.accept("light", 30);
  expect(Object.keys(f.page().concepts)).toEqual(["light"]);expect(f.view().concepts[0]).toMatchObject({ id: "light", understanding: 30 });
  expect(replayActorConcepts(f.config, f.records)).toEqual(f.page());
});
it("rejects redelivery, stale concept revisions and mismatched prior understanding", () => {
  const f = fixture(), input = f.packet("light", 10);f.accept("light", 10);const before = structuredClone(f.page());
  expect(f.apply(input).status).toBe("conflict");expect(f.apply(f.packet("light", 20, "study", { expectedConceptRevision: 0 })).status).toBe("conflict");
  expect(f.apply(f.packet("light", 20, "study", { previousUnderstanding: 0 })).status).toBe("conflict");expect(f.page()).toEqual(before);
});
it("accepts explicit corrective evidence independently of recall, beliefs and existing mastery", () => {
  const f = fixture();f.accept("delicate", 100);const mastery = Object.freeze({ delicate: "world-accepted-technique" });
  expect(f.apply(f.packet("delicate", 40)).status).toBe("invalid-input");f.accept("delicate", 40, "correction");
  expect(f.view().concepts[0]!.understanding).toBe(40);expect(mastery).toEqual({ delicate: "world-accepted-technique" });
  expect(JSON.stringify(f.page())).not.toMatch(/mastery|inventory|recall|beliefConfidence/);expect(replayActorConcepts(f.config, f.records)).toEqual(f.page());
});
it("projects bounded actor-known understanding without origin, receipts or source-store references", () => {
  const f = fixture();f.accept("light", 20);f.accept("heat", 30);
  for (const service of ["analyst", "chat", "learning", "planning"]) expect(JSON.stringify({ service, concepts: f.view() })).not.toMatch(/private-origin|private-world-receipt|journalRef|continuityRef/);
  const limited = projectActorConcepts(f.config, f.page(), { actorId: "actor", worldId: "island", expectedRevision: f.page().revision, maxConcepts: 1 });expect(limited.partial).toBe(true);expect(limited.concepts).toHaveLength(1);
  expect(() => projectActorConcepts(f.config, f.page(), { actorId: "other-character", worldId: "island", expectedRevision: f.page().revision, maxConcepts: 1 })).toThrow();
  expect(() => projectActorConcepts(f.config, f.page(), { actorId: "actor", worldId: "island", expectedRevision: 0, maxConcepts: 1 })).toThrow();
});
it("requires matching retained history, policy, owner and source generation", () => {
  const f = fixture();f.accept("light", 10);const baseline = structuredClone(f.page());f.accept("light", 20);
  expect(replayActorConcepts(f.config, f.records.slice(1), baseline)).toEqual(f.page());expect(() => replayActorConcepts(f.config, f.records.slice(1))).toThrow();
  expect(() => restoreActorConceptPage({ ...f.config, policy: { ...f.config.policy, version: "future" } }, f.page())).toThrow();
  expect(() => restoreActorConceptPage({ ...f.config, identity: { ...f.config.identity, sourceGeneration: 2 } }, f.page())).toThrow();
});
it("rejects concept-capacity and out-of-scale updates atomically", () => {
  const config = options();config.policy.limits.concepts = 1;const f = fixture(config);f.accept("light", 10);const before = structuredClone(f.page());
  expect(f.apply(f.packet("heat", 10)).status).toBe("capacity");expect(f.apply(f.packet("light", 101)).status).toBe("invalid-input");expect(f.page()).toEqual(before);
});
it("has no time-only understanding decay or provider callback during replay", () => {
  const f = fixture();f.accept("light", 10);const input = f.packet("light", 10);
  expect(f.apply({ ...input, operation: { kind: "decay" }, at: 100000 }).status).toBe("invalid-input");expect(f.page().concepts.light!.understanding).toBe(10);
  expect(replayActorConcepts(f.config, f.records)).toEqual(f.page());
});
it("validates policies, source scope and malformed outcomes without changing current knowledge", () => {
  for (const invalid of [null, {}, { ...options(), identity: null }, { ...options(), policy: { ...options().policy, understandingCap: 0 } }]) expect(() => createActorConceptPage(invalid as unknown as ReturnType<typeof options>)).toThrow();
  const f = fixture();f.accept("light", 10);const before = structuredClone(f.page());
  for (const operation of [null, { kind: "decay" }, { ...f.packet("light", 20).operation, facets: [] }, { ...f.packet("light", 20).operation, evidenceIds: [] }]) expect(f.apply({ ...f.packet("light", 20), operation }).status).toBe("invalid-input");
  for (const source of [null, { journalRef: "other", generation: 1, sequence: 100, eventId: "event", originRef: "origin" },
    { journalRef: "journal", generation: 2, sequence: 100, eventId: "event", originRef: "origin" }]) expect(f.apply({ ...f.packet("light", 20), source }).status).toBe("stale-source");
  expect(f.apply({ ...f.packet("light", 20), actorId: "foreign" }).status).toBe("invalid-input");expect(f.apply({ ...f.packet("light", 20), at: 0 }).status).toBe("invalid-input");
  expect(f.apply(f.packet("light", 20, "study", { definitionRef: "new-meaning" })).status).toBe("incompatible");
  expect(f.apply(() => "private").status).toBe("invalid-input");expect(f.apply("x".repeat(300000)).status).toBe("capacity");expect(f.page()).toEqual(before);
});
it("rejects corrupted canonical values and impossible empty histories on restore", () => {
  const f = fixture();f.accept("light", 10);const saved = structuredClone(f.page());
  for (const corrupt of [(p: typeof saved) => { p.concepts.light!.understanding = 101; }, (p: typeof saved) => { p.concepts.light!.source.sequence = 100; },
    (p: typeof saved) => { p.concepts = {}; }, (p: typeof saved) => { p.identity.worldId = "foreign"; }]) {
    const page = structuredClone(saved);corrupt(page);expect(() => restoreActorConceptPage(f.config, page)).toThrow();
  }
  expect(() => restoreActorConceptPage(f.config, { ...createActorConceptPage(f.config), at: 1 })).toThrow();
  expect(() => restoreActorConceptPage(f.config, { hidden: () => "private" })).toThrow();
});
it("bounds retained evidence and serialized pages, and rejects tampered replay outcomes", () => {
  const config = options();config.policy.limits.evidenceRefs = 1;const f = fixture(config);f.accept("light", 10);const before = structuredClone(f.page());
  expect(f.apply(f.packet("light", 20)).status).toBe("capacity");expect(f.page()).toEqual(before);
  const changed = structuredClone(f.records);changed[0]!.afterRevision++;
  for (const records of [changed, [...f.records, f.records[0]!], Array(129).fill(f.records[0])]) expect(() => replayActorConcepts(f.config, records)).toThrow();
  const exhausted = { ...before, revision: Number.MAX_SAFE_INTEGER }, input = { ...f.packet("heat", 10), expectedRevision: Number.MAX_SAFE_INTEGER };
  expect(prepareActorConcepts(f.config, { actorId: "actor", worldId: "island", revision: input.parentRevision }, exhausted, input).status).toBe("capacity");
  const largeConfig = options();largeConfig.policy.limits.concepts = 4096;largeConfig.policy.limits.evidenceRefs = 4096;const large = fixture(largeConfig);let bounded = false;
  for (let n = 1; n <= 80; n++) {
    const result = large.apply(large.packet("concept-" + n, 10, "study", { evidenceIds: Array.from({ length: 100 }, (_, i) => "evidence-" + n + "-" + i + "-" + "x".repeat(40)) }));
    if (result.status !== "prepared") { expect(result.status).toBe("capacity");bounded = true;break; }
    large.accept("concept-" + n, 10, "study", { evidenceIds: Array.from({ length: 100 }, (_, i) => "evidence-" + n + "-" + i + "-" + "x".repeat(40)) });
  }
  expect(bounded).toBe(true);
});
it("counts only fully understood qualifying concepts at the world study gate", () => {
  const f = fixture(), qualifying = ["visible-one", "visible-two", "visible-three", "visible-four"];
  qualifying.forEach(name => f.accept(name, 90, "experience", { facets: ["experiencing"] }));
  const study = () => {
    const fully = qualifying.filter(id => f.page().concepts[id]!.understanding === f.config.policy.understandingCap).length;
    if (fully * 4 < qualifying.length * 3) return "not-eligible";
    f.accept("fundamental", 5, "study", { receiptRef: "private-world-gate-and-rate-receipt" });return "accepted";
  };
  const before = structuredClone(f.page());expect(study()).toBe("not-eligible");expect(f.page()).toEqual(before);
  qualifying.slice(0, 2).forEach(name => f.accept(name, 100));expect(study()).toBe("not-eligible");f.accept(qualifying[2]!, 100);expect(study()).toBe("accepted");
  expect(f.page().concepts.fundamental!.understanding).toBe(5);expect(replayActorConcepts(f.config, f.records)).toEqual(f.page());
});
it("retains accepted neutral world rates for complexity, fundamentality and combined experience", () => {
  const f = fixture();
  const policy = { baseStudy: 40, experience: 10, combined: 60, version: "neutral-rates-v1" };
  const study = (id: string, complexity: number, fundamentality: number, combined = false) => {
    const earned = Math.floor((combined ? policy.combined : policy.baseStudy) / (complexity * (fundamentality + 1)));
    f.accept(id, earned, "study", { facets: combined ? ["witnessing", "experiencing", "learning"] : ["learning"], receiptRef: "receipt-" + policy.version + "-" + id });return earned;
  };
  expect(study("simple", 1, 0)).toBe(40);expect(study("complex", 2, 0)).toBe(20);expect(study("fundamental", 2, 3)).toBe(5);expect(study("combined", 1, 0, true)).toBe(60);
  f.accept("witness", 0, "experience", { facets: ["witnessing"] });f.accept("experienced", policy.experience, "experience", { facets: ["experiencing"] });
  expect(f.page().concepts.witness!.understanding).toBe(0);expect(f.page().concepts.experienced!.understanding).toBe(10);expect(replayActorConcepts(f.config, f.records)).toEqual(f.page());
});
