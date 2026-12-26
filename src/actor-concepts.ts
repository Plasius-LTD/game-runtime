import { copyActorData as copy, canonicalActorData as canonical } from "./actor-data.js";
import { actorRecord as own, actorFields as exact, actorKey as id, actorCount as count, actorKeys as ids, actorIdentity, actorSource, actorEntry as entry } from "./actor-evidence.js";
import type { ActorEvidenceIdentity, ActorEvidenceSource } from "./actor-evidence.js";

type Method = "study" | "experience" | "correction";
type Facet = "witnessing" | "experiencing" | "learning";
/** The world chooses the learning scale and rules; the core retains accepted outcomes. */
export interface ActorConceptOptions {
  identity: ActorEvidenceIdentity;
  policy: { version: string; timeBasis: string; understandingCap: number; limits: { concepts: number; evidenceRefs: number; replay: number } };
}
interface Concept {
  id: string; revision: number; understanding: number; definitionRef: string; evidenceIds: string[];
  method: Method; facets: Facet[]; receiptRef: string; source: ActorEvidenceSource;
}
/** Private canonical values; memory traces link to this page instead of owning copies. */
export interface ActorConceptPage {
  type: "actorConceptPage"; version: "1.0.0"; identity: ActorEvidenceIdentity; policyBinding: string;
  revision: number; at: number; sourceCursor: number; lastParentRevision: number; concepts: Record<string, Concept>;
}
/** The host verifies study admission/rates and receipts against the current world and actor before preparation. */
export interface ActorConceptInput {
  type: "actorConceptInput"; version: "1.0.0"; id: string; actorId: string; worldId: string; pageId: string;
  expectedRevision: number; parentRevision: number; at: number; timeBasis: string; source: ActorEvidenceSource;
  operation: { kind: "understanding"; conceptId: string; expectedConceptRevision: number; previousUnderstanding: number; understanding: number;
    method: Method; facets: Facet[]; definitionRef: string; evidenceIds: string[]; receiptRef: string };
}
/** Accepted only once its prepared page is published by the authenticated actor manifest. */
export interface ActorConceptRecord {
  type: "actorConceptRecord"; version: "1.0.0"; policyBinding: string; parentRevision: number;
  beforeRevision: number; afterRevision: number; input: ActorConceptInput;
}
type Reason = "invalid-input" | "invalid-state" | "incompatible" | "conflict" | "stale-source" | "capacity";
class ConceptFailure extends Error { constructor(readonly reason: Reason) { super("Actor concept operation rejected."); } }
function fail(reason: Reason): never { throw new ConceptFailure(reason); }
const method = (v: unknown): v is Method => v === "study" || v === "experience" || v === "correction";
const facets = (v: unknown): v is Facet[] => Array.isArray(v) && v.length > 0 && v.length <= 3 && new Set(v).size === v.length
  && v.every(f => f === "witnessing" || f === "experiencing" || f === "learning");
