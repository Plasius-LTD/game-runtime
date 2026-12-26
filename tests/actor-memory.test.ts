import { describe, expect, it } from "vitest";
import { createActorMemoryPage, prepareActorMemory, projectActorMemory, replayActorMemory, restoreActorMemoryPage } from "../src/actor-memory.js";

const identity = { actorId: "actor", worldId: "island", continuityRef: "continuity", pageId: "page-one", journalRef: "journal", sourceGeneration: 1 };
const policy = { version: "fixture-v1", timeBasis: "fixture-clock", recallCap: 100, weights: { witnessing: 3, experiencing: 9, learning: 6 }, decayNumerator: 1, decayDenominator: 10, compactBelow: 2,
  limits: { traces: 32, contributions: 8, beliefs: 16, textChars: 512, references: 128, replay: 256 } };
const options = () => ({ identity: { ...identity }, policy: structuredClone(policy) });
function fixture(config = options()) {
  let page = createActorMemoryPage(config), serial = 0, parentRevision = 0;
  const records: Parameters<typeof replayActorMemory>[1][number][] = [];
  const packet = (operation: Record<string, unknown>, at = page.at, sequence: number | null = null) => ({ type: "actorMemoryInput", version: "1.0.0", id: "input-" + ++serial,
    actorId: identity.actorId, worldId: identity.worldId, pageId: identity.pageId, expectedRevision: page.revision, parentRevision, at, timeBasis: config.policy.timeBasis,
    source: sequence === null ? null : { journalRef: identity.journalRef, generation: 1, sequence, eventId: "source-" + sequence, originRef: "private-origin-" + sequence }, operation });
  const apply = (input: unknown) => prepareActorMemory(config, { actorId: identity.actorId, worldId: identity.worldId, revision: parentRevision }, page, input);
  const accept = (operation: Record<string, unknown>, at = page.at, sequence: number | null = null) => {
    const result = apply(packet(operation, at, sequence));expect(result.status).toBe("prepared");if (result.status !== "prepared") throw Error("not prepared");
    page = result.page;records.push(result.record);parentRevision++;
    expect(restoreActorMemoryPage(config, page)).toEqual(page);return result;
  };
  const view = (at = page.at) => projectActorMemory(config, page, { actorId: identity.actorId, worldId: identity.worldId, at, timeBasis: config.policy.timeBasis, expectedRevision: page.revision, maxTraces: config.policy.limits.traces, maxBeliefs: config.policy.limits.beliefs });
  return { config, packet, apply, accept, view, records, page: () => page };
}
function contribution(traceId: string, evidenceId: string, facets = ["experiencing"]) {
  return { kind: "contribute", traceId, evidenceId, text: "Observed invented light", facets, conceptRefs: ["light"],
    sourceBelief: "present observation", uncertainty: 0.4,
    origin: { contextId: "private-dream-context", embodimentId: "signal", controllerId: "private-controller", kind: "dream" } };
}
const compact = (f: ReturnType<typeof fixture>, ids: string[], revisions?: number[]) => ({ kind: "compact", summaryId: "summary", text: "Derived recollection of observed light", lineageRef: "private-summary-lineage",
  sources: ids.map((id, n) => ({ id, revision: revisions?.[n] ?? f.page().traces[id]!.revision })) });

