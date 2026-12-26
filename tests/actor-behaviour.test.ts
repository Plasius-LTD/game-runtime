import { expect, it } from "vitest";
import { createActorBehaviourPage, prepareActorBehaviour, projectActorBehaviour, replayActorBehaviour, restoreActorBehaviourPage } from "../src/actor-behaviour.js";

const options = () => ({ identity: { actorId: "actor", worldId: "island", continuityRef: "continuity", pageId: "behaviour-page", journalRef: "journal", sourceGeneration: 1 },
  policy: { version: "behaviour-v1", methodVersion: "classification-v1", timeBasis: "world-ms", valueCap: 100, weightCap: 100, limits: { signals: 16, dimensions: 8, references: 64, replay: 128 } } });
function fixture(config = options()) {
  let page = createActorBehaviourPage(config), parentRevision = 0, serial = 0;
  const records: Parameters<typeof replayActorBehaviour>[1][number][] = [];
  const packet = (operation: Record<string, unknown>) => ({ type: "actorBehaviourInput", version: "1.0.0", id: "input-" + ++serial,
    actorId: config.identity.actorId, worldId: config.identity.worldId, pageId: config.identity.pageId, expectedRevision: page.revision, parentRevision, at: serial, timeBasis: config.policy.timeBasis,
    source: { journalRef: config.identity.journalRef, generation: config.identity.sourceGeneration, sequence: serial, eventId: "event-" + serial, originRef: "private-origin-" + serial }, operation });
  const apply = (input: unknown) => prepareActorBehaviour(config, { actorId: config.identity.actorId, worldId: config.identity.worldId, revision: parentRevision }, page, input);
  const accept = (operation: Record<string, unknown>) => {
    const result = apply(packet(operation));expect(result.status).toBe("prepared");if (result.status !== "prepared") throw Error("not prepared");
    page = result.page;records.push(result.record);parentRevision++;expect(restoreActorBehaviourPage(config, page)).toEqual(page);return result;
  };
  const view = (purpose: "character" | "player-emulation" = "character") => projectActorBehaviour(config, page, { actorId: config.identity.actorId, worldId: config.identity.worldId, expectedRevision: page.revision, maxDimensions: config.policy.limits.dimensions, purpose });
  return { config, records, packet, apply, accept, view, page: () => page };
}
const signal = (evidenceId: string, chooser = "direct-player", value = 10, dimension = "power-seeking") => ({ kind: "signal", evidenceId, chooser, value, dimension, weight: 1, methodVersion: "classification-v1",
  inputRef: "private-input-" + evidenceId, outcomeRef: "private-outcome-" + evidenceId, contextRef: "private-context" });
