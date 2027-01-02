import { createActorFoundation } from "./actor-foundation.js";
import type { ActorFoundationOptions, ActorTarget, ActorAuthority } from "./actor-foundation.js";
import { isActorData as plainJson, copyActorData as copy, canonicalActorData as canonical } from "./actor-data.js";
import { parseActorCheckpoint } from "./actor-checkpoint.js";
const CONTROL_VERSION = "1.2.0" as const;
type Foundation = ReturnType<typeof createActorFoundation>;
type ActorSnapshot = ReturnType<Foundation["snapshot"]>;
type ProviderKind = ActorAuthority["kind"];
type Source = ProviderKind | "world" | "delegated";
type Origin = "direct-player" | "approved-proposal" | "npc" | "script" | "delegated-ai" | "world";
type Mode = "player" | "autonomous" | "temporary-npc" | "full-npc" | "completion-only" | "disconnected" | "suspended" | "retired-npc";
/** A host-validated action definition; proposed phase references never grant world permission. */
export interface ActorControlAction {
  intent: string;
  target: ActorTarget;
  phases: string[];
  targetRef: string | null;
}
interface NamedAction extends ActorControlAction {
  id: string;
}
/** Fences a proposal against independent current control generations and logical expiry. */
export interface ActorControlLease {
  authorityEpoch: number;
  focusEpoch: number;
  taskGeneration: number;
  consentEpoch: number;
  expiresAt: number;
}
/** Private immutable outcome reference. Content and publication receipts are independently verified by the host. */
export interface ActorContinuityReference {
  reference: string;
  revision: number;
  schemaVersion: string;
  policyVersion: string;
  sourceGeneration: number;
  sourceCursor: number;
}
/** Exact, independently resolved host retirement evidence. The host must verify
 * the deliberate player confirmation, current roster revision and new ready
 * selection before returning this decision and again at its atomic commit. */