describe("actor memory pages and fallible recall", () => {
  it("weights facets under explicit policy without duplicating a concept value", () => {
    const f = fixture();f.accept(contribution("witness", "evidence-1", ["witnessing"]), 0, 1);f.accept(contribution("experience", "evidence-2"), 0, 2);f.accept(contribution("combined", "evidence-3", ["witnessing", "experiencing", "learning"]), 0, 3);
    const byId = Object.fromEntries(f.view().memories.map(m => [m.id, m]));expect(byId.witness!.recall).toBe(3);expect(byId.experience!.recall).toBe(9);expect(byId.combined!.recall).toBe(18);
    expect(byId.combined!.conceptRefs).toEqual(["light"]);expect(JSON.stringify(f.page())).not.toContain('"understanding"');
  });
  it("honours a new repeated experience but rejects replayed source evidence", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1", ["witnessing"]), 0, 1);
    const input = f.packet(contribution("trace", "evidence-2", ["witnessing"]), 0, 2), prepared = f.apply(input);expect(prepared.status).toBe("prepared");
    f.accept(contribution("trace", "evidence-2", ["witnessing"]), 0, 2);const before = structuredClone(f.page());
    expect(f.apply(input).status).toBe("conflict");expect(f.apply(f.packet(contribution("trace", "evidence-3"), 0, 2)).status).toBe("stale-source");
    expect(f.page()).toEqual(before);expect(f.view().memories[0]!.recall).toBe(6);
  });
  it("allows uncertain source recollection while excluding real origin from every cognitive port", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);
    for (const service of ["analyst", "chat", "learning", "planning"]) {
      const input = { service, memory: f.view() }, encoded = JSON.stringify(input);
      expect(encoded).not.toMatch(/private-origin|private-dream-context|private-controller|private-summary-lineage|continuityRef|journalRef/);
      expect(input.memory.memories[0]!.fragments[0]).toMatchObject({ sourceBelief: "present observation", uncertainty: 0.4 });
    }
    expect(JSON.stringify(f.page())).toContain("private-dream-context");
  });
  it("decays recall on explicit time while concept links remain and grouped elapsed time agrees", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);const before = structuredClone(f.page());
    expect(f.view(14).memories[0]!.recall).toBe(8);expect(f.page()).toEqual(before);
    f.accept({ kind: "decay" }, 7);f.accept({ kind: "decay" }, 14);expect(f.view().memories[0]!.recall).toBe(8);
    f.accept({ kind: "decay" }, 100);expect(f.view().memories[0]).toMatchObject({ recall: 0, conceptRefs: ["light"] });
    expect(f.apply(f.packet({ kind: "decay" }, 99)).status).toBe("invalid-input");
  });
  it("revises fallible beliefs using accessible contrary evidence without granting world facts or mastery", () => {
    const f = fixture();f.accept(contribution("first", "evidence-1"), 0, 1);
    f.accept({ kind: "belief", id: "bridge", claim: "The bridge seems safe", confidence: 0.9, supporting: ["evidence-1"], contradicting: [] }, 0, 2);
    f.accept(contribution("contrary", "evidence-3"), 0, 3);
    f.accept({ kind: "belief", id: "bridge", claim: "The bridge may be unsafe", confidence: 0.4, supporting: [], contradicting: ["evidence-3"] }, 0, 4);
    expect(f.view().beliefs).toEqual([{ id: "bridge", claim: "The bridge may be unsafe", confidence: 0.4, supporting: [], contradicting: ["evidence-3"], fallible: true }]);
    expect(JSON.stringify(f.page())).not.toMatch(/mastery|abilityGrant|inventory/);
    expect(f.apply(f.packet({ kind: "belief", id: "hidden", claim: "Unknown", confidence: 1, supporting: ["private-origin-1"], contradicting: [] }, 0, 5)).status).toBe("stale-source");
  });
  it("atomically compacts weak detail while preserving sourced attribution, uncertainty and concept links", () => {
    const f = fixture();f.accept(contribution("first", "evidence-1"), 0, 1);f.accept(contribution("second", "evidence-2", ["witnessing"]), 0, 2);
    const originals = structuredClone(f.page());f.accept({ kind: "decay" }, 100);f.accept(compact(f, ["first", "second"]));
    const view = f.view();expect(view.memories).toHaveLength(1);expect(view.memories[0]).toMatchObject({ id: "summary", derived: true, conceptRefs: ["light"] });
    expect(view.memories[0]!.attributions.map(a => a.id)).toEqual(["evidence-1", "evidence-2"]);
    expect(view.memories[0]!.attributions.every(a => a.uncertainty === 0.4)).toBe(true);expect(JSON.stringify(view)).not.toContain("private-summary-lineage");
    expect(originals.traces.first!.sources[0]!.origin.contextId).toBe("private-dream-context");
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
  });
  it("rejects compaction after source revision changes even with a refreshed page precondition", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept({ kind: "decay" }, 100);
    const proposal = compact(f, ["trace"]);f.accept(contribution("trace", "evidence-2"), 100, 2);const before = structuredClone(f.page());
    expect(f.apply(f.packet(proposal)).status).toBe("stale-source");expect(f.page()).toEqual(before);
  });
  it("replays accepted summary outcomes without calling any summarizer and requires its retained baseline", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);const baseline = structuredClone(f.page());
    f.accept({ kind: "decay" }, 100);f.accept(compact(f, ["trace"]));
    expect(replayActorMemory(f.config, f.records.slice(1), baseline)).toEqual(f.page());
    expect(() => replayActorMemory(f.config, f.records.slice(1))).toThrow("invalid-actor-memory-replay");
  });
  it("rejects foreign owners, erasure generations, unsupported versions and altered policy without losing state", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);const saved = structuredClone(f.page());
    expect(() => projectActorMemory(f.config, saved, { actorId: "foreign", worldId: identity.worldId, at: 0, timeBasis: f.config.policy.timeBasis, expectedRevision: saved.revision, maxTraces: 1, maxBeliefs: 1 })).toThrow();
    expect(() => restoreActorMemoryPage({ ...f.config, identity: { ...identity, sourceGeneration: 2 } }, saved)).toThrow();
    expect(() => restoreActorMemoryPage(f.config, { ...saved, version: "future" })).toThrow("incompatible-actor-memory-snapshot");
    expect(() => restoreActorMemoryPage({ ...f.config, policy: { ...policy, decayNumerator: 2 } }, saved)).toThrow("incompatible-actor-memory-snapshot");
    expect(f.page()).toEqual(saved);
  });
  it("bounds hot pages and leaves the prior page untouched when a prepared update cannot fit", () => {
    const config = options();config.policy.limits.traces = 1;const f = fixture(config);f.accept(contribution("first", "evidence-1"), 0, 1);const before = structuredClone(f.page());
    expect(f.apply(f.packet(contribution("second", "evidence-2"), 0, 2)).status).toBe("capacity");expect(f.page()).toEqual(before);
  });
  it("does not refresh the recall clock or discard fractional decay during compaction", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1", ["witnessing"]), 0, 1);f.accept({ kind: "decay" }, 17);
    const before = f.view(20).memories[0]!.recall;expect(before).toBe(1);
    f.accept(compact(f, ["trace"]));expect(f.view(20).memories[0]!.recall).toBe(before);
  });

  it("saturates reinforced recall without carrying decay debt beyond its configured cap", () => {
    const configured = options();configured.policy.recallCap = 20;const f = fixture(configured);
    f.accept(contribution("trace", "evidence-1", ["witnessing"]), 0, 1);f.accept({ kind: "decay" }, 17);
    f.accept(contribution("trace", "evidence-2", ["witnessing", "experiencing", "learning"]), 17, 2);
    f.accept(contribution("trace", "evidence-3"), 17, 3);expect(f.view(20).memories[0]!.recall).toBe(20);
  });

  it("withdraws exact evidence and rebuilds remaining recall without changing concept mastery", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);
    f.accept({ ...contribution("trace", "evidence-2", ["witnessing"]), conceptRefs: ["heat"] }, 10, 2);
    f.accept({ kind: "withdraw", evidenceIds: ["evidence-1"] }, 20, 3);
    expect(f.view().memories[0]).toMatchObject({ recall: 2, conceptRefs: ["heat"] });
    expect(f.view().memories[0]!.fragments.map(v => v.id)).toEqual(["evidence-2"]);
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
  });
  it("invalidates a sourced summary and dependent belief while retaining later independent experience", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept({ kind: "decay" }, 100);f.accept(compact(f, ["trace"]));
    f.accept({ kind: "belief", id: "light", claim: "The old account may be reliable", confidence: 0.8, supporting: ["evidence-1"], contradicting: [] }, 100, 2);
    f.accept({ ...contribution("summary", "evidence-3"), text: "A later independent observation" }, 100, 3);
    f.accept({ kind: "withdraw", evidenceIds: ["evidence-1"] }, 100, 4);
    expect(f.view().beliefs).toEqual([]);expect(f.view().memories[0]!.derived).toBe(false);
    expect(f.view().memories[0]!.fragments.map(v => v.text)).toEqual(["A later independent observation"]);
    expect(JSON.stringify(f.view())).not.toContain("Derived recollection");
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
  });
  it("never resurrects withdrawn evidence when a correction is later withdrawn", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept({ kind: "withdraw", evidenceIds: ["evidence-1"] }, 0, 2);
    f.accept({ kind: "withdraw", evidenceIds: ["evidence-1"] }, 0, 3);expect(f.view().memories).toEqual([]);
    expect(f.apply(f.packet(contribution("trace", "evidence-1"), 0, 4)).status).toBe("stale-source");
    f.accept(contribution("trace", "new-independent-evidence"), 0, 4);expect(f.view().memories).toHaveLength(1);
    expect(f.apply(f.packet({ kind: "withdraw", evidenceIds: ["new-independent-evidence", "unknown-source"] }, 0, 5)).status).toBe("stale-source");
    expect(f.view().memories).toHaveLength(1);
  });
  it("refuses old or unpublished pages against the current authenticated manifest revision", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);const old = structuredClone(f.page());
    f.accept({ kind: "decay" }, 1);
    expect(() => projectActorMemory(f.config, old, { actorId: identity.actorId, worldId: identity.worldId, at: 1, timeBasis: f.config.policy.timeBasis, expectedRevision: f.page().revision, maxTraces: 1, maxBeliefs: 1 })).toThrow();
  });
  it("reports serialized working-page capacity without retiring any retained evidence", () => {
    const config = options();config.policy.limits.textChars = 8192;config.policy.limits.contributions = 128;const f = fixture(config);let bounded = false;
    for (let sequence = 1; sequence <= 128; sequence++) {
      const op = { ...contribution("large", "evidence-" + sequence), text: "x".repeat(8192) }, before = structuredClone(f.page()), result = f.apply(f.packet(op, 0, sequence));
      if (result.status !== "prepared") { expect(result.status).toBe("capacity");expect(f.page()).toEqual(before);bounded = true;break; }
      f.accept(op, 0, sequence);
    }
    expect(bounded).toBe(true);
  });

  it("rejects reversed reinforcement chronology in a retained page", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept(contribution("trace", "evidence-2"), 10, 2);
    const malformed = structuredClone(f.page());malformed.traces.trace!.sources[0]!.at = 10;malformed.traces.trace!.sources[1]!.at = 0;
    expect(() => restoreActorMemoryPage(f.config, malformed)).toThrow("invalid-actor-memory-snapshot");
  });

  it("binds the explicit decay axis instead of mixing world and real-time units", () => {
    const configured = { ...options(), policy: { ...structuredClone(policy), timeBasis: "world-axis" } }, f = fixture(configured);
    const input = { ...f.packet(contribution("trace", "evidence-1"), 0, 1), timeBasis: "world-axis" };
    expect(f.apply(input).status).toBe("prepared");
    expect(f.apply({ ...input, timeBasis: "real-axis" }).status).toBe("invalid-input");
  });

  it("rejects malformed contributions and unknown operations atomically", () => {
    const f = fixture(), good = contribution("trace", "evidence-1"), before = structuredClone(f.page());
    const invalid = [null, {}, { kind: "invent-ability" }, { ...good, extra: true }, { ...good, facets: [] },
      { ...good, facets: ["learning", "learning"] }, { ...good, facets: ["omniscience"] }, { ...good, conceptRefs: ["light", "light"] },
      { ...good, uncertainty: 1.1 }, { ...good, text: "x".repeat(513) }, { ...good, origin: { ...good.origin, controllerId: 42 } }];
    for (const operation of invalid) {
      expect(f.apply({ ...f.packet(good, 0, 1), operation }).status).toBe("invalid-input");expect(f.page()).toEqual(before);
    }
    for (const source of [null, { journalRef: "foreign", generation: 1, sequence: 1, eventId: "event", originRef: "origin" },
      { journalRef: "journal", generation: 2, sequence: 1, eventId: "event", originRef: "origin" }]) {
      expect(f.apply({ ...f.packet(good, 0, 1), source }).status).toBe("stale-source");expect(f.page()).toEqual(before);
    }
  });

  it("bounds contributions, beliefs, withdrawal tombstones and exhausted revisions without losing the baseline", () => {
    const configured = options();configured.policy.limits.contributions = 1;configured.policy.limits.beliefs = 1;configured.policy.limits.references = 1;
    const f = fixture(configured);f.accept(contribution("first", "evidence-1"), 0, 1);const before = structuredClone(f.page());
    expect(f.apply(f.packet(contribution("first", "evidence-2"), 0, 2)).status).toBe("capacity");expect(f.page()).toEqual(before);
    f.accept({ kind: "belief", id: "one", claim: "Seems bright", confidence: 0.5, supporting: ["evidence-1"], contradicting: [] }, 0, 2);
    expect(f.apply(f.packet({ kind: "belief", id: "two", claim: "Seems warm", confidence: 0.5, supporting: ["evidence-1"], contradicting: [] }, 0, 3)).status).toBe("capacity");
    f.accept({ kind: "withdraw", evidenceIds: ["evidence-1"] }, 0, 3);f.accept(contribution("second", "evidence-4"), 0, 4);
    const retained = structuredClone(f.page());expect(f.apply(f.packet({ kind: "withdraw", evidenceIds: ["evidence-4"] }, 0, 5)).status).toBe("capacity");expect(f.page()).toEqual(retained);
    const exhausted = { ...retained, revision: Number.MAX_SAFE_INTEGER };
    expect(prepareActorMemory(f.config, { actorId: identity.actorId, worldId: identity.worldId, revision: 4 }, exhausted,
      { ...f.packet({ kind: "decay" }), expectedRevision: Number.MAX_SAFE_INTEGER }).status).toBe("capacity");
  });

  it("requires exact retained snapshot structure and rejects conflicting or invented evidence", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept(contribution("trace", "evidence-2"), 0, 2);
    const before = structuredClone(f.page());
    const corruptions = [
      (p: typeof before) => { p.traces.trace!.sources[1]!.source.eventId = "source-1"; },
      (p: typeof before) => { p.traces.trace!.sources[1]!.source.sequence = 1; },
      (p: typeof before) => { p.traces.trace!.conceptRefs = ["invented"]; },
      (p: typeof before) => { p.withdrawn = ["evidence-1"]; },
      (p: typeof before) => { p.sourceCursor = 1; },
      (p: typeof before) => { p.revision = 0; },
      (p: typeof before) => { p.traces.trace!.sources = []; }
    ];
    for (const corrupt of corruptions) { const page = structuredClone(before);corrupt(page);expect(() => restoreActorMemoryPage(f.config, page)).toThrow("invalid-actor-memory-snapshot"); }
    expect(f.page()).toEqual(before);
  });

  it("returns detached, deterministic bounded projections with explicit omissions", () => {
    const f = fixture();f.accept(contribution("z", "evidence-z"), 0, 1);f.accept(contribution("a", "evidence-a"), 0, 2);
    const query = { actorId: identity.actorId, worldId: identity.worldId, at: 0, timeBasis: policy.timeBasis, expectedRevision: f.page().revision, maxTraces: 1, maxBeliefs: 0 };
    const result = projectActorMemory(f.config, f.page(), query);expect(result.partial).toBe(true);expect(result.memories.map(m => m.id)).toEqual(["a"]);
    result.memories[0]!.fragments[0]!.text = "changed";expect(f.view().memories[0]!.fragments[0]!.text).toBe("Observed invented light");
    for (const bad of [{ ...query, maxTraces: 33 }, { ...query, maxBeliefs: -1 }, { ...query, timeBasis: "other-clock" }]) expect(() => projectActorMemory(f.config, f.page(), bad)).toThrow("invalid-actor-memory-view");
  });

  it("rejects altered, out-of-order and oversized replay pages without calling live providers", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept({ kind: "decay" }, 10);
    const changed = structuredClone(f.records);changed[1]!.afterRevision++;
    for (const records of [changed, [...f.records].reverse(), [...f.records, f.records[1]!], Array(257).fill(f.records[0])]) expect(() => replayActorMemory(f.config, records)).toThrow("invalid-actor-memory-replay");
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
  });

  it("sanitizes invalid policy, non-JSON state and oversized input failures", () => {
    for (const invalid of [null, {}, { ...options(), extra: true }, { ...options(), identity: null },
      { ...options(), policy: { ...policy, decayDenominator: 0 } }]) {
      expect(() => createActorMemoryPage(invalid as unknown as ReturnType<typeof options>)).toThrow("invalid-actor-memory-policy");
    }
    const f = fixture();expect(() => restoreActorMemoryPage(f.config, { secret: () => "private" })).toThrow("invalid-actor-memory-snapshot");
    expect(() => restoreActorMemoryPage(null as unknown as ReturnType<typeof options>, f.page())).toThrow("invalid-actor-memory-snapshot");
    expect(f.apply(() => "private").status).toBe("invalid-input");expect(f.apply("x".repeat(300000)).status).toBe("capacity");
    expect(() => restoreActorMemoryPage(f.config, { ...f.page(), at: 1 })).toThrow("invalid-actor-memory-snapshot");
  });

  it("validates retained summary and belief evidence instead of trusting serialized derived data", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);f.accept({ kind: "decay" }, 100);f.accept(compact(f, ["trace"]));
    f.accept({ kind: "belief", id: "light", claim: "Seems bright", confidence: 0.5, supporting: ["evidence-1"], contradicting: [] }, 100, 2);
    const saved = structuredClone(f.page());
    const corruptions = [
      (p: typeof saved) => { p.traces.summary!.summary!.base.recall = 101; },
      (p: typeof saved) => { p.traces.summary!.summary!.attributions.push({ ...p.traces.summary!.summary!.attributions[0]! }); },
      (p: typeof saved) => { p.traces.summary!.summary!.attributions[0]!.id = "summary"; },
      (p: typeof saved) => { p.beliefs.light!.confidence = -1; }
    ];
    for (const corrupt of corruptions) { const page = structuredClone(saved);corrupt(page);expect(() => restoreActorMemoryPage(f.config, page)).toThrow("invalid-actor-memory-snapshot"); }
    expect(f.page()).toEqual(saved);
  });

  it("rejects malformed maintenance, belief and withdrawal proposals while preserving valid evidence", () => {
    const f = fixture();f.accept(contribution("trace", "evidence-1"), 0, 1);const before = structuredClone(f.page());
    for (const operation of [{ kind: "decay", extra: true }, { kind: "belief", id: "light", claim: "Bright", confidence: 0.5, supporting: ["evidence-1"], contradicting: ["evidence-1"] },
      { kind: "withdraw", evidenceIds: [] }, { ...compact(f, ["trace"]), sources: [] }]) {
      expect(f.apply(f.packet(operation)).status).toBe("invalid-input");expect(f.page()).toEqual(before);
    }
    expect(f.apply(f.packet({ kind: "decay" }, 0, 2)).status).toBe("invalid-input");
    expect(f.apply(f.packet({ ...compact(f, ["trace"]), summaryId: "evidence-1" })).status).toBe("stale-source");
    expect(f.apply(f.packet(compact(f, ["trace"]))).status).toBe("stale-source");
    expect(f.apply(f.packet(compact(f, ["missing"], [1]))).status).toBe("stale-source");
    const config = options();config.policy.limits.references = 1;const limited = fixture(config);limited.accept(contribution("trace", "evidence-1"), 0, 1);
    expect(limited.apply(limited.packet({ ...contribution("trace", "evidence-2"), conceptRefs: ["heat"] }, 0, 2)).status).toBe("capacity");
  });

  it("retains unaffected summary baselines and beliefs while withdrawing an unrelated saturated experience", () => {
    const config = options();config.policy.recallCap = 10;const f = fixture(config);
    f.accept(contribution("first", "evidence-1"), 0, 1);f.accept({ kind: "decay" }, 100);f.accept(compact(f, ["first"]));
    f.accept(contribution("summary", "evidence-2"), 100, 2);f.accept(contribution("summary", "evidence-3"), 100, 3);
    f.accept(contribution("unrelated", "evidence-4"), 100, 4);f.accept({ kind: "belief", id: "light", claim: "Seems bright", confidence: 0.5, supporting: ["evidence-1"], contradicting: [] }, 100, 5);
    f.accept({ kind: "withdraw", evidenceIds: ["evidence-4"] }, 100, 6);
    expect(f.view().memories[0]).toMatchObject({ id: "summary", derived: true, recall: 10 });expect(f.view().beliefs).toHaveLength(1);
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
  });

  it("compacts nested summaries with lineage and rejects attribution overflow atomically", () => {
    const config = options();config.policy.compactBelow = 20;const f = fixture(config);
    f.accept(contribution("witness", "evidence-1", ["witnessing"]), 0, 1);f.accept(contribution("experience", "evidence-2"), 0, 2);
    f.accept(compact(f, ["witness", "experience"]));expect(f.view().memories[0]!.recall).toBe(9);
    f.accept({ ...compact(f, ["summary"]), summaryId: "nested" });expect(f.view().memories[0]!.attributions.map(a => a.id)).toEqual(["evidence-1", "evidence-2", "summary"]);
    expect(replayActorMemory(f.config, f.records)).toEqual(f.page());
    const limitedConfig = options();limitedConfig.policy.limits.references = 2;const limited = fixture(limitedConfig);
    limited.accept(contribution("trace", "evidence-1"), 0, 1);limited.accept(contribution("trace", "evidence-2"), 0, 2);limited.accept({ kind: "decay" }, 200);limited.accept(compact(limited, ["trace"]));
    const before = structuredClone(limited.page());expect(limited.apply(limited.packet({ ...compact(limited, ["summary"]), summaryId: "nested" })).status).toBe("capacity");expect(limited.page()).toEqual(before);
  });

  it("orders unequal recall and multiple fallible beliefs deterministically", () => {
    for (const names of [["z", "a"], ["a", "z"]]) {
      const f = fixture();f.accept(contribution("witness", "evidence-1", ["witnessing"]), 0, 1);f.accept(contribution("experience", "evidence-2"), 0, 2);
      names.forEach((name, n) => f.accept({ kind: "belief", id: name, claim: "An uncertain claim", confidence: 0.5, supporting: ["evidence-1"], contradicting: [] }, 0, n + 3));
      expect(f.view().memories.map(m => m.id)).toEqual(["experience", "witness"]);expect(f.view().beliefs.map(b => b.id)).toEqual(["a", "z"]);
    }
  });

});
