import { copyActorData as copy, canonicalActorData as canonical } from "./actor-data.js";
import { actorRecord as own, actorFields as exact, actorKey as id, actorCount as count, actorKeys as ids, actorIdentity, actorSource, actorEntry as entry } from "./actor-evidence.js";
import type { ActorEvidenceIdentity, ActorEvidenceSource } from "./actor-evidence.js";

type Chooser = "direct-player" | "approved-proposal" | "delegated-ai" | "npc" | "script" | "reflex" | "simulation";
type Purpose = "character" | "player-emulation";
/** Explicit classification version and bounded signal units; no game balancing rule or provider. */
export interface ActorBehaviourOptions {
  identity: ActorEvidenceIdentity;
  policy: { version: string; methodVersion: string; timeBasis: string; valueCap: number; weightCap: number;
    limits: { signals: number; dimensions: number; references: number; replay: number } };
}
interface Signal {
  id: string; dimension: string; value: number; weight: number; chooser: Chooser; methodVersion: string;
  inputRef: string; outcomeRef: string; contextRef: string; at: number; source: ActorEvidenceSource;
}
/** Private exact retained signals; derived aggregates can be rebuilt after withdrawal. */
export interface ActorBehaviourPage {
  type: "actorBehaviourPage"; version: "1.0.0"; identity: ActorEvidenceIdentity; policyBinding: string;
  revision: number; at: number; sourceCursor: number; lastParentRevision: number;
  signals: Record<string, Signal>; withdrawn: string[];
}
/** Host admission verifies original chooser, character ownership, outcome and classification evidence. */
export interface ActorBehaviourInput {
  type: "actorBehaviourInput"; version: "1.0.0"; id: string; actorId: string; worldId: string; pageId: string;
  expectedRevision: number; parentRevision: number; at: number; timeBasis: string; source: ActorEvidenceSource;
  operation: { kind: "signal"; evidenceId: string; dimension: string; value: number; weight: number; chooser: Chooser; methodVersion: string;
    inputRef: string; outcomeRef: string; contextRef: string } | { kind: "withdraw"; evidenceIds: string[] };
}
/** Retained accepted outcome, published with the same actor manifest as its prepared page. */
export interface ActorBehaviourRecord {
  type: "actorBehaviourRecord"; version: "1.0.0"; policyBinding: string; parentRevision: number;
  beforeRevision: number; afterRevision: number; input: ActorBehaviourInput;
}
type Reason = "invalid-input" | "invalid-state" | "incompatible" | "conflict" | "stale-source" | "capacity";
class BehaviourFailure extends Error { constructor(readonly reason: Reason) { super("Actor behaviour operation rejected."); } }
function fail(reason: Reason): never { throw new BehaviourFailure(reason); }
const chooser = (v: unknown): v is Chooser => typeof v === "string" && ["direct-player", "approved-proposal", "delegated-ai", "npc", "script", "reflex", "simulation"].includes(v);
const human = (v: Chooser) => v === "direct-player" || v === "approved-proposal";
function config(raw: ActorBehaviourOptions): ActorBehaviourOptions {
  const o = copy(raw);
  if (!own(o) || !exact(o, ["identity", "policy"]) || !actorIdentity(o.identity) || !own(o.policy)) fail("invalid-input");
  const p = o.policy;
  if (!exact(p, ["version", "methodVersion", "timeBasis", "valueCap", "weightCap", "limits"]) || ![p.version, p.methodVersion, p.timeBasis].every(id)
    || !count(p.valueCap) || p.valueCap < 1 || !count(p.weightCap) || p.weightCap < 1 || !own(p.limits)
    || !exact(p.limits, ["signals", "dimensions", "references", "replay"]) || !Object.values(p.limits).every(n => count(n) && n > 0 && n <= 4096)) fail("invalid-input");
  return o;
}
function aggregate(o: ActorBehaviourOptions, page: ActorBehaviourPage, purpose: Purpose, reason: Reason = "invalid-state") {
  const dimensions = new Map<string, { weighted: bigint; weights: bigint; samples: number; byChooser: Partial<Record<Chooser, number>> }>();
  for (const s of Object.values(page.signals)) {
    if (purpose === "player-emulation" && !human(s.chooser)) continue;
    const d = dimensions.get(s.dimension) ?? { weighted: 0n, weights: 0n, samples: 0, byChooser: {} };
    d.weighted += BigInt(s.value) * BigInt(s.weight);d.weights += BigInt(s.weight);d.samples++;
    d.byChooser[s.chooser] = (d.byChooser[s.chooser] ?? 0) + 1;dimensions.set(s.dimension, d);
  }
  if (dimensions.size > o.policy.limits.dimensions) fail(reason);
  return [...dimensions.keys()].sort().map(key => {
    const d = dimensions.get(key)!, limit = BigInt(Number.MAX_SAFE_INTEGER);
    if (d.weighted < -limit || d.weighted > limit || d.weights > limit) fail(reason);
    return { id: key, score: Number(d.weighted) / Number(d.weights), sampleCount: d.samples, byChooser: d.byChooser };
  });
}
function checked(o: ActorBehaviourOptions, raw: unknown, candidate = false): ActorBehaviourPage {
  let p: ActorBehaviourPage;
  try { p = copy(raw) as ActorBehaviourPage; }
  catch (e) { return fail(candidate && e instanceof RangeError ? "capacity" : "invalid-state"); }
  if (!own(p) || p.type !== "actorBehaviourPage" || p.version !== "1.0.0" || p.policyBinding !== canonical(o.policy)) fail("incompatible");
  if (!exact(p, ["type", "version", "identity", "policyBinding", "revision", "at", "sourceCursor", "lastParentRevision", "signals", "withdrawn"])
    || canonical(p.identity) !== canonical(o.identity) || ![p.revision, p.at, p.sourceCursor, p.lastParentRevision].every(count) || !own(p.signals)
    || Object.keys(p.signals).length > o.policy.limits.signals || !ids(p.withdrawn, o.policy.limits.references)) fail("invalid-state");
  const sequences = new Set<number>(), events = new Set<string>();
  for (const [key, s] of Object.entries(p.signals)) {
    if (!own(s) || !exact(s, ["id", "dimension", "value", "weight", "chooser", "methodVersion", "inputRef", "outcomeRef", "contextRef", "at", "source"])
      || s.id !== key || ![key, s.dimension, s.inputRef, s.outcomeRef, s.contextRef].every(id) || !Number.isSafeInteger(s.value) || Math.abs(s.value) > o.policy.valueCap
      || !count(s.weight) || s.weight < 1 || s.weight > o.policy.weightCap || !chooser(s.chooser) || s.methodVersion !== o.policy.methodVersion || !count(s.at) || s.at > p.at
      || !actorSource(s.source, o.identity) || s.source.sequence > p.sourceCursor || sequences.has(s.source.sequence) || events.has(s.source.eventId) || p.withdrawn.includes(key)) fail("invalid-state");
    sequences.add(s.source.sequence);events.add(s.source.eventId);
  }
  let previousAt = 0;
  for (const s of Object.values(p.signals).sort((a, b) => a.source.sequence - b.source.sequence)) {
    if (s.at < previousAt) fail("invalid-state");previousAt = s.at;
  }
  if (p.revision === 0 && (p.at !== 0 || p.sourceCursor !== 0 || p.lastParentRevision !== 0 || sequences.size || p.withdrawn.length)
    || p.sourceCursor === 0 && (sequences.size || p.withdrawn.length)) fail("invalid-state");
  aggregate(o, p, "character", candidate ? "capacity" : "invalid-state");
  return p;
}
/** Creates an empty bounded profile page, without changing the actor's controller or abilities. */
export function createActorBehaviourPage(options: ActorBehaviourOptions): ActorBehaviourPage {
  const o = config(options);
  return { type: "actorBehaviourPage", version: "1.0.0", identity: o.identity, policyBinding: canonical(o.policy), revision: 0, at: 0, sourceCursor: 0, lastParentRevision: 0, signals: {}, withdrawn: [] };
}
/** Strict restore preserves method/generation semantics instead of silently relearning a different profile. */
export function restoreActorBehaviourPage(options: ActorBehaviourOptions, raw: unknown): ActorBehaviourPage {
  let page: ActorBehaviourPage | undefined, incompatible = false;
  try { page = checked(config(options), raw); }
  catch (e) { incompatible = e instanceof BehaviourFailure && e.reason === "incompatible"; }
  if (!page) throw new TypeError(incompatible ? "incompatible-actor-behaviour-snapshot" : "invalid-actor-behaviour-snapshot");
  return page;
}
/** Pure preparation of admitted evidence. Staged results do not confer publication or world authority. */
export function prepareActorBehaviour(options: ActorBehaviourOptions, parent: { actorId: string; worldId: string; revision: number }, rawPage: unknown, rawInput: unknown):
  { status: "prepared"; page: ActorBehaviourPage; record: ActorBehaviourRecord } | { status: Reason } {
  try {
    const o = config(options), page = checked(o, rawPage), input = copy(rawInput) as ActorBehaviourInput;
    parent = copy(parent);
    if (!own(parent) || parent.actorId !== o.identity.actorId || parent.worldId !== o.identity.worldId || !count(parent.revision)
      || !own(input) || !exact(input, ["type", "version", "id", "actorId", "worldId", "pageId", "expectedRevision", "parentRevision", "at", "timeBasis", "source", "operation"])
      || input.type !== "actorBehaviourInput" || input.version !== "1.0.0" || !id(input.id) || input.actorId !== o.identity.actorId || input.worldId !== o.identity.worldId || input.pageId !== o.identity.pageId
      || input.timeBasis !== o.policy.timeBasis || ![input.expectedRevision, input.parentRevision, input.at].every(count)) fail("invalid-input");
    if (input.expectedRevision !== page.revision || input.parentRevision !== parent.revision || input.parentRevision < page.lastParentRevision) fail("conflict");
    if (input.at < page.at) fail("invalid-input");
    if (!actorSource(input.source, o.identity) || input.source.sequence <= page.sourceCursor || Object.values(page.signals).some(s => s.source.eventId === input.source.eventId)) fail("stale-source");
    const op = input.operation, nextRevision = page.revision + 1;
    if (!count(nextRevision)) fail("capacity");
    if (!own(op)) fail("invalid-input");
    if (op.kind === "signal") {
      if (!exact(op, ["kind", "evidenceId", "dimension", "value", "weight", "chooser", "methodVersion", "inputRef", "outcomeRef", "contextRef"])
        || ![op.evidenceId, op.dimension, op.inputRef, op.outcomeRef, op.contextRef].every(id) || !Number.isSafeInteger(op.value) || Math.abs(op.value) > o.policy.valueCap
        || !count(op.weight) || op.weight < 1 || op.weight > o.policy.weightCap || !chooser(op.chooser) || op.methodVersion !== o.policy.methodVersion) fail("invalid-input");
      if (entry(page.signals, op.evidenceId) || page.withdrawn.includes(op.evidenceId)) fail("stale-source");
      if (Object.keys(page.signals).length >= o.policy.limits.signals) fail("capacity");
      const dimensions = new Set(Object.values(page.signals).map(s => s.dimension));
      if (!dimensions.has(op.dimension) && dimensions.size >= o.policy.limits.dimensions) fail("capacity");
      page.signals[op.evidenceId] = { id: op.evidenceId, dimension: op.dimension, value: op.value, weight: op.weight, chooser: op.chooser, methodVersion: op.methodVersion,
        inputRef: op.inputRef, outcomeRef: op.outcomeRef, contextRef: op.contextRef, at: input.at, source: copy(input.source) };
    } else if (op.kind === "withdraw") {
      if (!exact(op, ["kind", "evidenceIds"]) || !ids(op.evidenceIds, o.policy.limits.references) || !op.evidenceIds.length) fail("invalid-input");
      if (op.evidenceIds.some(key => !entry(page.signals, key) && !page.withdrawn.includes(key))) fail("stale-source");
      const withdrawn = [...new Set([...page.withdrawn, ...op.evidenceIds])].sort();
      if (withdrawn.length > o.policy.limits.references) fail("capacity");
      for (const key of op.evidenceIds) delete page.signals[key];page.withdrawn = withdrawn;
    } else fail("invalid-input");
    const beforeRevision = page.revision;page.revision = nextRevision;page.at = input.at;page.sourceCursor = input.source.sequence;page.lastParentRevision = input.parentRevision;
    const value = checked(o, page, true), record: ActorBehaviourRecord = { type: "actorBehaviourRecord", version: "1.0.0", policyBinding: value.policyBinding,
      parentRevision: input.parentRevision, beforeRevision, afterRevision: value.revision, input };
    return { status: "prepared", page: copy(value), record: copy(record) };
  } catch (e) { return { status: e instanceof BehaviourFailure ? e.reason : e instanceof RangeError ? "capacity" : "invalid-input" }; }
}
/** Purpose-limited aggregate; human approvals retain distinct attribution and AI choices never become human evidence. */
export function projectActorBehaviour(options: ActorBehaviourOptions, rawPage: unknown, rawQuery: { actorId: string; worldId: string; expectedRevision: number; maxDimensions: number; purpose: Purpose }) {
  try {
    const o = config(options), page = checked(o, rawPage), query = copy(rawQuery);
    if (!own(query) || !exact(query, ["actorId", "worldId", "expectedRevision", "maxDimensions", "purpose"]) || query.actorId !== o.identity.actorId || query.worldId !== o.identity.worldId
      || query.expectedRevision !== page.revision || !count(query.maxDimensions) || query.maxDimensions > o.policy.limits.dimensions || !["character", "player-emulation"].includes(query.purpose)) throw new TypeError();
    const dimensions = aggregate(o, page, query.purpose);
    return copy({ actorId: o.identity.actorId, worldId: o.identity.worldId, purpose: query.purpose, dimensions: dimensions.slice(0, query.maxDimensions), partial: dimensions.length > query.maxDimensions });
  } catch { throw new TypeError("invalid-actor-behaviour-view"); }
}
/** Deterministic retained replay without classification, model, policy or world callbacks. */
export function replayActorBehaviour(options: ActorBehaviourOptions, records: readonly ActorBehaviourRecord[], baseline?: ActorBehaviourPage): ActorBehaviourPage {
  try {
    const o = config(options);let page = baseline === undefined ? createActorBehaviourPage(o) : checked(o, baseline);
    if (!Array.isArray(records) || records.length > o.policy.limits.replay) throw new TypeError();
    for (const raw of records) {
      const r = copy(raw);
      if (!own(r) || !exact(r, ["type", "version", "policyBinding", "parentRevision", "beforeRevision", "afterRevision", "input"]) || r.type !== "actorBehaviourRecord" || r.version !== "1.0.0"
        || r.policyBinding !== canonical(o.policy) || r.beforeRevision !== page.revision || !count(r.parentRevision) || !own(r.input) || r.parentRevision !== r.input.parentRevision) throw new TypeError();
      const result = prepareActorBehaviour(o, { actorId: o.identity.actorId, worldId: o.identity.worldId, revision: r.parentRevision }, page, r.input);
      if (result.status !== "prepared" || canonical(result.record) !== canonical(r)) throw new TypeError();page = result.page;
    }
    return checked(o, page);
  } catch { throw new TypeError("invalid-actor-behaviour-replay"); }
}
