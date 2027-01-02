import {
  ADAPTIVE_INTENT_LIMITS, assessAdaptiveFreshness, assessAdaptivePlan,
  orderedAdaptiveOccurrences, parseAdaptiveDecisionLease, parseAdaptiveResolvedPlan,
} from "@plasius/ai/adaptive-intent";
import type { AdaptiveCanonicalIntent, AdaptiveDecisionLease, AdaptiveFreshnessContext, AdaptiveResolvedPlan } from "@plasius/ai/adaptive-intent";
import type { ActorControlInput, ActorControlLease, ActorControlView } from "./actor-control.js";
import type { ActorTarget } from "./actor-foundation.js";
import { canonicalActorData, copyActorData } from "./actor-data.js";

/** Private immutable lookup binds one typed occurrence to the existing Control FIFO. */
export interface ActorPlanCommandBinding {
  occurrenceId: string;
  commandId: string;
  targetRef: string;
  target: ActorTarget;
  phases: string[];
}
/** Source-private artifact, not cognitive state, authorization or a second queue. */
export interface ActorPlanBinding {
  type: "actorPlanBinding";
  version: "1.0.0";
  worldId: string;
  reference: string;
  qualificationRef: string;
  plan: AdaptiveResolvedPlan;
  lease: AdaptiveDecisionLease;
  control: {
    requestId: string;
    expectedRevision: number;
    at: number;
    lease: ActorControlLease;
    goalSequence: number | null;
  };
  commands: ActorPlanCommandBinding[];
}
/** Host-fetched current facts and authenticated qualification; parsing cannot mint trust. */
export interface ActorPlanPreparationContext {
  enabled: boolean;
  current: AdaptiveFreshnessContext;
  control: ActorControlView;
  definitions: readonly AdaptiveCanonicalIntent[];
  qualification: {
    reference: string;
    decisionId: string;
    planDigest: string;
    requestDigest: string;
    confidence: number;
  } | null;
}
/** Provisional input only: actual Control and final native host admission remain mandatory. */
export type ActorPlanPreparation = {
  status: "prepared";
  binding: ActorPlanBinding;
  input: ActorControlInput;
} | {
  status: "disabled" | "invalid-binding" | "stale" | "unqualified" | "unsupported";
  reasons: readonly string[];
};
const own = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) => keys.length === Object.keys(v).length && keys.every(key => Object.hasOwn(v, key));
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
const count = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const same = (a: unknown, b: unknown) => canonicalActorData(a) === canonicalActorData(b);
function invalid(): never { throw new TypeError("invalid-actor-plan-binding"); }
// Only detached, bounded plain JSON reaches this helper. Shared plan parsers
// already freeze their DTOs; freeze the additional private routing envelope too.
function freeze<T>(value: T): T {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

/** Detached bounded structural validation. Does not authenticate artifact content or receipts. */
export function parseActorPlanBinding(raw: unknown): ActorPlanBinding {
  try {
    const b = copyActorData(raw);
    if (!own(b) || !exact(b, ["type", "version", "worldId", "reference", "qualificationRef", "plan", "lease", "control", "commands"])
      || b.type !== "actorPlanBinding" || b.version !== "1.0.0" || !id(b.worldId) || !id(b.reference) || !id(b.qualificationRef)) invalid();
    const plan = parseAdaptiveResolvedPlan(b.plan), lease = parseAdaptiveDecisionLease(b.lease), c = b.control;
    if (plan.planId !== lease.planId || plan.requestId !== lease.requestId || plan.characterId !== lease.identity.characterId
      || !id(plan.characterId) || !same(plan.dependencies, lease.dependencies)
      || !own(c) || !exact(c, ["requestId", "expectedRevision", "at", "lease", "goalSequence"])
      || !id(c.requestId) || !count(c.expectedRevision) || !count(c.at)
      || c.goalSequence !== null && (!count(c.goalSequence) || c.goalSequence < 1)
      || !own(c.lease) || !exact(c.lease, ["authorityEpoch", "focusEpoch", "taskGeneration", "consentEpoch", "expiresAt"])
      || !Object.values(c.lease).every(count)) invalid();
    const byId = new Map(plan.nodes.map(node => [node.occurrenceId, node]));
    const actions = orderedAdaptiveOccurrences(plan).map(key => byId.get(key)!).filter(node => node.kind === "action");
    if (!Array.isArray(b.commands) || b.commands.length < 1 || b.commands.length > 64 || b.commands.length !== actions.length) invalid();
    const commandIds = new Set<string>(), targetRefs = new Set<string>();
    b.commands.forEach((value: unknown, index: number) => {
      const node = actions[index]!;
      if (!own(value) || !exact(value, ["occurrenceId", "commandId", "targetRef", "target", "phases"])
        || value.occurrenceId !== node.occurrenceId || !id(value.commandId) || !id(value.targetRef)
        || commandIds.has(value.commandId) || targetRefs.has(value.targetRef)
        || !own(value.target) || !exact(value.target, ["embodimentId", "contextId"])
        || !id(value.target.embodimentId) || !id(value.target.contextId)
        || value.target.contextId !== lease.identity.experienceContext.contextId
        || !Array.isArray(value.phases) || value.phases.length < 1 || value.phases.length > 64 || !value.phases.every(id)) invalid();
      commandIds.add(value.commandId); targetRefs.add(value.targetRef);
      for (const argument of node.arguments) {
        const v = argument.value;
        if ("frame" in v && (v.frame.worldId !== b.worldId || v.frame.observationRevision !== plan.dependencies.observationRevision)) invalid();
      }
    });
    return freeze({ ...b, plan, lease }) as unknown as ActorPlanBinding;
  } catch { return invalid(); }
}

/** No clock reads, policy callbacks, state mutation, effects or accepted records. */
export function prepareActorPlanBinding(raw: unknown, context: ActorPlanPreparationContext): ActorPlanPreparation {
  const reject = (status: Exclude<ActorPlanPreparation["status"], "prepared">, ...reasons: string[]): ActorPlanPreparation => ({ status, reasons });
  if (context.enabled !== true) return reject("disabled", "services-disabled");
  let binding: ActorPlanBinding;
  try { binding = parseActorPlanBinding(raw); }
  catch { return reject("invalid-binding", "invalid-actor-plan-binding"); }
  const { plan, lease, control: c } = binding, v = context.control;
  try {
    const reasons = assessAdaptiveFreshness(lease, context.current);
    if (reasons.length) return reject("stale", ...reasons);
    if (binding.worldId !== v.worldId || plan.characterId !== v.actorId || lease.identity.controllerId !== v.providerId
      || c.expectedRevision !== v.revision || c.lease.authorityEpoch !== v.authorityEpoch || c.lease.focusEpoch !== v.focusEpoch
      || c.lease.taskGeneration !== v.taskGeneration || c.lease.consentEpoch !== v.consentEpoch || c.lease.expiresAt < c.at
      || c.goalSequence !== null && c.goalSequence !== v.activeGoal) return reject("stale", "control-changed");
    const q = context.qualification;
    if (!q || q.reference !== binding.qualificationRef || q.decisionId !== lease.decisionId || q.planDigest !== lease.planDigest
      || q.requestDigest !== lease.requestDigest || !Number.isFinite(q.confidence) || q.confidence < ADAPTIVE_INTENT_LIMITS.minimumAdmissionConfidence
      || q.confidence > 1) return reject("unqualified", "qualification-required");
    if (plan.nodes.some(node => node.kind === "delegate" || node.executorCharacterId !== v.actorId)) return reject("unsupported", "multi-actor-host-required");
    if (context.definitions.length > ADAPTIVE_INTENT_LIMITS.planNodes) return reject("unsupported", "definition-capacity");
    const semantic = assessAdaptivePlan(plan, context.definitions);
    if (semantic.length) return reject("unsupported", ...semantic);
    const nodes = new Map(plan.nodes.map(node => [node.occurrenceId, node]));
    const actions = binding.commands.map(command => {
      const node = nodes.get(command.occurrenceId)!;
      if (node.kind !== "action" || node.intent.intentId.length > 128) invalid();
      return { id: command.commandId, intent: node.intent.intentId, target: { ...command.target }, phases: [...command.phases], targetRef: command.targetRef };
    });
    const input: ActorControlInput = {
      type: "actorControlInput", version: c.goalSequence === null ? "1.1.0" : "1.0.0", id: c.requestId,
      actorId: v.actorId, worldId: v.worldId, expectedRevision: c.expectedRevision, at: c.at, lease: { ...c.lease },
      operation: c.goalSequence === null ? { kind: "commands", actions } : { kind: "plan", goalSequence: c.goalSequence, actions },
    };
    return { status: "prepared", binding, input: freeze(input) };
  } catch { return reject("invalid-binding", "invalid-preparation-context"); }
}

/**
 * Revalidate a previously prepared proposal against the exact immutable binding
 * independently authenticated and loaded by the host inside its final transaction.
 * Matching references or caller-provided digests alone cannot authenticate it.
 * This produces a fresh provisional input, never authority or a durable receipt.
 */
export function revalidatePreparedActorPlan(
  previousBinding: unknown,
  previousInput: unknown,
  authenticatedBinding: unknown,
  context: ActorPlanPreparationContext,
): ActorPlanPreparation {
  if (context.enabled !== true) return { status: "disabled", reasons: ["services-disabled"] };
  try {
    const proposed = parseActorPlanBinding(previousBinding);
    const durable = parseActorPlanBinding(authenticatedBinding);
    if (!same(proposed, durable)) return { status: "invalid-binding", reasons: ["artifact-mismatch"] };
    const checked = prepareActorPlanBinding(durable, context);
    if (checked.status !== "prepared") return checked;
    if (!same(copyActorData(previousInput), checked.input)) return { status: "invalid-binding", reasons: ["command-mismatch"] };
    return checked;
  } catch {
    return { status: "invalid-binding", reasons: ["invalid-final-proof"] };
  }
}
