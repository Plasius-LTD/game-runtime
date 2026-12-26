import { createActorFoundation, createActorPorts } from "./actor-foundation.js";
import { parseActorCheckpoint } from "./actor-checkpoint.js";
import type { ActorFoundationOptions, ActorFoundationRestoreState } from "./actor-foundation.js";

export { createActorPorts };
export type { ActorAuthority, ActorCommand, ActorTarget, ActorView, ActorAdmission, ActorFocusChange, ActorSettlement, ActorPortName } from "./actor-foundation.js";
/** Trusted host configuration; persistent callers always require revision fencing. */
export type PersistentActorOptions = Omit<ActorFoundationOptions, "revisionRequired">;
/** A durable actor stages and settles commands, without executing world effects. */
export type PersistentActor = ReturnType<typeof createPersistentActor>;
/** Store this private snapshot atomically with the corresponding world checkpoint. */
export type PersistentActorSnapshot = ReturnType<PersistentActor["snapshot"]>;

/** Create a bounded actor with stable host-owned identity and strict revision fencing. */
export function createPersistentActor(options: PersistentActorOptions) {
  return exposeActor(createActorFoundation({ ...options, revisionRequired: true }));
}
/** Keep internal lifecycle/receipt primitives behind the trusted control boundary. */
function exposeActor(actor: ReturnType<typeof createActorFoundation>) {
  return { submit: actor.submit, moveFocus: actor.moveFocus, view: actor.view, snapshot: actor.snapshot, settle: actor.settle };
}
function fail(): never { throw new TypeError("invalid-actor-snapshot"); }
/** Restore only into a trusted matching world and a strictly newer authenticated authority. */
export function restorePersistentActor(options: PersistentActorOptions, raw: unknown) {
  try {
    const snapshot = parseActorCheckpoint({ ...options, revisionRequired: true }, raw);
    if (options.authority.kind !== snapshot.authority.kind || options.authority.epoch <= snapshot.authority.epoch) fail();
    const restored: ActorFoundationRestoreState = {
      revision: snapshot.revision + 1, focusEpoch: snapshot.focusEpoch + 1,
      focus: snapshot.focus && { ...snapshot.focus }, pending: snapshot.pending, seenCommandIds: snapshot.seenCommandIds,
    };
    return exposeActor(createActorFoundation({ ...options, revisionRequired: true }, restored));
  } catch { return fail(); }
}
