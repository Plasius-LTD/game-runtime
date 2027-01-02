import { createActorControl, restoreActorControl, replayActorControl } from "./actor-control.js";
import type { ActorControlOptions, ActorControlRecord, ActorControlSnapshot, ActorControlMigrations } from "./actor-control.js";
export { createActorPorts } from "./actor-foundation.js";
export { actorResourceOwner } from "./actor-control.js";
export type { ActorAuthority, ActorTarget, ActorView, ActorPortName } from "./actor-foundation.js";
export type { ActorControlAction, ActorControlLease, ActorControlInput, ActorControlOperation, ActorControlDecision, ActorControlRecord, ActorControlResult, ActorControlView, ActorContinuityReference, ActorControlMigrations, ActorRetirementProof } from "./actor-control.js";

/** Trusted topology/policy and bounded retention for one canonical Control owner. */
export type PersistentActorOptions = ActorControlOptions;
/** Trusted host decisions; model/client claims cannot supply these authorizations. */
export type PersistentActorPorts = NonNullable<Parameters<typeof createActorControl>[1]>;
/** Local state owner. Its accepted transitions still require the host's durable commit. */
export type PersistentActor = ReturnType<typeof createPersistentActor>;
/** Private persistence state, never an automatic cognitive or model projection. */
export type PersistentActorSnapshot = ActorControlSnapshot;

/** Create one actor identity, FIFO, consent history and private continuity root. */
export function createPersistentActor(options: PersistentActorOptions, ports: PersistentActorPorts = {}) {
  return exposeActor(createActorControl(options, ports));
}
function exposeActor(actor: ReturnType<typeof createActorControl>) {
  return { apply: actor.apply, view: actor.view, snapshot: actor.snapshot };
}
/** Stage matching retained state. New work requires explicit authorised resume. */
export function restorePersistentActor(options: PersistentActorOptions, raw: unknown, ports: PersistentActorPorts = {}, migrations: ActorControlMigrations = {}) {
  try { return exposeActor(restoreActorControl(options, raw, ports, migrations)); }
  catch { throw new TypeError("invalid-actor-snapshot"); }
}
/** Reproduce one bounded retained page without live authority, effects or service calls. */
export function replayPersistentActor(options: PersistentActorOptions, records: readonly ActorControlRecord[], baseline?: PersistentActorSnapshot): PersistentActorSnapshot {
  return replayActorControl(options, records, baseline);
}

export { selectDailyNpcActivities, prepareDailyNpcActivity } from "./actor-schedule.js";
export type { DailyNpcSlot, DailyNpcScheduleRequest, DailyNpcOccurrence, DailyNpcActivityEvidence, DailyNpcSelection, DailyNpcPreparation } from "./actor-schedule.js";
