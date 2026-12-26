import { copyActorData as copy, canonicalActorData as canonical } from "./actor-data.js";

type Facet = "witnessing" | "experiencing" | "learning";
/** Explicit page ownership; the host verifies this against current character and erasure authority. */
export interface ActorMemoryIdentity {
  actorId: string; worldId: string; continuityRef: string; pageId: string; journalRef: string; sourceGeneration: number;
}
/** Game policy supplies all weights, elapsed-time units and working-set budgets. */
export interface ActorMemoryPolicy {
  version: string; timeBasis: string; recallCap: number; weights: Record<Facet, number>;
  decayNumerator: number; decayDenominator: number; compactBelow: number;
  limits: { traces: number; contributions: number; beliefs: number; textChars: number; references: number; replay: number };
}
export interface ActorMemoryOptions { identity: ActorMemoryIdentity; policy: ActorMemoryPolicy }
interface Source { journalRef: string; generation: number; sequence: number; eventId: string; originRef: string }
interface Origin { contextId: string; embodimentId: string | null; controllerId: string | null; kind: string }
interface Attribution { id: string; sourceBelief: string; uncertainty: number }
interface Contribution extends Attribution { at: number; conceptRefs: string[]; text: string; facets: Facet[]; source: Source; origin: Origin }
interface RecallBaseline { recall: number; recallAt: number; decayRemainder: number; conceptRefs: string[] }
interface Summary { base: RecallBaseline; text: string; evidenceId: string; lineageRef: string; sources: { id: string; revision: number }[]; attributions: Attribution[]; uncertainty: number }
interface Trace {
  id: string; revision: number; recall: number; recallAt: number; decayRemainder: number; conceptRefs: string[];
  sources: Contribution[]; summary: Summary | null;
}
interface Belief { id: string; revision: number; claim: string; confidence: number; supporting: string[]; contradicting: string[]; source: Source }
/** Private bounded page. Durable originals and other pages stay behind authenticated host references. */
export interface ActorMemoryPage {
  type: "actorMemoryPage"; version: "1.0.0"; identity: ActorMemoryIdentity; policyBinding: string;
  revision: number; at: number; sourceCursor: number; lastParentRevision: number;
  traces: Record<string, Trace>; beliefs: Record<string, Belief>; withdrawn: string[];
}
export type ActorMemoryOperation = {
  kind: "contribute"; traceId: string; evidenceId: string; text: string; facets: Facet[];
  conceptRefs: string[]; sourceBelief: string; uncertainty: number; origin: Origin;
} | { kind: "decay" } | { kind: "withdraw"; evidenceIds: string[] } | {
  kind: "belief"; id: string; claim: string; confidence: number; supporting: string[]; contradicting: string[];
} | { kind: "compact"; summaryId: string; text: string; lineageRef: string; sources: { id: string; revision: number }[] };
/** Preparation input; neither this DTO nor a prepared page confers publication/world authority. */
export interface ActorMemoryInput {
  type: "actorMemoryInput"; version: "1.0.0"; id: string; actorId: string; worldId: string; pageId: string;
  expectedRevision: number; parentRevision: number; at: number; timeBasis: string; source: Source | null; operation: ActorMemoryOperation;
}
/** Retain only after the host commits this outcome with the actor's authenticated parent revision. */
export interface ActorMemoryRecord {
  type: "actorMemoryRecord"; version: "1.0.0"; policyBinding: string; parentRevision: number;
  beforeRevision: number; afterRevision: number; input: ActorMemoryInput;
}
type Reason = "invalid-input" | "invalid-state" | "incompatible" | "conflict" | "stale-source" | "capacity";
export type ActorMemoryPreparation = { status: "prepared"; page: ActorMemoryPage; record: ActorMemoryRecord } | { status: Reason };
class MemoryFailure extends Error { constructor(readonly reason: Reason) { super("Actor memory operation rejected."); } }
function fail(reason: Reason): never { throw new MemoryFailure(reason); }
const own = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: object, keys: string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const probability = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1;
const ids = (v: unknown, limit: number): v is string[] => Array.isArray(v) && v.length <= limit && v.every(id) && new Set(v).size === v.length;
const index = <T>(map: Record<string, T>, key: string): T | undefined => Object.hasOwn(map, key) ? map[key] : undefined;
const text = (v: unknown, policy: ActorMemoryPolicy): v is string => typeof v === "string" && v.length > 0 && v.length <= policy.limits.textChars;
function config(raw: ActorMemoryOptions): ActorMemoryOptions {
  const v = copy(raw);
  if (!own(v) || !exact(v, ["identity", "policy"])) throw new TypeError("invalid-actor-memory-policy");
  const p = v.policy, i = v.identity;
  if (!own(i) || !exact(i, ["actorId", "worldId", "continuityRef", "pageId", "journalRef", "sourceGeneration"])
    || ![i.actorId, i.worldId, i.continuityRef, i.pageId, i.journalRef].every(id) || !count(i.sourceGeneration) || i.sourceGeneration < 1
    || !own(p) || !exact(p, ["version", "timeBasis", "recallCap", "weights", "decayNumerator", "decayDenominator", "compactBelow", "limits"])
    || !id(p.version) || !id(p.timeBasis) || !count(p.recallCap) || p.recallCap < 1 || !count(p.decayNumerator) || !count(p.decayDenominator) || p.decayDenominator < 1
    || !count(p.compactBelow) || p.compactBelow > p.recallCap || !own(p.weights) || !exact(p.weights, ["witnessing", "experiencing", "learning"])
    || !Object.values(p.weights).every(n => count(n) && n <= p.recallCap) || !own(p.limits)
    || !exact(p.limits, ["traces", "contributions", "beliefs", "textChars", "references", "replay"])
    || !Object.entries(p.limits).every(([k, n]) => count(n) && n > 0 && n <= (k === "textChars" ? 8192 : k === "replay" ? 1000 : 4096))) throw new TypeError("invalid-actor-memory-policy");
  return v;
}
function validSource(v: unknown, o: ActorMemoryOptions): v is Source {
  return own(v) && exact(v, ["journalRef", "generation", "sequence", "eventId", "originRef"]) && v.journalRef === o.identity.journalRef
    && v.generation === o.identity.sourceGeneration && count(v.sequence) && v.sequence > 0 && id(v.eventId) && id(v.originRef);
}
function validOrigin(v: unknown): v is Origin {
  return own(v) && exact(v, ["contextId", "embodimentId", "controllerId", "kind"]) && id(v.contextId) && id(v.kind)
    && (v.embodimentId === null || id(v.embodimentId)) && (v.controllerId === null || id(v.controllerId));
}
function validAttribution(v: unknown, p: ActorMemoryPolicy): v is Attribution {
  return own(v) && exact(v, ["id", "sourceBelief", "uncertainty"]) && id(v.id) && text(v.sourceBelief, p) && probability(v.uncertainty);
}
function attributions(t: Trace): Attribution[] {
  return [...(t.summary?.attributions ?? []), ...t.sources.map(s => ({ id: s.id, sourceBelief: s.sourceBelief, uncertainty: s.uncertainty }))];
}
function evidenceIds(page: ActorMemoryPage): Set<string> {
  return new Set(Object.values(page.traces).flatMap(t => [...attributions(t).map(a => a.id), ...(t.summary ? [t.summary.evidenceId] : [])]));
}
function checkedPage(o: ActorMemoryOptions, raw: unknown, candidate = false): ActorMemoryPage {
  let p: ActorMemoryPage;
  try { p = copy(raw) as ActorMemoryPage; } catch (e) { return fail(candidate && e instanceof RangeError ? "capacity" : "invalid-state"); }
  if (!own(p) || p.type !== "actorMemoryPage" || p.version !== "1.0.0" || p.policyBinding !== canonical(o.policy)) fail("incompatible");
  if (!exact(p, ["type", "version", "identity", "policyBinding", "revision", "at", "sourceCursor", "lastParentRevision", "traces", "beliefs", "withdrawn"])
    || canonical(p.identity) !== canonical(o.identity) || ![p.revision, p.at, p.sourceCursor, p.lastParentRevision].every(count)
    || !ids(p.withdrawn, o.policy.limits.references) || !own(p.traces) || !own(p.beliefs) || Object.keys(p.traces).length > o.policy.limits.traces || Object.keys(p.beliefs).length > o.policy.limits.beliefs) fail("invalid-state");
  const known = new Set<string>(), consumed = new Set<number>(), events = new Set<string>();
  const uniqueSource = (source: Source) => { if (consumed.has(source.sequence) || events.has(source.eventId)) fail("invalid-state");consumed.add(source.sequence);events.add(source.eventId); };
  for (const [key, t] of Object.entries(p.traces)) {
    if (!own(t) || !exact(t, ["id", "revision", "recall", "recallAt", "decayRemainder", "conceptRefs", "sources", "summary"])
      || t.id !== key || !id(key) || !count(t.revision) || t.revision < 1 || t.revision > p.revision || !count(t.recall) || t.recall > o.policy.recallCap
      || t.recall === 0 && t.decayRemainder !== 0 || !count(t.recallAt) || t.recallAt > p.at || !count(t.decayRemainder) || t.decayRemainder >= o.policy.decayDenominator
      || !ids(t.conceptRefs, o.policy.limits.references) || !Array.isArray(t.sources) || t.sources.length > o.policy.limits.contributions) fail("invalid-state");
    let sequence = 0, previousAt = 0;
    for (const s of t.sources) {
      if (!own(s) || !exact(s, ["id", "at", "conceptRefs", "text", "sourceBelief", "uncertainty", "facets", "source", "origin"]) || !id(s.id) || !text(s.text, o.policy)
        || !count(s.at) || s.at > t.recallAt || s.at < previousAt || !ids(s.conceptRefs, o.policy.limits.references) || !text(s.sourceBelief, o.policy) || !probability(s.uncertainty) || !Array.isArray(s.facets) || !s.facets.length || s.facets.length > 3
        || new Set(s.facets).size !== s.facets.length || !s.facets.every(f => Object.hasOwn(o.policy.weights, f)) || !validOrigin(s.origin)
        || !validSource(s.source, o) || s.source.sequence <= sequence || s.source.sequence > p.sourceCursor || known.has(s.id)) fail("invalid-state");
      sequence = s.source.sequence;previousAt = s.at;known.add(s.id);uniqueSource(s.source);
    }
    if (t.summary !== null) {
      const s = t.summary;
      if (!own(s) || !exact(s, ["base", "text", "evidenceId", "lineageRef", "sources", "attributions", "uncertainty"]) || !text(s.text, o.policy) || s.evidenceId !== key
        || !own(s.base) || !exact(s.base, ["recall", "recallAt", "decayRemainder", "conceptRefs"]) || !count(s.base.recall) || s.base.recall > o.policy.recallCap
        || !count(s.base.recallAt) || s.base.recallAt > t.recallAt || !count(s.base.decayRemainder) || s.base.decayRemainder >= o.policy.decayDenominator
        || s.base.recall === 0 && s.base.decayRemainder !== 0 || !ids(s.base.conceptRefs, o.policy.limits.references) || t.sources.some(c => c.at < s.base.recallAt)
        || !id(s.lineageRef) || !probability(s.uncertainty) || !Array.isArray(s.sources) || !s.sources.length || s.sources.length > o.policy.limits.references
        || new Set(s.sources.map(r => r.id)).size !== s.sources.length || !s.sources.every(r => own(r) && exact(r, ["id", "revision"]) && id(r.id) && count(r.revision) && r.revision > 0 && r.revision < t.revision)
        || !Array.isArray(s.attributions) || !s.attributions.length || s.attributions.length > o.policy.limits.references || !s.attributions.every(a => validAttribution(a, o.policy))) fail("invalid-state");
      for (const a of s.attributions) { if (known.has(a.id)) fail("invalid-state");known.add(a.id); }
      if (known.has(s.evidenceId)) fail("invalid-state");known.add(s.evidenceId);
    } else if (!t.sources.length) fail("invalid-state");
    const concepts = [...new Set([...(t.summary?.base.conceptRefs ?? []), ...t.sources.flatMap(s => s.conceptRefs)])].sort();
    if (canonical(concepts) !== canonical(t.conceptRefs)) fail("invalid-state");
  }
  if (p.withdrawn.some(k => known.has(k)) || p.sourceCursor === 0 && (known.size > 0 || p.withdrawn.length > 0)) fail("invalid-state");
  for (const [key, b] of Object.entries(p.beliefs)) {
    if (!own(b) || !exact(b, ["id", "revision", "claim", "confidence", "supporting", "contradicting", "source"]) || b.id !== key || !id(key)
      || !count(b.revision) || b.revision < 1 || b.revision > p.revision || !text(b.claim, o.policy) || !probability(b.confidence) || !validSource(b.source, o) || b.source.sequence > p.sourceCursor
      || !ids(b.supporting, o.policy.limits.references) || !ids(b.contradicting, o.policy.limits.references) || !b.supporting.length && !b.contradicting.length
      || [...b.supporting, ...b.contradicting].some(k => !known.has(k)) || b.supporting.some(k => b.contradicting.includes(k))) fail("invalid-state");
    uniqueSource(b.source);
  }
  if (p.revision === 0 && (p.at !== 0 || p.sourceCursor !== 0 || p.lastParentRevision !== 0 || Object.keys(p.traces).length || Object.keys(p.beliefs).length || p.withdrawn.length)) fail("invalid-state");
  return p;
}
/** Creates an empty page, not another actor/controller or a durable archive. */
export function createActorMemoryPage(options: ActorMemoryOptions): ActorMemoryPage {
  const o = config(options);
  return { type: "actorMemoryPage", version: "1.0.0", identity: o.identity, policyBinding: canonical(o.policy), revision: 0, at: 0, sourceCursor: 0, lastParentRevision: 0, traces: {}, beliefs: {}, withdrawn: [] };
}
/** Strict restore never guesses a missing policy, owner, generation or older format. */
export function restoreActorMemoryPage(options: ActorMemoryOptions, raw: unknown): ActorMemoryPage {
  let page: ActorMemoryPage | undefined, reason: Reason = "invalid-state";
  try { page = checkedPage(config(options), raw); }
  catch (e) { if (e instanceof MemoryFailure) reason = e.reason; }
  if (!page) throw new TypeError(reason === "incompatible" ? "incompatible-actor-memory-snapshot" : "invalid-actor-memory-snapshot");
  return page;
}
function decayed(t: { recall: number; recallAt: number; decayRemainder: number }, at: number, p: ActorMemoryPolicy) {
  const total = BigInt(at - t.recallAt) * BigInt(p.decayNumerator) + BigInt(t.decayRemainder), loss = total / BigInt(p.decayDenominator);
  const recall = loss >= BigInt(t.recall) ? 0 : t.recall - Number(loss);
  return { recall, recallAt: at, decayRemainder: recall ? Number(total % BigInt(p.decayDenominator)) : 0 };
}
function apply(o: ActorMemoryOptions, page: ActorMemoryPage, input: ActorMemoryInput) {
  const op = input.operation, nextRevision = page.revision + 1, p = o.policy;
  if (!count(nextRevision)) fail("capacity");
  const source = () => { if (!validSource(input.source, o) || input.source.sequence <= page.sourceCursor) fail("stale-source");return input.source!; };
  if (!own(op) || typeof op.kind !== "string") fail("invalid-input");
  switch (op.kind) {
    case "contribute": {
      if (!exact(op, ["kind", "traceId", "evidenceId", "text", "facets", "conceptRefs", "sourceBelief", "uncertainty", "origin"]) || !id(op.traceId) || !id(op.evidenceId)
        || !text(op.text, p) || !text(op.sourceBelief, p) || !probability(op.uncertainty) || !validOrigin(op.origin) || !ids(op.conceptRefs, p.limits.references)
        || !Array.isArray(op.facets) || !op.facets.length || op.facets.length > 3 || new Set(op.facets).size !== op.facets.length || !op.facets.every(f => Object.hasOwn(p.weights, f))) fail("invalid-input");
      const supplied = source();if (evidenceIds(page).has(op.evidenceId) || page.withdrawn.includes(op.evidenceId)) fail("stale-source");
      let trace = index(page.traces, op.traceId);
      if (!trace) {
        if (Object.keys(page.traces).length >= p.limits.traces) fail("capacity");
        trace = { id: op.traceId, revision: nextRevision, recall: 0, recallAt: input.at, decayRemainder: 0, conceptRefs: [], sources: [], summary: null };
        page.traces[op.traceId] = trace;
      }
      if (trace.sources.length >= p.limits.contributions) fail("capacity");
      Object.assign(trace, decayed(trace, input.at, p));
      const weighted = op.facets.reduce((sum, facet) => sum + BigInt(p.weights[facet]), BigInt(trace.recall));
      trace.recall = Number(weighted > BigInt(p.recallCap) ? BigInt(p.recallCap) : weighted);
      if (weighted > BigInt(p.recallCap)) trace.decayRemainder = 0;
      trace.conceptRefs = [...new Set([...trace.conceptRefs, ...op.conceptRefs])].sort();if (trace.conceptRefs.length > p.limits.references) fail("capacity");
      trace.sources.push({ id: op.evidenceId, at: input.at, conceptRefs: [...op.conceptRefs], text: op.text, sourceBelief: op.sourceBelief, uncertainty: op.uncertainty, facets: [...op.facets], source: copy(supplied), origin: copy(op.origin) });
      trace.revision = nextRevision;page.sourceCursor = supplied.sequence;break;
    }
    case "decay": {
      if (!exact(op, ["kind"]) || input.source !== null) fail("invalid-input");
      for (const t of Object.values(page.traces)) { Object.assign(t, decayed(t, input.at, p));t.revision = nextRevision; }break;
    }
    case "belief": {
      if (!exact(op, ["kind", "id", "claim", "confidence", "supporting", "contradicting"]) || !id(op.id) || !text(op.claim, p) || !probability(op.confidence)
        || !ids(op.supporting, p.limits.references) || !ids(op.contradicting, p.limits.references) || !op.supporting.length && !op.contradicting.length
        || op.supporting.some(k => op.contradicting.includes(k))) fail("invalid-input");
      const supplied = source(), known = evidenceIds(page);if ([...op.supporting, ...op.contradicting].some(k => !known.has(k))) fail("stale-source");
      if (!index(page.beliefs, op.id) && Object.keys(page.beliefs).length >= p.limits.beliefs) fail("capacity");
      page.beliefs[op.id] = { id: op.id, revision: nextRevision, claim: op.claim, confidence: op.confidence, supporting: [...op.supporting], contradicting: [...op.contradicting], source: copy(supplied) };
      page.sourceCursor = supplied.sequence;break;
    }
    case "withdraw": {
      if (!exact(op, ["kind", "evidenceIds"]) || !ids(op.evidenceIds, p.limits.references) || !op.evidenceIds.length) fail("invalid-input");
      const supplied = source(), known = evidenceIds(page), removed = new Set(op.evidenceIds);
      if (op.evidenceIds.some(k => !known.has(k) && !page.withdrawn.includes(k))) fail("stale-source");
      for (const [key, t] of Object.entries(page.traces)) {
        const invalidSummary = !!t.summary && (removed.has(t.summary.evidenceId) || t.summary.attributions.some(a => removed.has(a.id)));
        if (invalidSummary) {
          for (const a of t.summary!.attributions) removed.add(a.id);
          removed.add(t.summary!.evidenceId);t.summary = null;
        }
        t.sources = t.sources.filter(s => !removed.has(s.id));
        if (!t.summary && !t.sources.length) { delete page.traces[key];continue; }
        let accumulated = t.summary ? { ...t.summary.base } : { recall: 0, recallAt: t.sources[0]!.at, decayRemainder: 0, conceptRefs: [] as string[] };
        for (const c of t.sources) {
          accumulated = { ...accumulated, ...decayed(accumulated, c.at, p) };
          const weighted = c.facets.reduce((sum, facet) => sum + BigInt(p.weights[facet]), BigInt(accumulated.recall));
          accumulated.recall = Number(weighted > BigInt(p.recallCap) ? BigInt(p.recallCap) : weighted);
          if (weighted > BigInt(p.recallCap)) accumulated.decayRemainder = 0;
        }
        Object.assign(t, decayed(accumulated, input.at, p));t.revision = nextRevision;
        t.conceptRefs = [...new Set([...(t.summary?.base.conceptRefs ?? []), ...t.sources.flatMap(s => s.conceptRefs)])].sort();
      }
      for (const [key, b] of Object.entries(page.beliefs)) if ([...b.supporting, ...b.contradicting].some(k => removed.has(k))) delete page.beliefs[key];
      page.withdrawn = [...new Set([...page.withdrawn, ...removed])].sort();if (page.withdrawn.length > p.limits.references) fail("capacity");
      page.sourceCursor = supplied.sequence;break;
    }
    case "compact": {
      if (!exact(op, ["kind", "summaryId", "text", "lineageRef", "sources"]) || input.source !== null || !id(op.summaryId) || !text(op.text, p) || !id(op.lineageRef)
        || !Array.isArray(op.sources) || !op.sources.length || op.sources.length > p.limits.references || new Set(op.sources.map(r => r.id)).size !== op.sources.length
        || !op.sources.every(r => own(r) && exact(r, ["id", "revision"]) && id(r.id) && count(r.revision))) fail("invalid-input");
      if (index(page.traces, op.summaryId) || evidenceIds(page).has(op.summaryId) || page.withdrawn.includes(op.summaryId)) fail("stale-source");
      const traces = op.sources.map(r => { const t = index(page.traces, r.id);if (!t || t.revision !== r.revision) fail("stale-source");if (decayed(t, input.at, p).recall > p.compactBelow) fail("stale-source");return t; });
      const attributed = traces.flatMap(t => [...attributions(t), ...(t.summary ? [{ id: t.summary.evidenceId, sourceBelief: "derived summary", uncertainty: t.summary.uncertainty }] : [])]);
      const concepts = [...new Set(traces.flatMap(t => t.conceptRefs))].sort();
      if (attributed.length > p.limits.references || concepts.length > p.limits.references) fail("capacity");
      const strongest = traces.map(t => decayed(t, input.at, p)).reduce((a, b) => b.recall > a.recall || b.recall === a.recall && b.decayRemainder < a.decayRemainder ? b : a);
      const uncertainty = Math.max(...attributed.map(a => a.uncertainty));
      for (const r of op.sources) delete page.traces[r.id];
      page.traces[op.summaryId] = { id: op.summaryId, revision: nextRevision, ...strongest, conceptRefs: concepts, sources: [],
        summary: { base: { ...strongest, conceptRefs: concepts }, text: op.text, evidenceId: op.summaryId, lineageRef: op.lineageRef, sources: copy(op.sources), attributions: attributed, uncertainty } };break;
    }
    default: fail("invalid-input");
  }
  page.revision = nextRevision;page.at = input.at;page.lastParentRevision = input.parentRevision;
}
/** Pure preparation only. The host stages immutable outputs and atomically publishes current actor references. */
export function prepareActorMemory(options: ActorMemoryOptions, parent: { actorId: string; worldId: string; revision: number }, rawPage: unknown, rawInput: unknown): ActorMemoryPreparation {
  try {
    const o = config(options), page = checkedPage(o, rawPage), input = copy(rawInput) as ActorMemoryInput;
    parent = copy(parent);
    if (!own(parent) || parent.actorId !== o.identity.actorId || parent.worldId !== o.identity.worldId || !count(parent.revision)
      || !own(input) || !exact(input, ["type", "version", "id", "actorId", "worldId", "pageId", "expectedRevision", "parentRevision", "at", "timeBasis", "source", "operation"])
      || input.timeBasis !== o.policy.timeBasis || input.type !== "actorMemoryInput" || input.version !== "1.0.0" || !id(input.id) || input.actorId !== o.identity.actorId || input.worldId !== o.identity.worldId || input.pageId !== o.identity.pageId
      || ![input.expectedRevision, input.parentRevision, input.at].every(count) || input.at < page.at) fail("invalid-input");
    if (input.expectedRevision !== page.revision || input.parentRevision !== parent.revision || input.parentRevision < page.lastParentRevision) fail("conflict");
    const beforeRevision = page.revision;apply(o, page, input);
    const checked = checkedPage(o, page, true), record: ActorMemoryRecord = { type: "actorMemoryRecord", version: "1.0.0", policyBinding: checked.policyBinding, parentRevision: input.parentRevision, beforeRevision, afterRevision: checked.revision, input };
    return { status: "prepared", page: copy(checked), record: copy(record) };
  } catch (e) { return { status: e instanceof MemoryFailure ? e.reason : e instanceof RangeError ? "capacity" : "invalid-input" }; }
}
/** Detached cognitive projection: no true origin, journal/lineage address, controller or continuity reference. */
export function projectActorMemory(options: ActorMemoryOptions, rawPage: unknown, query: { actorId: string; worldId: string; at: number; timeBasis: string; expectedRevision: number; maxTraces: number; maxBeliefs: number }) {
  try {
    const o = config(options), page = checkedPage(o, rawPage);
    if (query.timeBasis !== o.policy.timeBasis || query.actorId !== o.identity.actorId || query.worldId !== o.identity.worldId || !count(query.at) || query.at < page.at
      || !count(query.expectedRevision) || query.expectedRevision !== page.revision || !count(query.maxTraces) || query.maxTraces > o.policy.limits.traces || !count(query.maxBeliefs) || query.maxBeliefs > o.policy.limits.beliefs) throw new TypeError();
    const ordered = Object.values(page.traces).map(t => ({ t, recall: decayed(t, query.at, o.policy).recall })).sort((a, b) => b.recall - a.recall || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0));
    return copy({ actorId: o.identity.actorId, worldId: o.identity.worldId, at: query.at,
      memories: ordered.slice(0, query.maxTraces).map(({ t, recall }) => ({ id: t.id, recall, conceptRefs: [...t.conceptRefs], derived: t.summary !== null,
        fragments: [...(t.summary ? [{ id: t.summary.evidenceId, text: t.summary.text, sourceBelief: "derived summary", uncertainty: t.summary.uncertainty }] : []), ...t.sources.map(s => ({ id: s.id, text: s.text, sourceBelief: s.sourceBelief, uncertainty: s.uncertainty }))], attributions: attributions(t) })),
      beliefs: Object.values(page.beliefs).sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).slice(0, query.maxBeliefs).map(b => ({ id: b.id, claim: b.claim, confidence: b.confidence, supporting: [...b.supporting], contradicting: [...b.contradicting], fallible: true })),
      partial: Object.keys(page.traces).length > query.maxTraces || Object.keys(page.beliefs).length > query.maxBeliefs });
  } catch { throw new TypeError("invalid-actor-memory-view"); }
}
/** One bounded ordered replay page from retained accepted records; no policy/model/storage callbacks. */
export function replayActorMemory(options: ActorMemoryOptions, records: readonly ActorMemoryRecord[], baseline?: ActorMemoryPage): ActorMemoryPage {
  try {
    const o = config(options);let page = baseline === undefined ? createActorMemoryPage(o) : checkedPage(o, baseline);
    if (!Array.isArray(records) || records.length > o.policy.limits.replay) throw new TypeError();
    for (const raw of records) {
      const r = copy(raw);
      if (!own(r) || !exact(r, ["type", "version", "policyBinding", "parentRevision", "beforeRevision", "afterRevision", "input"]) || r.type !== "actorMemoryRecord" || r.version !== "1.0.0" || r.policyBinding !== canonical(o.policy)
        || r.beforeRevision !== page.revision || !count(r.parentRevision) || !own(r.input) || r.parentRevision !== r.input.parentRevision) throw new TypeError();
      const result = prepareActorMemory(o, { actorId: o.identity.actorId, worldId: o.identity.worldId, revision: r.parentRevision }, page, r.input);
      if (result.status !== "prepared" || canonical(result.record) !== canonical(r)) throw new TypeError();page = result.page;
    }
    return checkedPage(o, page);
  } catch { throw new TypeError("invalid-actor-memory-replay"); }
}