it("aggregates sourced character tendencies separately from concept, mastery and world facts", () => {
  const f = fixture();f.accept(signal("one", "direct-player", 10));f.accept({ ...signal("two", "direct-player", 40), weight: 2 });
  expect(f.view().dimensions[0]).toMatchObject({ id: "power-seeking", score: 30, sampleCount: 2 });
  expect(JSON.stringify(f.page())).not.toMatch(/understanding|mastery|inventory|abilityGrant/);expect(replayActorBehaviour(f.config, f.records)).toEqual(f.page());
});
it("never teaches the player-emulation profile from a clone's own choices as human ground truth", () => {
  const f = fixture();f.accept(signal("human", "direct-player", 10));f.accept(signal("approval", "approved-proposal", 30));f.accept(signal("clone", "delegated-ai", 90));
  const human = f.view("player-emulation").dimensions[0]!;expect(human).toMatchObject({ score: 20, sampleCount: 2 });expect(human.byChooser).toEqual({ "direct-player": 1, "approved-proposal": 1 });
  expect(f.view().dimensions[0]!.sampleCount).toBe(3);
});
it("distinguishes NPC, script, reflex and simulation evidence without relabelling it player input", () => {
  const f = fixture();for (const chooser of ["npc", "script", "reflex", "simulation"]) f.accept(signal(chooser, chooser));
  expect(f.view().dimensions[0]!.byChooser).toEqual({ npc: 1, script: 1, reflex: 1, simulation: 1 });expect(f.view("player-emulation").dimensions).toEqual([]);
});
it("honours fresh repeated choices but rejects redelivery and reused evidence identity", () => {
  const f = fixture(), first = f.packet(signal("one"));f.accept(signal("one"));f.accept(signal("two"));const before = structuredClone(f.page());
  expect(f.view().dimensions[0]!.sampleCount).toBe(2);expect(f.apply(first).status).toBe("conflict");expect(f.apply(f.packet(signal("one"))).status).toBe("stale-source");expect(f.page()).toEqual(before);
});
it("recomputes aggregates after exact withdrawal without resurrecting earlier evidence", () => {
  const f = fixture();f.accept(signal("one", "direct-player", 10));f.accept(signal("two", "direct-player", 90));f.accept({ kind: "withdraw", evidenceIds: ["two"] });
  expect(f.view().dimensions[0]).toMatchObject({ score: 10, sampleCount: 1 });expect(f.apply(f.packet(signal("two"))).status).toBe("stale-source");
  f.accept({ kind: "withdraw", evidenceIds: ["one"] });expect(f.view().dimensions).toEqual([]);expect(replayActorBehaviour(f.config, f.records)).toEqual(f.page());
});
it("rejects foreign characters, private-origin projection and stale manifest reads", () => {
  const f = fixture();f.accept(signal("one"));
  for (const service of ["analyst", "chat", "learning", "planning"]) expect(JSON.stringify({ service, profile: f.view() })).not.toMatch(/private-origin|private-input|private-outcome|private-context|journalRef|continuityRef/);
  expect(() => projectActorBehaviour(f.config, f.page(), { actorId: "another-character", worldId: "island", expectedRevision: f.page().revision, maxDimensions: 1, purpose: "character" })).toThrow();
  expect(() => projectActorBehaviour(f.config, f.page(), { actorId: "actor", worldId: "island", expectedRevision: 0, maxDimensions: 1, purpose: "player-emulation" })).toThrow();
});
it("bounds retained signals and rejects unknown withdrawal without altering the prior profile", () => {
  const config = options();config.policy.limits.signals = 1;const f = fixture(config);f.accept(signal("one"));const before = structuredClone(f.page());
  expect(f.apply(f.packet(signal("two"))).status).toBe("capacity");expect(f.apply(f.packet({ kind: "withdraw", evidenceIds: ["missing"] })).status).toBe("stale-source");expect(f.page()).toEqual(before);
});
it("requires explicit method/policy and retained replay generation", () => {
  const f = fixture();expect(f.apply(f.packet({ ...signal("one"), methodVersion: "unknown" })).status).toBe("invalid-input");f.accept(signal("one"));const baseline = structuredClone(f.page());f.accept(signal("two"));
  expect(replayActorBehaviour(f.config, f.records.slice(1), baseline)).toEqual(f.page());expect(() => replayActorBehaviour(f.config, f.records.slice(1))).toThrow();
  expect(() => restoreActorBehaviourPage({ ...f.config, identity: { ...f.config.identity, sourceGeneration: 2 } }, f.page())).toThrow();
  expect(() => restoreActorBehaviourPage({ ...f.config, policy: { ...f.config.policy, methodVersion: "future" } }, f.page())).toThrow();
});
it("rejects coerced chooser categories instead of treating arrays as provenance labels", () => {
  const f = fixture(), before = structuredClone(f.page());
  for (const chooser of [["direct-player"], ["npc"], null, "unknown"]) {
    expect(f.apply(f.packet({ ...signal("one"), chooser })).status).toBe("invalid-input");expect(f.page()).toEqual(before);
  }
});
it("validates policies, frames and source order without accepting malformed evidence", () => {
  for (const invalid of [null, {}, { ...options(), identity: null }, { ...options(), policy: { ...options().policy, weightCap: 0 } }]) expect(() => createActorBehaviourPage(invalid as unknown as ReturnType<typeof options>)).toThrow();
  const f = fixture();f.accept(signal("one"));const before = structuredClone(f.page());
  for (const operation of [null, { kind: "invent-ability" }, { kind: "withdraw", evidenceIds: [] }, { ...signal("two"), weight: 0 }, { ...signal("two"), value: 101 }]) expect(f.apply({ ...f.packet(signal("two")), operation }).status).toBe("invalid-input");
  expect(f.apply({ ...f.packet(signal("two")), actorId: "foreign" }).status).toBe("invalid-input");expect(f.apply({ ...f.packet(signal("two")), at: 0 }).status).toBe("invalid-input");
  for (const source of [null, { journalRef: "other", generation: 1, sequence: 100, eventId: "event", originRef: "origin" },
    { journalRef: "journal", generation: 1, sequence: 100, eventId: "event-1", originRef: "origin" }]) expect(f.apply({ ...f.packet(signal("two")), source }).status).toBe("stale-source");
  expect(f.apply(() => "private").status).toBe("invalid-input");expect(f.apply("x".repeat(300000)).status).toBe("capacity");expect(f.page()).toEqual(before);
});
it("rejects corrupted signals, reversed chronology and unsupported private state", () => {
  const f = fixture();f.accept(signal("one"));f.accept(signal("two"));const saved = structuredClone(f.page());
  for (const corrupt of [(p: typeof saved) => { p.signals.one!.value = 101; }, (p: typeof saved) => { p.signals.two!.source.eventId = "event-1"; },
    (p: typeof saved) => { p.signals.one!.at = 2;p.signals.two!.at = 1; }, (p: typeof saved) => { p.withdrawn = ["one"]; }]) {
    const page = structuredClone(saved);corrupt(page);expect(() => restoreActorBehaviourPage(f.config, page)).toThrow();
  }
  expect(() => restoreActorBehaviourPage(f.config, { ...createActorBehaviourPage(f.config), at: 1 })).toThrow();
  expect(() => restoreActorBehaviourPage(f.config, { hidden: () => "private" })).toThrow();
  expect(() => restoreActorBehaviourPage(f.config, { ...saved, version: "future" })).toThrow();
});
it("bounds dimensions, withdrawal tombstones, safe aggregate arithmetic and revision counters", () => {
  const config = options();config.policy.limits.dimensions = 1;config.policy.limits.references = 1;const f = fixture(config);f.accept(signal("one"));
  expect(f.apply(f.packet(signal("two", "direct-player", 10, "kindness"))).status).toBe("capacity");f.accept(signal("two"));
  const malformed = structuredClone(f.page());malformed.signals.two!.dimension = "kindness";expect(() => restoreActorBehaviourPage(f.config, malformed)).toThrow();
  f.accept({ kind: "withdraw", evidenceIds: ["one"] });const before = structuredClone(f.page());expect(f.apply(f.packet({ kind: "withdraw", evidenceIds: ["two"] })).status).toBe("capacity");expect(f.page()).toEqual(before);
  const exhausted = { ...before, revision: Number.MAX_SAFE_INTEGER }, input = { ...f.packet(signal("three")), expectedRevision: Number.MAX_SAFE_INTEGER };
  expect(prepareActorBehaviour(f.config, { actorId: "actor", worldId: "island", revision: input.parentRevision }, exhausted, input).status).toBe("capacity");
  const wideConfig = options();wideConfig.policy.valueCap = Number.MAX_SAFE_INTEGER;const wide = fixture(wideConfig);
  expect(wide.apply(wide.packet({ ...signal("one", "direct-player", Number.MAX_SAFE_INTEGER), weight: 2 })).status).toBe("capacity");expect(wide.page().signals).toEqual({});
});
it("bounds serialized pages and rejects altered or oversized accepted replay windows", () => {
  const f = fixture();f.accept(signal("one"));const changed = structuredClone(f.records);changed[0]!.afterRevision++;
  for (const records of [changed, [...f.records, f.records[0]!], Array(129).fill(f.records[0])]) expect(() => replayActorBehaviour(f.config, records)).toThrow();
  const config = options();config.policy.limits.signals = 4096;const large = fixture(config), page = createActorBehaviourPage(config), template = f.page().signals.one!;let bounded = false;
  // Construct a valid near-full retained baseline; replay behavior is checked separately above.
  for (let n = 1; n <= 1000; n++) {
    const id = "signal-" + n + "-" + "x".repeat(40), item = { ...structuredClone(template), id, at: n,
      inputRef: "input-" + n + "-" + "x".repeat(40), outcomeRef: "outcome-" + n + "-" + "x".repeat(40),
      source: { ...template.source, sequence: n, eventId: "event-" + n + "-" + "x".repeat(40), originRef: "origin-" + n + "-" + "x".repeat(40) } };
    page.signals[id] = item;page.revision = n;page.at = n;page.sourceCursor = n;
    if (Buffer.byteLength(JSON.stringify(page)) > 256 * 1024) {
      delete page.signals[id];page.revision--;page.at--;page.sourceCursor--;
      expect(restoreActorBehaviourPage(config, page)).toEqual(page);const before = structuredClone(page);
      const input = { ...large.packet({ ...signal(id), inputRef: item.inputRef, outcomeRef: item.outcomeRef }), at: n, expectedRevision: page.revision, source: item.source };
      expect(prepareActorBehaviour(config, { actorId: "actor", worldId: "island", revision: 0 }, page, input).status).toBe("capacity");expect(page).toEqual(before);bounded = true;break;
    }
  }
  expect(bounded).toBe(true);
});