export interface ActorRetirementProof {
  oldActorId: string;
  oldWorldId: string;
  oldPlayerProviderId: string;
  nextActorId: string;
  nextWorldId: string;
  npcProviderId: string;
  expectedRosterRevision: number;
  selectionRef: string;
  confirmationRef: string;
}
/** Logical instructions and independently authorised outcomes; contains no world callbacks. */
export type ActorControlOperation = ({
  kind: "command";
  commandKind: "direct-action" | "delegate-goal";
} & ActorControlAction) | {
  kind: "commands";
  actions: NamedAction[];
} | {
  kind: "activate-goal";
} | {
  kind: "cancel";
  sequences: number[];
  reasonRef: string;
} | {
  kind: "continuity";
  slot: string;
  expected: ActorContinuityReference | null;
  next: ActorContinuityReference;
} | {
  kind: "archive";
  operationIds: string[];
  goalSequences: number[];
  archiveRef: string;
} | {
  kind: "plan";
  goalSequence: number;
  actions: NamedAction[];
} | {
  kind: "reassess-goal";
  goalSequence: number;
} | {
  kind: "goal-done";
  goalSequence: number;
  outcomeRef: string;
} | {
  kind: "grant";
  grantId: string;
  providerId: string;
  scopeRefs: string[];
  takeover?: boolean;
} | {
  kind: "revoke";
  grantId: string;
} | {
  kind: "takeover";
  providerId: string;
} | {
  kind: "return-player";
  providerId: string;
  target: ActorTarget;
  command?: NamedAction;
} | {
  kind: "retire-player";
  npcProviderId: string;
  nextActorId: string;
  nextWorldId: string;
  expectedRosterRevision: number;
  selectionRef: string;
  confirmationRef: string;
} | {
  kind: "absence-upgrade";
  grantId: string;
  ruleRef: string;
} | {
  kind: "focus";
  target: ActorTarget | null;
} | {
  kind: "disconnect";
} | {
  kind: "resume";
} | {
  kind: "reserve";
} | {
  kind: "receipt";
  operationId: string;
  worldRevision: number;
  phase: "started" | "completed" | "failed" | "not-started" | "uncertain";
  occurredAt: number;
  outcomeRef: string;
};
/** Immutable request identity binds one input to its actor, world and expected revision. */
export interface ActorControlInput {
  type: "actorControlInput";
  version: "1.0.0" | "1.1.0" | "1.2.0";
  id: string;
  actorId: string;
  worldId: string;
  expectedRevision: number;
  at: number;
  lease: ActorControlLease | null;
  operation: ActorControlOperation;
}
/** An independently verified host decision, not a boolean supplied by a model/client. */
export interface ActorControlDecision {
  allowed: boolean;
  actorId: string;
  worldId: string;
  requestId: string;
  policyVersion: string;
  providerId: string;
  decisionProviderId: string;
  source: Source;
  origin: Origin;
  reference: string;
  /** Required only for retirement; a self-asserted request reference is insufficient. */
  retirementProof?: ActorRetirementProof;
}
/** Retain this accepted input/decision in the authenticated host journal for replay. */
export interface ActorControlRecord {
  type: "actorControlRecord";
  version: "1.2.0";
  policyVersion: string;
  policyBinding: string;
  continuityRef: string;
  beforeRevision: number;
  afterRevision: number;
  input: ActorControlInput;
  decision: ActorControlDecision;
}
interface Goal {
  sequence: number;
  intent: string;
  target: ActorTarget;
  status: "active" | "needs-reassessment" | "cancelled" | "completed";
  generation: number;
  source: Source;
  origin: Origin;
  sourceRef: string;
  decisionProviderId: string;
}
interface Work extends ActorControlAction {
  sequence: number;
  commandId: string;
  commandKind: "direct-action" | "delegate-goal";
  goalSequence: number | null;
  step: number;
  cancelRef: string | null;
  begunAt: number | null;
  operationId: string | null;
  source: Source;
  sourceRef: string;
  originProviderId: string;
  origin: Origin;
  decisionProviderId: string;
}
interface Operation {
  id: string;
  commandSequence: number;
  step: number;
  phaseRef: string;
  targetRef: string | null;
  lease: ActorControlLease;
  state: "reserved" | "started" | "uncertain" | "completed" | "failed" | "not-started";
  issuedAt: number;
  startedAt: number | null;
  receiptPhase: "started" | "completed" | "failed" | "not-started" | "uncertain" | null;
  source: Source;
  origin: Origin;
  decisionProviderId: string;
  sourceRef: string;
  originProviderId: string;
  goalSequence: number | null;
  worldRevision: number;
  occurredAt: number | null;
  outcomeRef: string | null;
}
interface Output {
  origin?: Origin;
  decisionProviderId?: string;
  source?: Source;
  sourceRef?: string;
  originProviderId?: string;
  operationId?: string;
  commandSequence?: number;
  phaseRef?: string;
  targetRef?: string | null;
  goalSequence?: number;
}
interface AdmissionReceipt {
  id: string;
  fingerprint: string;
  beforeRevision: number;
  afterRevision: number;
  output: Output | null;
}
/** Private versioned state; cognitive projections must not receive this checkpoint. */
export interface ActorControlSnapshot {
  type: "actorControlSnapshot";
  version: "1.2.0";
  policyVersion: string;
  policyBinding: string;
  actor: ActorSnapshot;
  at: number;
  mode: Mode;
  playerAssociated: boolean;
  /** Present only in retired-npc checkpoints, not exposed in the routing view. */
  retirement?: ActorRetirementProof;
  consentEpoch: number;
  taskGeneration: number;
  consent: {
    id: string;
    providerId: string;
    scopeRefs: string[];
    active: boolean;
    sourceRef: string;
    playerProviderId: string;
    decisionProviderId: string;
    origin: Origin;
    grantedAt: number;
  } | null;
  activeGoal: number | null;
  goals: Record<string, Goal>;
  work: Record<string, Work>;
  operations: Record<string, Operation>;
  disconnect: {
    at: number;
    commandSequence: number | null;
  } | null;
  receipts: AdmissionReceipt[];
  archiveRef: string | null;
  continuity: Record<string, ActorContinuityReference>;
}
/** Trusted world policy and bounded retention; no game-specific balancing rules. */
export interface ActorControlOptions {
  actor: Omit<ActorFoundationOptions, "revisionRequired">;
  policyVersion: string;
  completionProviderId: string;
  maxReceipts?: number;
  maxOperations?: number;
  maxGoals?: number;
  replayPageSize?: number;
  maxContinuityRefs?: number;
}
/** Minimal detached routing state without private continuity, evidence or action history. */
export interface ActorControlView {
  actorId: string;
  worldId: string;
  providerId: string;
  providerKind: ProviderKind;
  authorityEpoch: number;
  focusEpoch: number;
  revision: number;
  focus: ActorTarget | null;
  mode: Mode;
  consentEpoch: number;
  taskGeneration: number;
  activeGoal: number | null;
}
interface Ports {
  authorize?(input: ActorControlInput, view: ActorControlView): ActorControlDecision | null;
}
/** Local admission result; accepted transitions still require an authoritative durable commit. */
export type ActorControlResult = {
  status: "accepted";
  record: ActorControlRecord;
  output: Output | null;
} | {
  status: "duplicate";
  output: Output | null;
} | {
  status: "invalid-input" | "unauthorized" | "conflict" | "revision-conflict" | "stale-lease" | "expired" | "blocked" | "capacity" | "reconcile-required" | "resume-required";
};
type Failure = Exclude<ActorControlResult["status"], "accepted" | "duplicate">;
const own = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const exact = (v: Record<string, unknown>, required: string[], optional: string[] = []) => required.every(k => Object.hasOwn(v, k)) && Object.keys(v).every(k => required.includes(k) || optional.includes(k));
const target = (v: unknown): v is ActorTarget => own(v) && exact(v, ["embodimentId", "contextId"]) && id(v.embodimentId) && id(v.contextId);
const sameTarget = (a: ActorTarget | null, b: ActorTarget | null) => a?.embodimentId === b?.embodimentId && a?.contextId === b?.contextId;
function fail(reason: Failure): never { throw new ControlFailure(reason); }
class ControlFailure extends Error {
  constructor(readonly reason: Failure) { super("Actor control transition rejected."); }
}
function validContinuityReference(v: unknown): v is ActorContinuityReference {
  return own(v) && exact(v, ["reference", "revision", "schemaVersion", "policyVersion", "sourceGeneration", "sourceCursor"])
    && id(v.reference) && id(v.schemaVersion) && id(v.policyVersion) && count(v.revision)
    && count(v.sourceGeneration) && v.sourceGeneration > 0 && count(v.sourceCursor);
}
function action(v: unknown, named = false): v is NamedAction {
  return own(v) && exact(v, ["intent", "target", "phases", "targetRef", ...(named ? ["id"] : [])]) && (!named || id(v.id)) && typeof v.intent === "string" && v.intent.length > 0 && v.intent.length <= 128 && v.intent.trim() === v.intent
    && target(v.target) && Array.isArray(v.phases) && v.phases.length <= 64 && v.phases.every(id) && (v.targetRef === null || id(v.targetRef));
}
function operation(v: unknown): v is ActorControlOperation {
  if (!own(v) || typeof v.kind !== "string")
    return false;
  switch (v.kind) {
    case "command": return exact(v, ["kind", "commandKind", "intent", "target", "phases", "targetRef"]) && ["direct-action", "delegate-goal"].includes(String(v.commandKind)) && action(Object.fromEntries(Object.entries(v).filter(([k]) => k !== "kind" && k !== "commandKind"))) && (v.commandKind === "delegate-goal" ? (v.phases as unknown[]).length === 0 : (v.phases as unknown[]).length > 0);
    case "commands": return exact(v, ["kind", "actions"]) && Array.isArray(v.actions) && v.actions.length > 0 && v.actions.length <= 64 && v.actions.every(a => action(a, true) && a.phases.length > 0) && new Set(v.actions.map(a => a.id)).size === v.actions.length;
    case "activate-goal":
    case "disconnect":
    case "resume":
    case "reserve": return exact(v, ["kind"]);
    case "cancel": return exact(v, ["kind", "sequences", "reasonRef"]) && Array.isArray(v.sequences) && v.sequences.length > 0 && v.sequences.length <= 64 && v.sequences.every(n => count(n) && n > 0) && new Set(v.sequences).size === v.sequences.length && id(v.reasonRef);
    case "continuity": return exact(v, ["kind", "slot", "expected", "next"]) && id(v.slot) && (v.expected === null || validContinuityReference(v.expected)) && validContinuityReference(v.next);
    case "archive": return exact(v, ["kind", "operationIds", "goalSequences", "archiveRef"]) && id(v.archiveRef) && Array.isArray(v.operationIds) && Array.isArray(v.goalSequences) && v.operationIds.length + v.goalSequences.length > 0 && v.operationIds.length <= 64 && v.goalSequences.length <= 64 && v.operationIds.every(n => typeof n === "string" && /^[a-zA-Z0-9:._-]{1,192}$/.test(n)) && v.goalSequences.every(n => count(n) && n > 0) && new Set(v.operationIds).size === v.operationIds.length && new Set(v.goalSequences).size === v.goalSequences.length;
    case "plan": return exact(v, ["kind", "goalSequence", "actions"]) && count(v.goalSequence) && v.goalSequence > 0 && Array.isArray(v.actions) && v.actions.length > 0 && v.actions.length <= 64 && v.actions.every(a => action(a, true) && a.phases.length > 0);
    case "reassess-goal": return exact(v, ["kind", "goalSequence"]) && count(v.goalSequence) && v.goalSequence > 0;
    case "goal-done": return exact(v, ["kind", "goalSequence", "outcomeRef"]) && count(v.goalSequence) && v.goalSequence > 0 && id(v.outcomeRef);
    case "grant": return exact(v, ["kind", "grantId", "providerId", "scopeRefs"], ["takeover"]) && id(v.grantId) && id(v.providerId) && Array.isArray(v.scopeRefs) && v.scopeRefs.length > 0 && v.scopeRefs.length <= 64 && v.scopeRefs.every(id) && (v.takeover === undefined || typeof v.takeover === "boolean");
    case "revoke": return exact(v, ["kind", "grantId"]) && id(v.grantId);
    case "takeover": return exact(v, ["kind", "providerId"]) && id(v.providerId);
    case "return-player": return exact(v, ["kind", "providerId", "target"], ["command"]) && id(v.providerId) && target(v.target) && (v.command === undefined || action(v.command, true) && v.command.phases.length > 0);
    case "retire-player": return exact(v, ["kind", "npcProviderId", "nextActorId", "nextWorldId", "expectedRosterRevision", "selectionRef", "confirmationRef"])
      && [v.npcProviderId, v.nextActorId, v.nextWorldId, v.selectionRef, v.confirmationRef].every(id) && count(v.expectedRosterRevision);
    case "absence-upgrade": return exact(v, ["kind", "grantId", "ruleRef"]) && id(v.grantId) && id(v.ruleRef);
    case "focus": return exact(v, ["kind", "target"]) && (v.target === null || target(v.target));
    case "receipt": return exact(v, ["kind", "operationId", "worldRevision", "phase", "occurredAt", "outcomeRef"]) && typeof v.operationId === "string" && /^[a-zA-Z0-9:._-]{1,192}$/.test(v.operationId) && count(v.worldRevision) && ["started", "completed", "failed", "not-started", "uncertain"].includes(String(v.phase)) && count(v.occurredAt) && id(v.outcomeRef);
    default: return false;
  }
}
function parse(raw: unknown): ActorControlInput {
  const v = copy(raw);
  if (!own(v) || !exact(v, ["type", "version", "id", "actorId", "worldId", "expectedRevision", "at", "lease", "operation"]) || v.type !== "actorControlInput" || !["1.0.0", "1.1.0", "1.2.0"].includes(String(v.version)) || !id(v.id) || !id(v.actorId) || !id(v.worldId) || !count(v.expectedRevision) || !count(v.at) || !operation(v.operation) || v.version === "1.0.0" && v.operation.kind === "commands" || v.operation.kind === "retire-player" && v.version !== "1.2.0")
    fail("invalid-input");
  const lease = v.lease;
  if (lease !== null && (!own(lease) || !exact(lease, ["authorityEpoch", "focusEpoch", "taskGeneration", "consentEpoch", "expiresAt"]) || !Object.values(lease).every(count)))
    fail("invalid-input");
  return v as unknown as ActorControlInput;
}
function validRetirementProof(value: unknown): value is ActorRetirementProof {
  return own(value) && exact(value, ["oldActorId", "oldWorldId", "oldPlayerProviderId", "nextActorId", "nextWorldId", "npcProviderId", "expectedRosterRevision", "selectionRef", "confirmationRef"])
    && [value.oldActorId, value.oldWorldId, value.oldPlayerProviderId, value.nextActorId, value.nextWorldId, value.npcProviderId, value.selectionRef, value.confirmationRef].every(id)
    && count(value.expectedRosterRevision) && value.oldActorId !== value.nextActorId && value.oldPlayerProviderId !== value.npcProviderId;
}
function matchesRetirementInput(proof: ActorRetirementProof, input: ActorControlInput): boolean {
  const op = input.operation;
  return op.kind === "retire-player" && proof.oldActorId === input.actorId && proof.oldWorldId === input.worldId
    && proof.nextActorId === op.nextActorId && proof.nextWorldId === op.nextWorldId && proof.npcProviderId === op.npcProviderId
    && proof.expectedRosterRevision === op.expectedRosterRevision && proof.selectionRef === op.selectionRef && proof.confirmationRef === op.confirmationRef;
}
function decision(value: unknown, input: ActorControlInput, policyVersion: string): value is ActorControlDecision {
  const op = input.operation, retirement = op.kind === "retire-player";
  if (!(plainJson(value) && own(value) && exact(value, ["allowed", "actorId", "worldId", "requestId", "policyVersion", "providerId", "decisionProviderId", "source", "origin", "reference", ...(retirement ? ["retirementProof"] : [])]) && value.allowed === true && value.actorId === input.actorId && value.worldId === input.worldId && value.requestId === input.id && value.policyVersion === policyVersion && id(value.providerId) && id(value.decisionProviderId) && id(value.reference) && (value.source === "player" ? ["direct-player", "approved-proposal"].includes(String(value.origin)) : value.source === "delegated" ? value.origin === "delegated-ai" : value.origin === value.source) && ["player", "npc", "script", "world", "delegated"].includes(String(value.source))))
    return false;
  if (!retirement)
    return true;
  const proof = value.retirementProof;
  return value.source === "player" && value.origin === "direct-player" && validRetirementProof(proof)
    && proof.oldPlayerProviderId === value.providerId && matchesRetirementInput(proof, input);
}
function view(s: ActorControlSnapshot): ActorControlView {
  return { actorId: s.actor.actorId, worldId: s.actor.worldId, providerId: s.actor.authority.providerId, providerKind: s.actor.authority.kind, authorityEpoch: s.actor.authority.epoch, focusEpoch: s.actor.focusEpoch, revision: s.actor.revision, focus: s.actor.focus && { ...s.actor.focus }, mode: s.mode, consentEpoch: s.consentEpoch, taskGeneration: s.taskGeneration, activeGoal: s.activeGoal };
}
function hydrate(options: ActorControlOptions, s: ActorControlSnapshot): Foundation {
  return createActorFoundation({ ...options.actor, authority: s.actor.authority, initialFocus: s.actor.focus, revisionRequired: true }, { revision: s.actor.revision, focusEpoch: s.actor.focusEpoch, focus: s.actor.focus, seenCommandIds: s.actor.seenCommandIds, pending: s.actor.pending });
}
function initial(options: ActorControlOptions): ActorControlSnapshot {
  if (!id(options.policyVersion) || !id(options.completionProviderId) || [options.maxReceipts ?? 64, options.maxOperations ?? 128, options.maxGoals ?? 128, options.replayPageSize ?? 256, options.maxContinuityRefs ?? 16].some(n => !Number.isSafeInteger(n) || n < 1 || n > 4096))
    throw new TypeError("invalid-actor-control-options");
  const actor = createActorFoundation({ ...options.actor, revisionRequired: true }).snapshot();
  return { type: "actorControlSnapshot", version: CONTROL_VERSION, policyVersion: options.policyVersion, policyBinding: policyBinding(options), actor, at: 0, mode: actor.authority.kind === "player" ? "player" : "autonomous", playerAssociated: actor.authority.kind === "player", consentEpoch: 0, taskGeneration: 0, consent: null, activeGoal: null, goals: {}, work: {}, operations: {}, disconnect: null, receipts: [], archiveRef: null, continuity: {} };
}
const live = (s: ActorControlSnapshot) => s.mode === "player" || s.mode === "autonomous" || s.mode === "retired-npc" || (s.mode === "temporary-npc" || s.mode === "full-npc") && !!s.consent?.active;
function advance(value: number) {
  if (!count(value + 1))
    fail("capacity");
  return value + 1;
}
function cancelGoal(s: ActorControlSnapshot) {
  if (s.activeGoal !== null) {
    const g = s.goals[String(s.activeGoal)]!;
    g.status = "cancelled";
    s.activeGoal = null;
    s.taskGeneration = advance(s.taskGeneration);
  }
}
function reassess(s: ActorControlSnapshot) {
  s.taskGeneration = advance(s.taskGeneration);
  if (s.activeGoal !== null)
    s.goals[String(s.activeGoal)]!.status = "needs-reassessment";
}
function transfer(actor: Foundation, providerId: string, kind: ProviderKind, focus: ActorTarget | null) {
  const v = actor.view(), result = actor.transferAuthority({ expectedRevision: v.revision, expectedAuthorityEpoch: v.authorityEpoch, expectedFocusEpoch: v.focusEpoch, providerId, kind, target: focus });
  if (result.status !== "changed")
    fail(result.status === "sequence-exhausted" ? "capacity" : "blocked");
}
function checkLease(s: ActorControlSnapshot, input: ActorControlInput) {
  const l = input.lease;
  if (!l || l.authorityEpoch !== s.actor.authority.epoch || l.focusEpoch !== s.actor.focusEpoch || l.taskGeneration !== s.taskGeneration || l.consentEpoch !== s.consentEpoch)
    fail("stale-lease");
  if (l.expiresAt < input.at)
    fail("expired");
}
function permittedSource(s: ActorControlSnapshot, d: ActorControlDecision) { return d.providerId === s.actor.authority.providerId && d.source === s.actor.authority.kind; }
function touch(actor: Foundation) {
  if (actor.touch(actor.view().revision).status !== "changed")
    fail("capacity");
}
function retire(actor: Foundation, sequence: number) {
  const result = actor.retire(sequence, actor.view().revision);
  if (result.status !== "settled")
    fail(result.status === "sequence-exhausted" ? "capacity" : "blocked");
}
function retireWork(s: ActorControlSnapshot, actor: Foundation, w: Work) {
  retire(actor, w.sequence);
  delete s.work[String(w.sequence)];
  if (s.disconnect?.commandSequence === w.sequence) {
    s.disconnect.commandSequence = null;
    if (s.mode === "completion-only")
      s.mode = "disconnected";
  }
}
function addAction(s: ActorControlSnapshot, actor: Foundation, a: NamedAction, commandKind: "direct-action" | "delegate-goal", source: Source, goalSequence: number | null, sourceRef: string, origin: Origin, decisionProviderId: string) {
  const v = actor.view(), result = actor.submit({ type: "actorCommand", version: "1.0.0", commandId: a.id, actorId: v.actorId, providerId: v.providerId, authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, expectedRevision: v.revision, ...a.target, kind: commandKind, intent: a.intent });
  if (result.status !== "accepted")
    fail(result.status === "queue-full" ? "capacity" : "blocked");
  s.work[String(result.sequence)] = { intent: a.intent, target: { ...a.target }, phases: [...a.phases], targetRef: a.targetRef, sequence: result.sequence, commandId: a.id, commandKind, goalSequence, step: 0, cancelRef: null, begunAt: null, operationId: null, source, sourceRef, originProviderId: v.providerId, origin, decisionProviderId };
}
function transition(options: ActorControlOptions, s: ActorControlSnapshot, input: ActorControlInput, d: ActorControlDecision): {
  output: Output | null;
  duplicate: boolean;
} {
  const actor = hydrate(options, s), op = input.operation;
  let output: Output | null = null, duplicate = false;
  const requireSource = (...sources: Source[]) => {
    if (!sources.includes(d.source))
      fail("unauthorized");
  };
  const finishTransfer = (providerId: string, kind: ProviderKind, focus: ActorTarget | null) => { transfer(actor, providerId, kind, focus); reassess(s); };
  switch (op.kind) {
    case "commands": {
      checkLease(s, input);
      if (!live(s) || !permittedSource(s, d))
        fail("unauthorized");
      if (d.source === "player")
        cancelGoal(s);
      for (const a of op.actions)
        addAction(s, actor, a, "direct-action", d.source, null, d.reference, d.origin, d.decisionProviderId);
      break;
    }
    case "command": {
      checkLease(s, input);
      if (!live(s) || !permittedSource(s, d))
        fail("unauthorized");
      if (d.source === "player")
        cancelGoal(s);
      addAction(s, actor, { ...op, id: input.id }, op.commandKind, d.source, null, d.reference, d.origin, d.decisionProviderId);
      break;
    }
    case "cancel": {
      requireSource("world", "player", "npc", "script");
      if (d.source !== "world") {
        checkLease(s, input);
        if (!live(s) || !permittedSource(s, d))
          fail("unauthorized");
      }
      for (const sequence of op.sequences) {
        const w = s.work[String(sequence)], goal = s.goals[String(sequence)];
        if (!w && !goal)
          fail("blocked");
        if (w)
          w.cancelRef = op.reasonRef;
        if (goal && !["cancelled", "completed"].includes(goal.status)) {
          goal.status = "cancelled";
          if (s.activeGoal === sequence)
            s.activeGoal = null;
        }
      }
      reassess(s);
      touch(actor);
      break;
    }
    case "continuity": {
      requireSource("world");
      const current = Object.hasOwn(s.continuity, op.slot) ? s.continuity[op.slot]! : null;
      if (canonical(current) !== canonical(op.expected)) fail("revision-conflict");
      if (current) {
        if (op.next.sourceGeneration < current.sourceGeneration || op.next.sourceGeneration === current.sourceGeneration
          && (op.next.revision <= current.revision || op.next.sourceCursor < current.sourceCursor)) fail("stale-lease");
        if (op.next.reference === current.reference) fail("invalid-input");
      } else if (Object.keys(s.continuity).length >= (options.maxContinuityRefs ?? 16)) fail("capacity");
      s.continuity[op.slot] = copy(op.next);touch(actor);break;
    }
    case "archive": {
      requireSource("world");
      // The host proves durable journal retention before authorizing this bounded cache compaction.
      for (const key of op.operationIds) {
        const issued = Object.hasOwn(s.operations, key) ? s.operations[key] : undefined;
        if (!issued || !["completed", "failed"].includes(issued.state) && !(issued.state === "not-started" && !s.work[String(issued.commandSequence)]) || Object.values(s.work).some(w => w.operationId === key))
          fail("blocked");
        delete s.operations[key];
      }
      for (const sequence of op.goalSequences) {
        const goal = s.goals[String(sequence)];
        if (!goal || !["completed", "cancelled"].includes(goal.status) || s.activeGoal === sequence
          || Object.values(s.work).some(w => w.goalSequence === sequence) || Object.values(s.operations).some(o => o.goalSequence === sequence))
          fail("blocked");
        delete s.goals[String(sequence)];
      }
      s.archiveRef = op.archiveRef;
      touch(actor);
      break;
    }
    case "activate-goal": {
      checkLease(s, input);
      if (!live(s) || !permittedSource(s, d))
        fail("unauthorized");
      const head = s.actor.pending[0], w = head && s.work[String(head.sequence)];
      if (!head || !w || w.commandKind !== "delegate-goal" || w.cancelRef !== null)
        fail("blocked");
      if (Object.keys(s.goals).length >= (options.maxGoals ?? 128))
        fail("capacity");
      cancelGoal(s);
      s.taskGeneration = advance(s.taskGeneration);
      s.activeGoal = head.sequence;
      s.goals[String(head.sequence)] = { sequence: head.sequence, intent: w.intent, target: w.target, status: "active", generation: s.taskGeneration, source: w.source, origin: w.origin, sourceRef: w.sourceRef, decisionProviderId: w.decisionProviderId };
      retire(actor, head.sequence);
      delete s.work[String(head.sequence)];
      output = { goalSequence: head.sequence };
      break;
    }
    case "plan": {
      checkLease(s, input);
      requireSource("delegated", "npc", "script");
      const goal = s.goals[String(op.goalSequence)];
      if (!live(s) || s.activeGoal !== op.goalSequence || !goal || goal.status !== "active" || goal.generation !== s.taskGeneration || d.providerId !== s.actor.authority.providerId)
        fail("blocked");
      for (const a of op.actions)
        addAction(s, actor, a, "direct-action", d.source, op.goalSequence, d.reference, d.origin, d.decisionProviderId);
      break;
    }
    case "reassess-goal": {
      checkLease(s, input);
      requireSource("world", "player", "npc", "script");
      if (s.mode === "retired-npc" && d.source === "player")
        fail("unauthorized");
      const g = s.goals[String(op.goalSequence)];
      if (!live(s) || s.activeGoal !== op.goalSequence || !g || g.status !== "needs-reassessment")
        fail("blocked");
      g.status = "active";
      g.generation = s.taskGeneration;
      touch(actor);
      break;
    }
    case "goal-done": {
      requireSource("world");
      const goal = s.goals[String(op.goalSequence)];
      if (!goal || goal.status === "cancelled" || goal.status === "completed")
        fail("blocked");
      goal.status = "completed";
      if (s.activeGoal === op.goalSequence)
        s.activeGoal = null;
      s.taskGeneration = advance(s.taskGeneration);
      touch(actor);
      break;
    }
    case "grant": {
      requireSource("player");
      if (!s.playerAssociated || s.consent?.id === op.grantId || !op.takeover && ["temporary-npc", "full-npc"].includes(s.mode) && s.actor.authority.providerId !== op.providerId)
        fail("blocked");
      s.consentEpoch = advance(s.consentEpoch);
      s.consent = { id: op.grantId, providerId: op.providerId, scopeRefs: [...new Set(op.scopeRefs)].sort(), active: true, sourceRef: d.reference, playerProviderId: d.providerId, decisionProviderId: d.decisionProviderId, origin: d.origin, grantedAt: input.at };
      if (op.takeover) {
        finishTransfer(op.providerId, "npc", null);
        s.mode = "temporary-npc";
        s.disconnect = null;
      }
      else
        touch(actor);
      break;
    }
    case "revoke": {
      requireSource("player");
      if (!s.consent || s.consent.id !== op.grantId || !s.consent.active)
        fail("blocked");
      s.consent.active = false;
      s.consentEpoch = advance(s.consentEpoch);
      finishTransfer(s.actor.authority.providerId, s.actor.authority.kind, s.actor.focus);
      if (s.mode === "temporary-npc" || s.mode === "full-npc")
        s.mode = "suspended";
      break;
    }
    case "takeover": {
      requireSource("player", "world");
      if (s.mode === "retired-npc" && (d.source !== "world" || op.providerId === s.retirement?.oldPlayerProviderId))
        fail("unauthorized");
      if (s.playerAssociated && (!s.consent?.active || s.consent.providerId !== op.providerId))
        fail("unauthorized");
      finishTransfer(op.providerId, "npc", null);
      if (s.mode !== "retired-npc")
        s.mode = s.playerAssociated ? "temporary-npc" : "autonomous";
      s.disconnect = null;
      break;
    }
    case "return-player": {
      requireSource("player", "world");
      if (s.mode === "retired-npc")
        fail("unauthorized");
      if (op.command && d.source !== "player")
        fail("unauthorized");
      if (d.source === "player" && d.providerId !== op.providerId)
        fail("unauthorized");
      finishTransfer(op.providerId, "player", op.target);
      s.mode = "player";
      s.playerAssociated = true;
      s.disconnect = null;
      if (op.command) {
        cancelGoal(s);
        addAction(s, actor, op.command, "direct-action", "player", null, d.reference, d.origin, d.decisionProviderId);
      }
      break;
    }
    case "retire-player": {
      checkLease(s, input);
      requireSource("player");
      if (d.origin !== "direct-player" || !permittedSource(s, d) || !d.retirementProof)
        fail("unauthorized");
      if (s.mode !== "player" || !s.playerAssociated || s.actor.focus === null)
        fail("blocked");
      if (Object.values(s.operations).some(op => ["reserved", "started", "uncertain"].includes(op.state)))
        fail("reconcile-required");
      // Retirement never dispatches or silently discards previously accepted work.
      // The host must cancel/drain the queue and reconcile prior effects first.
      // Valid snapshots and goal transitions maintain exactly one unsettled
      // goal iff activeGoal is non-null; settled historical goals remain.
      if (s.actor.pending.length !== 0 || Object.keys(s.work).length !== 0 || s.activeGoal !== null)
        fail("blocked");
      s.consentEpoch = advance(s.consentEpoch);
      if (s.consent)
        s.consent.active = false;
      finishTransfer(op.npcProviderId, "npc", null);
      s.playerAssociated = false;
      s.mode = "retired-npc";
      s.retirement = copy(d.retirementProof);
      s.disconnect = null;
      break;
    }
    case "absence-upgrade": {
      requireSource("world");
      if (!s.consent?.active || s.consent.id !== op.grantId)
        fail("unauthorized");
      if (s.mode === "full-npc") {
        duplicate = true;
        break;
      }
      if (s.mode !== "temporary-npc")
        fail("blocked");
      finishTransfer(s.actor.authority.providerId, "npc", null);
      s.mode = "full-npc";
      break;
    }
    case "focus": {
      checkLease(s, input);
      if (s.mode !== "player" || !permittedSource(s, d))
        fail("unauthorized");
      const result = actor.moveFocus(actor.view().focusEpoch, op.target);
      if (result.status !== "changed")
        fail("blocked");
      if (actor.view().revision === s.actor.revision)
        touch(actor);
      reassess(s);
      break;
    }
    case "disconnect": {
      requireSource("world");
      if (!s.playerAssociated)
        fail("blocked");
      if (s.disconnect) {
        duplicate = true;
        break;
      }
      const head = s.actor.pending[0], w = head && s.work[String(head.sequence)];
      const eligible = !!w && w.commandKind === "direct-action" && w.begunAt !== null && w.begunAt <= input.at;
      s.disconnect = { at: input.at, commandSequence: eligible ? head!.sequence : null };
      finishTransfer(eligible ? options.completionProviderId : s.actor.authority.providerId, eligible ? "npc" : s.actor.authority.kind, eligible ? null : s.actor.focus);
      s.mode = eligible ? "completion-only" : "disconnected";
      break;
    }
    case "resume": {
      requireSource("world", "player");
      if (s.mode === "retired-npc" && d.source !== "world")
        fail("unauthorized");
      finishTransfer(s.actor.authority.providerId, s.actor.authority.kind, s.actor.focus);
      break;
    }
    case "reserve": {
      checkLease(s, input);
      if (!live(s) && s.mode !== "completion-only")
        fail("unauthorized");
      if (!permittedSource(s, d))
        fail("unauthorized");
      const head = s.actor.pending[0], w = head && s.work[String(head.sequence)];
      if (!head || !w)
        fail("blocked");
      if (s.mode === "completion-only" && s.disconnect?.commandSequence !== head.sequence)
        fail("unauthorized");
      const goal = w.goalSequence === null ? null : s.goals[String(w.goalSequence)];
      if (w.cancelRef !== null || goal?.status === "cancelled" || goal?.status === "completed") {
        if (w.operationId && !["completed", "failed", "not-started"].includes(s.operations[w.operationId]!.state))
          fail("reconcile-required");
        retireWork(s, actor, w);
        break;
      }
      if (w.commandKind !== "direct-action")
        fail("blocked");
      if (goal && goal.status !== "active" && s.mode !== "completion-only")
        fail("blocked");
      if (s.actor.authority.kind === "player" && !sameTarget(w.target, s.actor.focus))
        fail("blocked");
      const operationId = operationKey(s.actor.worldId, s.actor.actorId, head.sequence, w.step);
      const existing = s.operations[operationId];
      if (existing && existing.state !== "not-started")
        fail("reconcile-required");
      if (!existing && Object.keys(s.operations).length >= (options.maxOperations ?? 128))
        fail("capacity");
      s.operations[operationId] = { id: operationId, commandSequence: head.sequence, step: w.step, phaseRef: w.phases[w.step]!, targetRef: w.targetRef, lease: { ...input.lease! }, state: "reserved", issuedAt: existing?.issuedAt ?? input.at, startedAt: existing?.startedAt ?? null, worldRevision: existing?.worldRevision ?? -1, occurredAt: existing?.occurredAt ?? null, outcomeRef: existing?.outcomeRef ?? null, receiptPhase: existing?.receiptPhase ?? null, source: w.source, origin: w.origin, decisionProviderId: w.decisionProviderId, sourceRef: w.sourceRef, originProviderId: w.originProviderId, goalSequence: w.goalSequence };
      w.operationId = operationId;
      touch(actor);
      output = { operationId, commandSequence: head.sequence, phaseRef: w.phases[w.step]!, targetRef: w.targetRef };
      break;
    }
    case "receipt": {
      requireSource("world");
      const issued = Object.hasOwn(s.operations, op.operationId) ? s.operations[op.operationId] : undefined;
      if (!issued)
        fail("reconcile-required");
      if (op.occurredAt < issued.issuedAt || op.occurredAt > input.at)
        fail("invalid-input");
      if (op.worldRevision <= issued.worldRevision) {
        if (op.worldRevision === issued.worldRevision && op.phase === issued.receiptPhase && op.outcomeRef === issued.outcomeRef && op.occurredAt === issued.occurredAt) {
          duplicate = true;
          break;
        }
        fail("conflict");
      }
      if (["completed", "failed"].includes(issued.state))
        fail("conflict");
      const w = s.work[String(issued.commandSequence)];
      if (!w || w.operationId !== issued.id)
        fail("reconcile-required");
      if (op.phase === "not-started" && issued.startedAt !== null)
        fail("conflict");
      output = { operationId: issued.id, commandSequence: issued.commandSequence, phaseRef: issued.phaseRef, targetRef: issued.targetRef, source: issued.source, origin: issued.origin, decisionProviderId: issued.decisionProviderId, sourceRef: issued.sourceRef, originProviderId: issued.originProviderId, ...(issued.goalSequence === null ? {} : { goalSequence: issued.goalSequence }) };
      issued.state = op.phase;
      issued.receiptPhase = op.phase;
      issued.worldRevision = op.worldRevision;
      issued.occurredAt = op.occurredAt;
      issued.outcomeRef = op.outcomeRef;
      if (op.phase === "started" || op.phase === "completed") {
        issued.startedAt = issued.startedAt === null ? op.occurredAt : Math.min(issued.startedAt, op.occurredAt);
        w.begunAt = w.begunAt === null ? op.occurredAt : Math.min(w.begunAt, op.occurredAt);
        if (s.mode === "disconnected" && s.disconnect && w.begunAt <= s.disconnect.at && s.actor.pending[0]?.sequence === w.sequence) {
          s.disconnect.commandSequence = w.sequence;
          transfer(actor, options.completionProviderId, "npc", null);
          s.mode = "completion-only";
        }
      }
      if (op.phase === "started") {
        if (actor.view().revision === s.actor.revision)
          touch(actor);
      }
      else if (op.phase === "completed") {
        w.step++;
        w.operationId = null;
        if (w.step >= w.phases.length) {
          retireWork(s, actor, w);
        }
        else
          touch(actor);
      }
      else if (op.phase === "failed") {
        retireWork(s, actor, w);
      }
      else {
        if (op.phase === "not-started")
          w.operationId = null;
        touch(actor);
      }
      break;
    }
  }
  if (!duplicate) {
    s.actor = actor.snapshot();
    s.at = input.at;
  }
  return { output, duplicate };
}
/**
* Logical actor transitions only. The host must authenticate decisions and persist
* returned records/checkpoints with world admission; this object executes no effects.
*/
export function createActorControl(options: ActorControlOptions, ports: Ports = {}) {
  const config = copy(options);
  let state = initial(config), needsResume = false, applying = false;
  function apply(raw: unknown): ActorControlResult {
    if (applying)
      return { status: "revision-conflict" };
    applying = true;
    try {
      const input = parse(raw);
      if (input.actorId !== state.actor.actorId || input.worldId !== state.actor.worldId)
        return { status: "unauthorized" };
      const fingerprint = canonical(input), receipt = state.receipts.find(r => r.id === input.id);
      if (receipt)
        return receipt.fingerprint === fingerprint ? { status: "duplicate", output: copy(receipt.output) } : { status: "conflict" };
      if (input.expectedRevision !== state.actor.revision)
        return { status: "revision-conflict" };
      if (needsResume && input.operation.kind !== "resume" && input.operation.kind !== "receipt")
        return { status: "resume-required" };
      if (input.at < state.at)
        return { status: "invalid-input" };
      if (["command", "commands", "activate-goal", "plan", "reassess-goal", "focus", "reserve", "retire-player"].includes(input.operation.kind))
        checkLease(state, input);
      let approved: unknown;
      try {
        approved = ports.authorize?.(copy(input), view(state));
      }
      catch {
        return { status: "unauthorized" };
      }
      if (!decision(approved, input, config.policyVersion))
        return { status: "unauthorized" };
      const next = copy(state), result = transition(config, next, input, approved);
      if (result.duplicate)
        return { status: "duplicate", output: result.output };
      const record: ActorControlRecord = { type: "actorControlRecord", version: CONTROL_VERSION, policyVersion: config.policyVersion, policyBinding: policyBinding(config), continuityRef: config.actor.continuityRef, beforeRevision: state.actor.revision, afterRevision: next.actor.revision, input, decision: copy(approved) };
      next.receipts.push({ id: input.id, fingerprint, beforeRevision: record.beforeRevision, afterRevision: record.afterRevision, output: result.output });
      while (next.receipts.length > (config.maxReceipts ?? 64))
        next.receipts.shift();
      let committed: ActorControlSnapshot, response: ActorControlResult;
      try {
        committed = copy(next);
        response = { status: "accepted", record: copy(record), output: copy(result.output) };
      }
      catch (error) {
        if (error instanceof RangeError)
          fail("capacity");
        throw error;
      }
      state = committed;
      if (input.operation.kind === "resume")
        needsResume = false;
      return response;
    }
    catch (error) {
      return { status: error instanceof ControlFailure ? error.reason : "invalid-input" };
    }
    finally {
      applying = false;
    }
  }
  return {
    apply, view: () => view(state), snapshot: () => copy(state),
    /** Internal hydration is validated separately and never treated as live permission. */
    load(snapshot: unknown) {
      if (applying)
        throw new TypeError("reentrant-actor-control");
      state = validateSnapshot(config, snapshot);
      needsResume = true;
    },
  };
}
function invalidSnapshot(): never { throw new TypeError("invalid-actor-control-snapshot"); }
function policyBinding(options: ActorControlOptions): string {
  // An exact non-secret descriptor, not a security token or a custom hash.
  return canonical({ controlVersion: CONTROL_VERSION, policyVersion: options.policyVersion, completionProviderId: options.completionProviderId,
    maxReceipts: options.maxReceipts ?? 64, maxOperations: options.maxOperations ?? 128,
    maxGoals: options.maxGoals ?? 128, replayPageSize: options.replayPageSize ?? 256, maxContinuityRefs: options.maxContinuityRefs ?? 16 });
}
function validProvenance(value: {
  source: Source;
  origin: Origin;
  sourceRef: string;
  decisionProviderId: string;
}): boolean {
  return id(value.sourceRef) && id(value.decisionProviderId)
    && (value.source === "player" ? ["direct-player", "approved-proposal"].includes(value.origin)
      : value.source === "delegated" ? value.origin === "delegated-ai"
        : ["npc", "script", "world"].includes(value.source) && value.origin === value.source);
}
function validLease(value: unknown): value is ActorControlLease {
  return own(value) && exact(value, ["authorityEpoch", "focusEpoch", "taskGeneration", "consentEpoch", "expiresAt"])
    && Object.values(value).every(count);
}
function validateSnapshot(options: ActorControlOptions, raw: unknown): ActorControlSnapshot {
  try {
    const baseline = initial(options), value = copy(raw);
    if (!own(value) || !exact(value, [...Object.keys(baseline), ...(value.mode === "retired-npc" ? ["retirement"] : [])]) || value.type !== baseline.type
      || value.version !== baseline.version || value.policyVersion !== options.policyVersion
      || value.policyBinding !== baseline.policyBinding)
      invalidSnapshot();
    const s = value as unknown as ActorControlSnapshot;
    s.actor = parseActorCheckpoint({ ...options.actor, revisionRequired: true }, s.actor);
    if (!own(s.continuity) || Object.keys(s.continuity).length > (options.maxContinuityRefs ?? 16) || !Object.entries(s.continuity).every(([key, value]) => id(key) && validContinuityReference(value))) invalidSnapshot();
    if (s.archiveRef !== null && !id(s.archiveRef))
      invalidSnapshot();
    if (!count(s.at) || !count(s.consentEpoch) || !count(s.taskGeneration) || typeof s.playerAssociated !== "boolean"
      || !["player", "autonomous", "temporary-npc", "full-npc", "completion-only", "disconnected", "suspended", "retired-npc"].includes(s.mode)
      || !Array.isArray(s.receipts) || s.receipts.length > (options.maxReceipts ?? 64)
      || !own(s.goals) || Object.keys(s.goals).length > (options.maxGoals ?? 128)
      || !own(s.work) || !own(s.operations) || Object.keys(s.operations).length > (options.maxOperations ?? 128))
      invalidSnapshot();
    const bound = (t: unknown): t is ActorTarget => target(t) && options.actor.bindings.some(b => sameTarget(b, t));
    if (s.consent !== null && (!own(s.consent) || !exact(s.consent, ["id", "providerId", "scopeRefs", "active", "sourceRef", "playerProviderId", "decisionProviderId", "origin", "grantedAt"])
      || !id(s.consent.id) || !id(s.consent.providerId) || typeof s.consent.active !== "boolean" || s.consentEpoch < 1
      || !Array.isArray(s.consent.scopeRefs) || s.consent.scopeRefs.length < 1 || s.consent.scopeRefs.length > 64
      || !s.consent.scopeRefs.every(id) || canonical([...new Set(s.consent.scopeRefs)].sort()) !== canonical(s.consent.scopeRefs)
      || !id(s.consent.playerProviderId) || !count(s.consent.grantedAt) || s.consent.grantedAt > s.at
      || !validProvenance({ source: "player", origin: s.consent.origin, sourceRef: s.consent.sourceRef, decisionProviderId: s.consent.decisionProviderId })
      || !s.playerAssociated && s.mode !== "retired-npc"))
      invalidSnapshot();
    if (s.consent === null && s.consentEpoch !== 0 && s.mode !== "retired-npc")
      invalidSnapshot();
    if (s.mode === "player" && (!s.playerAssociated || s.actor.authority.kind !== "player")
      || s.mode === "autonomous" && (s.playerAssociated || s.actor.authority.kind === "player")
      || ["temporary-npc", "full-npc"].includes(s.mode) && (!s.playerAssociated || s.actor.authority.kind !== "npc"
        || !s.consent?.active || s.consent.providerId !== s.actor.authority.providerId)
      || ["completion-only", "disconnected", "suspended"].includes(s.mode) && !s.playerAssociated)
      invalidSnapshot();
    if (s.mode === "retired-npc" && (!validRetirementProof(s.retirement) || s.retirement.oldActorId !== s.actor.actorId
      || s.retirement.oldWorldId !== s.actor.worldId || s.retirement.oldPlayerProviderId === s.actor.authority.providerId
      || s.playerAssociated || s.actor.authority.kind !== "npc" || s.actor.focus !== null || s.consent?.active
      || s.consentEpoch < 1 || s.taskGeneration < 1))
      invalidSnapshot();
    if (s.disconnect !== null && (!own(s.disconnect) || !exact(s.disconnect, ["at", "commandSequence"])
      || !count(s.disconnect.at) || s.disconnect.at > s.at
      || s.disconnect.commandSequence !== null && (!count(s.disconnect.commandSequence) || s.disconnect.commandSequence < 1)))
      invalidSnapshot();
    if (["player", "autonomous", "temporary-npc", "full-npc", "retired-npc"].includes(s.mode) && s.disconnect !== null
      || ["completion-only", "disconnected"].includes(s.mode) && s.disconnect === null)
      invalidSnapshot();
    for (const [key, g] of Object.entries(s.goals)) {
      if (!own(g) || !exact(g, ["sequence", "intent", "target", "status", "generation", "source", "origin", "sourceRef", "decisionProviderId"])
        || !count(g.sequence) || g.sequence < 1 || String(g.sequence) !== key || g.sequence > s.actor.revision
        || !action({ intent: g.intent, target: g.target, phases: [], targetRef: null }) || !bound(g.target)
        || !["active", "needs-reassessment", "cancelled", "completed"].includes(g.status)
        || !count(g.generation) || g.generation > s.taskGeneration || !validProvenance(g)
        || (["active", "needs-reassessment"].includes(g.status) !== (s.activeGoal === g.sequence))
        || s.mode === "retired-npc" && ["active", "needs-reassessment"].includes(g.status) && g.source === "player")
        invalidSnapshot();
    }
    if (s.activeGoal !== null && (!count(s.activeGoal) || !Object.hasOwn(s.goals, String(s.activeGoal))))
      invalidSnapshot();
    if (s.activeGoal !== null && s.goals[String(s.activeGoal)]!.status === "active"
      && s.goals[String(s.activeGoal)]!.generation !== s.taskGeneration)
      invalidSnapshot();
    if (Object.keys(s.work).length !== s.actor.pending.length)
      invalidSnapshot();
    for (const entry of s.actor.pending) {
      const w = Object.hasOwn(s.work, String(entry.sequence)) ? s.work[String(entry.sequence)] : undefined;
      if (!w || !own(w) || !exact(w, ["intent", "target", "phases", "targetRef", "sequence", "commandId", "commandKind", "goalSequence", "step", "cancelRef", "begunAt", "operationId", "source", "sourceRef", "originProviderId", "origin", "decisionProviderId"])
        || w.sequence !== entry.sequence || w.commandId !== entry.command.commandId || w.intent !== entry.command.intent
        || w.commandKind !== entry.command.kind || !sameTarget(w.target, entry.command)
        || !action({ intent: w.intent, target: w.target, phases: w.phases, targetRef: w.targetRef }) || !bound(w.target)
        || w.originProviderId !== entry.command.providerId || !validProvenance(w)
        || s.mode === "retired-npc" && w.source === "player"
        || w.cancelRef !== null && !id(w.cancelRef)
        || !count(w.step) || (w.commandKind === "delegate-goal" ? w.phases.length !== 0 || w.step !== 0 || w.operationId !== null || w.begunAt !== null || w.goalSequence !== null : w.step >= w.phases.length)
        || w.begunAt !== null && (!count(w.begunAt) || w.begunAt > s.at)
        || w.goalSequence !== null && (!count(w.goalSequence) || !Object.hasOwn(s.goals, String(w.goalSequence)))
        || w.operationId !== null && (typeof w.operationId !== "string" || !Object.hasOwn(s.operations, w.operationId)))
        invalidSnapshot();
    }
    const terminal = ["completed", "failed"];
    for (const [key, issued] of Object.entries(s.operations)) {
      if (!own(issued) || !exact(issued, ["id", "commandSequence", "step", "phaseRef", "targetRef", "lease", "state", "issuedAt", "startedAt", "receiptPhase", "source", "origin", "decisionProviderId", "sourceRef", "originProviderId", "goalSequence", "worldRevision", "occurredAt", "outcomeRef"])
        || !count(issued.commandSequence) || issued.commandSequence < 1 || issued.commandSequence > s.actor.revision
        || !count(issued.step) || issued.step >= 64 || issued.id !== key || key !== operationKey(s.actor.worldId, s.actor.actorId, issued.commandSequence, issued.step)
        || !id(issued.phaseRef) || issued.targetRef !== null && !id(issued.targetRef) || !id(issued.originProviderId) || !validProvenance(issued)
        || !validLease(issued.lease) || issued.lease.authorityEpoch > s.actor.authority.epoch || issued.lease.focusEpoch > s.actor.focusEpoch
        || issued.lease.taskGeneration > s.taskGeneration || issued.lease.consentEpoch > s.consentEpoch
        || !["reserved", "started", "uncertain", "completed", "failed", "not-started"].includes(issued.state)
        || s.mode === "retired-npc" && issued.source === "player" && ["reserved", "started", "uncertain"].includes(issued.state)
        || issued.goalSequence !== null && (!count(issued.goalSequence) || !Object.hasOwn(s.goals, String(issued.goalSequence))))
        invalidSnapshot();
      if (!count(issued.issuedAt) || issued.issuedAt > s.at) invalidSnapshot();
      if (issued.startedAt !== null && (!count(issued.startedAt) || issued.startedAt < issued.issuedAt || issued.startedAt > s.at)
        || ["started", "completed"].includes(issued.state) && issued.startedAt === null
        || issued.state === "not-started" && issued.startedAt !== null)
        invalidSnapshot();
      if (issued.receiptPhase === null) {
        if (issued.worldRevision !== -1 || issued.occurredAt !== null || issued.outcomeRef !== null || issued.state !== "reserved" || issued.startedAt !== null)
          invalidSnapshot();
      }
      else if (!["started", "uncertain", "completed", "failed", "not-started"].includes(issued.receiptPhase)
        || !count(issued.worldRevision) || !count(issued.occurredAt) || issued.occurredAt < issued.issuedAt || issued.occurredAt > s.at || !id(issued.outcomeRef)
        || issued.state !== issued.receiptPhase && !(issued.state === "reserved" && issued.receiptPhase === "not-started"))
        invalidSnapshot();
      const w = s.work[String(issued.commandSequence)];
      if (!terminal.includes(issued.state) && !(issued.state === "not-started" && !w) && (!w || issued.step !== w.step || issued.phaseRef !== w.phases[w.step]
        || issued.targetRef !== w.targetRef || issued.originProviderId !== w.originProviderId || issued.sourceRef !== w.sourceRef
        || issued.source !== w.source || issued.origin !== w.origin || issued.decisionProviderId !== w.decisionProviderId
        || issued.goalSequence !== w.goalSequence || (issued.state === "not-started" ? w.operationId !== null : w.operationId !== key)))
        invalidSnapshot();
      if (w && issued.startedAt !== null && (w.begunAt === null || w.begunAt > issued.startedAt))
        invalidSnapshot();
      if (w && issued.state === "completed" && issued.step >= w.step || w && issued.state === "failed")
        invalidSnapshot();
    }
    for (const w of Object.values(s.work))
      if (w.operationId !== null) {
        const issued = s.operations[w.operationId]!;
        if (issued.commandSequence !== w.sequence || issued.step !== w.step || terminal.includes(issued.state))
          invalidSnapshot();
      }
    if (s.mode === "completion-only") {
      const sequence = s.disconnect?.commandSequence, w = sequence === null || sequence === undefined ? undefined : s.work[String(sequence)];
      if (s.actor.authority.kind !== "npc" || s.actor.authority.providerId !== options.completionProviderId || !w
        || s.actor.pending[0]?.sequence !== sequence || w.commandKind !== "direct-action" || w.begunAt === null || w.begunAt > s.disconnect!.at)
        invalidSnapshot();
    }
    else if (s.disconnect?.commandSequence !== null && s.disconnect?.commandSequence !== undefined)
      invalidSnapshot();
    let lastRevision = -1, retirementSeen = false;
    const seen = new Set<string>();
    for (const r of s.receipts) {
      if (!own(r) || !exact(r, ["id", "fingerprint", "beforeRevision", "afterRevision", "output"])
        || !id(r.id) || seen.has(r.id) || !count(r.beforeRevision) || !count(r.afterRevision)
        || lastRevision >= 0 && r.beforeRevision !== lastRevision || r.afterRevision <= r.beforeRevision || r.afterRevision > s.actor.revision || typeof r.fingerprint !== "string")
        invalidSnapshot();
      const input = parse(JSON.parse(r.fingerprint));
      if (canonical(input) !== r.fingerprint || input.id !== r.id || input.actorId !== s.actor.actorId || input.worldId !== s.actor.worldId
        || input.expectedRevision !== r.beforeRevision || input.at > s.at || !validOutput(r.output))
        invalidSnapshot();
      if (input.operation.kind === "retire-player") {
        if (retirementSeen || s.mode !== "retired-npc" || !s.retirement || !matchesRetirementInput(s.retirement, input))
          invalidSnapshot();
        retirementSeen = true;
      }
      if (retirementSeen && ["return-player", "grant", "revoke", "absence-upgrade", "disconnect", "focus"].includes(input.operation.kind))
        invalidSnapshot();
      lastRevision = r.afterRevision;
      seen.add(r.id);
    }
    if (s.actor.revision === 0) {
      if (canonical(s) !== canonical(baseline))
        invalidSnapshot();
    }
    else if (s.receipts.length === 0 || lastRevision !== s.actor.revision
      || parse(JSON.parse(s.receipts.at(-1)!.fingerprint)).at !== s.at)
      invalidSnapshot();
    return s;
  }
  catch {
    return invalidSnapshot();
  }
}
function operationKey(worldId: string, actorId: string, sequence: number, step: number): string { return worldId.length + ":" + worldId + ":" + actorId.length + ":" + actorId + ":" + sequence + ":" + step; }
function validOutput(v: unknown): boolean {
  if (v === null)
    return true;
  if (!own(v) || Object.keys(v).length === 0 || !exact(v, [], ["origin", "decisionProviderId", "source", "sourceRef", "originProviderId", "operationId", "commandSequence", "phaseRef", "targetRef", "goalSequence"]))
    return false;
  if (v.goalSequence !== undefined && (!count(v.goalSequence) || v.goalSequence < 1))
    return false;
  if (v.operationId === undefined)
    return exact(v, ["goalSequence"]);
  if (typeof v.operationId !== "string" || !/^[a-zA-Z0-9:._-]{1,192}$/.test(v.operationId) || !count(v.commandSequence) || v.commandSequence < 1
    || !id(v.phaseRef) || v.targetRef !== null && !id(v.targetRef))
    return false;
  if (v.source !== undefined)
    return validProvenance(v as unknown as Work) && id(v.originProviderId);
  return exact(v, ["operationId", "commandSequence", "phaseRef", "targetRef"]);
}
/** A schema may add metadata, but cannot invent, drop or rewrite issued history. */
function preservesOperationHistory(previous: unknown, next: unknown): boolean {
  if (!own(previous) || !own(next) || canonical(Object.keys(previous).sort()) !== canonical(Object.keys(next).sort()))
    return false;
  return Object.entries(previous).every(([key, before]) => {
    const after = next[key];
    return own(before) && own(after) && Object.entries(before).every(([field, value]) => Object.hasOwn(after, field) && canonical(value) === canonical(after[field]));
  });
}
export type ActorControlMigrations = Readonly<Record<string, (previous: unknown) => unknown>>;
/** Explicit pure migrations run on detached values; no implicit repair or effects. */
export function restoreActorControl(options: ActorControlOptions, snapshot: unknown, ports: Ports = {}, migrations: ActorControlMigrations = {}) {
  const controller = createActorControl(options, ports);
  try {
    let candidate = copy(snapshot);
    if (own(candidate) && candidate.version !== CONTROL_VERSION) {
      if (typeof candidate.version !== "string" || !Object.hasOwn(migrations, candidate.version))
        invalidSnapshot();
      const previous = copy(candidate);
      candidate = copy(migrations[candidate.version]!(copy(candidate)));
      // Schema migration cannot roll back accepted work, control rights or the clock.
      if (!own(candidate)) invalidSnapshot();
      const migrated = candidate;
      if (canonical(previous.actor) !== canonical(migrated.actor)
        || ["at", "mode", "playerAssociated", "consentEpoch", "taskGeneration", "activeGoal", "consent", "goals", "work", "receipts", "archiveRef"].some(key => canonical(previous[key]) !== canonical(migrated[key]))
        || !preservesOperationHistory(previous.operations, migrated.operations)
        || canonical(Object.hasOwn(previous, "continuity") ? previous.continuity : {}) !== canonical(migrated.continuity)
        || canonical(previous.retirement ?? null) !== canonical(migrated.retirement ?? null)) invalidSnapshot();
    }
    controller.load(candidate);
    return controller;
  }
  catch {
    return invalidSnapshot();
  }
}
/** Replay one bounded page after a trusted checkpoint; never calls policy, model or world ports. */
export function replayActorControl(options: ActorControlOptions, records: readonly ActorControlRecord[], baseline?: ActorControlSnapshot): ActorControlSnapshot {
  try {
    let state = baseline === undefined ? initial(options) : validateSnapshot(options, baseline);
    if (!Array.isArray(records) || records.length > (options.replayPageSize ?? 256))
      throw new TypeError();
    for (const raw of records) {
      const record = copy(raw), input = parse(record.input);
      if (!own(record) || !exact(record as unknown as Record<string, unknown>, ["type", "version", "policyVersion", "policyBinding", "continuityRef", "beforeRevision", "afterRevision", "input", "decision"])
        || record.type !== "actorControlRecord" || record.version !== CONTROL_VERSION || record.policyVersion !== options.policyVersion
        || record.policyBinding !== policyBinding(options) || record.continuityRef !== options.actor.continuityRef
        || record.beforeRevision !== state.actor.revision || input.expectedRevision !== record.beforeRevision
        || input.actorId !== state.actor.actorId || input.worldId !== state.actor.worldId || input.at < state.at
        || state.receipts.some(r => r.id === input.id) || !decision(record.decision, input, options.policyVersion))
        throw new TypeError();
      const result = transition(options, state, input, record.decision);
      if (result.duplicate || state.actor.revision !== record.afterRevision)
        throw new TypeError();
      state.receipts.push({ id: input.id, fingerprint: canonical(input), beforeRevision: record.beforeRevision, afterRevision: record.afterRevision, output: result.output });
      while (state.receipts.length > (options.maxReceipts ?? 64))
        state.receipts.shift();
      state = copy(state);
    }
    return validateSnapshot(options, state);
  }
  catch {
    throw new TypeError("invalid-actor-control-replay");
  }
}
/** Resolve identity only; the authoritative world retains balances and reservation/commit rules. */
export function actorResourceOwner(worldId: string, actorId: string, binding: ActorTarget, resource: {
  id: string;
  owner: "actor" | "embodiment" | "context";
}) {
  if (!id(worldId) || !id(actorId) || !target(binding) || !id(resource.id) || !["actor", "embodiment", "context"].includes(resource.owner))
    throw new TypeError("invalid-actor-resource");
  return { worldId, actorId, resourceId: resource.id, ownerKind: resource.owner, ownerId: resource.owner === "actor" ? actorId : resource.owner === "embodiment" ? binding.embodimentId : binding.contextId };
}
