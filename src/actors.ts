import { createActorFoundation, createActorPorts, parseActorCommand } from "./actor-foundation.js";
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
  return createActorFoundation({ ...options, revisionRequired: true });
}
function fail(): never { throw new TypeError("invalid-actor-snapshot"); }
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const counter = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every((key) => Object.hasOwn(v, key));

/** Restore only into a trusted matching world and a strictly newer authenticated authority. */
export function restorePersistentActor(options: PersistentActorOptions, raw: unknown) {
  try {
    const baseline = createPersistentActor(options).snapshot();
    if (!record(raw) || !exact(raw, Object.keys(baseline)) || raw.version !== "1.0.0" || raw.revisionRequired !== true) fail();
    const snapshot = raw as unknown as PersistentActorSnapshot;
    for (const key of ["actorId", "worldId", "rulesVersion", "continuityRef", "queueLimit", "receiptLimit"] as const) if (snapshot[key] !== baseline[key]) fail();
    for (const key of ["embodiments", "contexts", "bindings"] as const) if (!Array.isArray(snapshot[key]) || snapshot[key].length !== baseline[key].length || JSON.stringify(snapshot[key]) !== JSON.stringify(baseline[key])) fail();
    if (!record(snapshot.authority) || !exact(snapshot.authority as unknown as Record<string, unknown>, ["providerId", "epoch", "kind"]) || !id(snapshot.authority.providerId) || !counter(snapshot.authority.epoch) || !["player", "npc", "script"].includes(snapshot.authority.kind) || options.authority.kind !== snapshot.authority.kind || options.authority.epoch <= snapshot.authority.epoch) fail();
    if (!counter(snapshot.revision) || !counter(snapshot.revision + 1) || !counter(snapshot.focusEpoch)) fail();
    if (options.authority.kind === "player") {
      if (snapshot.focusEpoch < 1 || !counter(snapshot.focusEpoch + 1)) fail();
    } else if (snapshot.focusEpoch !== 0 || snapshot.focus !== null) fail();
    if (snapshot.focus !== null && (!record(snapshot.focus) || !exact(snapshot.focus as unknown as Record<string, unknown>, ["embodimentId", "contextId"]) || !options.bindings.some((b) => b.embodimentId === snapshot.focus?.embodimentId && b.contextId === snapshot.focus?.contextId))) fail();
    if (!Array.isArray(snapshot.seenCommandIds) || snapshot.seenCommandIds.length > baseline.receiptLimit || !snapshot.seenCommandIds.every(id) || new Set(snapshot.seenCommandIds).size !== snapshot.seenCommandIds.length || !Array.isArray(snapshot.pending) || snapshot.pending.length > options.queueLimit) fail();
    let lastSequence = 0; const pendingIds = new Set<string>();
    for (const entry of snapshot.pending) {
      if (!record(entry) || !exact(entry as unknown as Record<string, unknown>, ["sequence", "command"]) || !counter(entry.sequence) || entry.sequence <= lastSequence || entry.sequence > snapshot.revision) fail();
      const c = parseActorCommand(entry.command);
      if (!c || !counter(c.expectedRevision) || c.expectedRevision + 1 !== entry.sequence || c.actorId !== options.actorId || c.authorityEpoch > snapshot.authority.epoch || c.authorityEpoch === snapshot.authority.epoch && c.providerId !== snapshot.authority.providerId || c.focusEpoch > snapshot.focusEpoch || options.authority.kind === "player" && c.focusEpoch < 1 || !options.bindings.some((b) => b.embodimentId === c.embodimentId && b.contextId === c.contextId) || !snapshot.seenCommandIds.includes(c.commandId) || pendingIds.has(c.commandId)) fail();
      pendingIds.add(c.commandId); lastSequence = entry.sequence;
    }
    const restored: ActorFoundationRestoreState = {
      revision: snapshot.revision + 1, focusEpoch: snapshot.focusEpoch + (options.authority.kind === "player" ? 1 : 0),
      focus: snapshot.focus && { ...snapshot.focus }, pending: snapshot.pending, seenCommandIds: snapshot.seenCommandIds,
    };
    return createActorFoundation({ ...options, revisionRequired: true }, restored);
  } catch { return fail(); }
}