function config(raw: ActorConceptOptions): ActorConceptOptions {
  const o = copy(raw);
  if (!own(o) || !exact(o, ["identity", "policy"]) || !actorIdentity(o.identity) || !own(o.policy)) fail("invalid-input");
  const p = o.policy;
  if (!exact(p, ["version", "timeBasis", "understandingCap", "limits"]) || !id(p.version) || !id(p.timeBasis) || !count(p.understandingCap) || p.understandingCap < 1
    || !own(p.limits) || !exact(p.limits, ["concepts", "evidenceRefs", "replay"]) || !Object.values(p.limits).every(n => count(n) && n > 0 && n <= 4096)) fail("invalid-input");
  return o;
}
function checked(o: ActorConceptOptions, raw: unknown, candidate = false): ActorConceptPage {
  let p: ActorConceptPage;
  try { p = copy(raw) as ActorConceptPage; }
  catch (e) { return fail(candidate && e instanceof RangeError ? "capacity" : "invalid-state"); }
  if (!own(p) || p.type !== "actorConceptPage" || p.version !== "1.0.0" || p.policyBinding !== canonical(o.policy)) fail("incompatible");
  if (!exact(p, ["type", "version", "identity", "policyBinding", "revision", "at", "sourceCursor", "lastParentRevision", "concepts"])
    || canonical(p.identity) !== canonical(o.identity) || ![p.revision, p.at, p.sourceCursor, p.lastParentRevision].every(count)
    || !own(p.concepts) || Object.keys(p.concepts).length > o.policy.limits.concepts) fail("invalid-state");
  const sequences = new Set<number>(), events = new Set<string>();
  for (const [key, c] of Object.entries(p.concepts)) {
    if (!own(c) || !exact(c, ["id", "revision", "understanding", "definitionRef", "evidenceIds", "method", "facets", "receiptRef", "source"])
      || c.id !== key || !id(key) || !count(c.revision) || c.revision < 1 || c.revision > p.revision || !count(c.understanding) || c.understanding > o.policy.understandingCap
      || !id(c.definitionRef) || !ids(c.evidenceIds, o.policy.limits.evidenceRefs) || !c.evidenceIds.length || !method(c.method) || !facets(c.facets) || !id(c.receiptRef)
      || !actorSource(c.source, o.identity) || c.source.sequence > p.sourceCursor || sequences.has(c.source.sequence) || events.has(c.source.eventId)) fail("invalid-state");
    sequences.add(c.source.sequence);events.add(c.source.eventId);
  }
  if (p.revision === 0 ? p.at !== 0 || p.sourceCursor !== 0 || p.lastParentRevision !== 0 || sequences.size > 0 : sequences.size === 0) fail("invalid-state");
  return p;
}
/** Creates a bounded empty concept page, not an actor, ability or storage system. */
export function createActorConceptPage(options: ActorConceptOptions): ActorConceptPage {
  const o = config(options);
  return { type: "actorConceptPage", version: "1.0.0", identity: o.identity, policyBinding: canonical(o.policy), revision: 0, at: 0, sourceCursor: 0, lastParentRevision: 0, concepts: {} };
}
/** Strict restore never substitutes an empty page for unsupported policy/history. */
export function restoreActorConceptPage(options: ActorConceptOptions, raw: unknown): ActorConceptPage {
  let page: ActorConceptPage | undefined, incompatible = false;
  try { page = checked(config(options), raw); }
  catch (e) { incompatible = e instanceof ConceptFailure && e.reason === "incompatible"; }
  if (!page) throw new TypeError(incompatible ? "incompatible-actor-concepts-snapshot" : "invalid-actor-concepts-snapshot");
  return page;
}
/** Pure outcome preparation. Independently verified world admission and atomic actor publication are host responsibilities. */
export function prepareActorConcepts(options: ActorConceptOptions, parent: { actorId: string; worldId: string; revision: number }, rawPage: unknown, rawInput: unknown):
  { status: "prepared"; page: ActorConceptPage; record: ActorConceptRecord } | { status: Reason } {
  try {
    const o = config(options), page = checked(o, rawPage), input = copy(rawInput) as ActorConceptInput;
    parent = copy(parent);
    if (!own(parent) || parent.actorId !== o.identity.actorId || parent.worldId !== o.identity.worldId || !count(parent.revision)
      || !own(input) || !exact(input, ["type", "version", "id", "actorId", "worldId", "pageId", "expectedRevision", "parentRevision", "at", "timeBasis", "source", "operation"])
      || input.type !== "actorConceptInput" || input.version !== "1.0.0" || !id(input.id) || input.actorId !== o.identity.actorId || input.worldId !== o.identity.worldId || input.pageId !== o.identity.pageId
      || input.timeBasis !== o.policy.timeBasis || ![input.expectedRevision, input.parentRevision, input.at].every(count)) fail("invalid-input");
    if (input.expectedRevision !== page.revision || input.parentRevision !== parent.revision || input.parentRevision < page.lastParentRevision) fail("conflict");
    if (input.at < page.at) fail("invalid-input");
    const op = input.operation;
    if (!own(op) || !exact(op, ["kind", "conceptId", "expectedConceptRevision", "previousUnderstanding", "understanding", "method", "facets", "definitionRef", "evidenceIds", "receiptRef"])
      || op.kind !== "understanding" || !id(op.conceptId) || !count(op.expectedConceptRevision) || !count(op.previousUnderstanding) || !count(op.understanding) || op.understanding > o.policy.understandingCap
      || !method(op.method) || !facets(op.facets) || !id(op.definitionRef) || !ids(op.evidenceIds, o.policy.limits.evidenceRefs) || !op.evidenceIds.length || !id(op.receiptRef)) fail("invalid-input");
    const old = entry(page.concepts, op.conceptId);
    if (op.expectedConceptRevision !== (old?.revision ?? 0) || op.previousUnderstanding !== (old?.understanding ?? 0)) fail("conflict");
    if (old && old.definitionRef !== op.definitionRef) fail("incompatible");
    if (op.understanding < op.previousUnderstanding && op.method !== "correction") fail("invalid-input");
    if (!actorSource(input.source, o.identity) || input.source.sequence <= page.sourceCursor
      || Object.values(page.concepts).some(c => c.source.eventId === input.source.eventId)) fail("stale-source");
    const nextRevision = page.revision + 1;
    if (!count(nextRevision) || !old && Object.keys(page.concepts).length >= o.policy.limits.concepts) fail("capacity");
    const evidenceIds = [...new Set([...(op.method === "correction" ? [] : old?.evidenceIds ?? []), ...op.evidenceIds])].sort();
    if (evidenceIds.length > o.policy.limits.evidenceRefs) fail("capacity");
    page.concepts[op.conceptId] = { id: op.conceptId, revision: nextRevision, understanding: op.understanding, definitionRef: op.definitionRef, evidenceIds,
      method: op.method, facets: [...op.facets], receiptRef: op.receiptRef, source: copy(input.source) };
    const beforeRevision = page.revision;
    page.revision = nextRevision;page.at = input.at;page.sourceCursor = input.source.sequence;page.lastParentRevision = input.parentRevision;
    const value = checked(o, page, true), record: ActorConceptRecord = { type: "actorConceptRecord", version: "1.0.0", policyBinding: value.policyBinding,
      parentRevision: input.parentRevision, beforeRevision, afterRevision: value.revision, input };
    return { status: "prepared", page: copy(value), record: copy(record) };
  } catch (e) { return { status: e instanceof ConceptFailure ? e.reason : e instanceof RangeError ? "capacity" : "invalid-input" }; }
}
/** Detached actor-known values, without private origin, rule receipts or source-store addresses. */
export function projectActorConcepts(options: ActorConceptOptions, rawPage: unknown, rawQuery: { actorId: string; worldId: string; expectedRevision: number; maxConcepts: number }) {
  try {
    const o = config(options), p = checked(o, rawPage), query = copy(rawQuery);
    if (!own(query) || !exact(query, ["actorId", "worldId", "expectedRevision", "maxConcepts"]) || query.actorId !== o.identity.actorId || query.worldId !== o.identity.worldId
      || query.expectedRevision !== p.revision || !count(query.maxConcepts) || query.maxConcepts > o.policy.limits.concepts) throw new TypeError();
    const keys = Object.keys(p.concepts).sort();
    return copy({ actorId: o.identity.actorId, worldId: o.identity.worldId, understandingCap: o.policy.understandingCap,
      concepts: keys.slice(0, query.maxConcepts).map(key => { const c = p.concepts[key]!;return { id: c.id, understanding: c.understanding, evidenceIds: [...c.evidenceIds] }; }), partial: keys.length > query.maxConcepts });
  } catch { throw new TypeError("invalid-actor-concepts-view"); }
}
/** Replays one retained ordered window without calling learning policy, a model or world authority. */
export function replayActorConcepts(options: ActorConceptOptions, records: readonly ActorConceptRecord[], baseline?: ActorConceptPage): ActorConceptPage {
  try {
    const o = config(options);let page = baseline === undefined ? createActorConceptPage(o) : checked(o, baseline);
    if (!Array.isArray(records) || records.length > o.policy.limits.replay) throw new TypeError();
    for (const raw of records) {
      const r = copy(raw);
      if (!own(r) || !exact(r, ["type", "version", "policyBinding", "parentRevision", "beforeRevision", "afterRevision", "input"]) || r.type !== "actorConceptRecord" || r.version !== "1.0.0"
        || r.policyBinding !== canonical(o.policy) || r.beforeRevision !== page.revision || !count(r.parentRevision) || !own(r.input) || r.parentRevision !== r.input.parentRevision) throw new TypeError();
      const result = prepareActorConcepts(o, { actorId: o.identity.actorId, worldId: o.identity.worldId, revision: r.parentRevision }, page, r.input);
      if (result.status !== "prepared" || canonical(result.record) !== canonical(r)) throw new TypeError();page = result.page;
    }
    return checked(o, page);
  } catch { throw new TypeError("invalid-actor-concepts-replay"); }
}
