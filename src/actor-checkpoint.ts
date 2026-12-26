import { createActorFoundation, parseActorCommand } from "./actor-foundation.js";
import type { ActorFoundationOptions } from "./actor-foundation.js";
import { copyActorData, canonicalActorData } from "./actor-data.js";
export type ActorCheckpoint = ReturnType<ReturnType<typeof createActorFoundation>["snapshot"]>;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const counter = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const id = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
const exact = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every(key => Object.hasOwn(v, key));
function fail(): never { throw new TypeError("invalid-actor-snapshot"); }
/** Source-private structural validator. Host storage authentication and lifecycle permission are separate. */
export function parseActorCheckpoint(options: ActorFoundationOptions, raw: unknown): ActorCheckpoint {
  try {
    raw = copyActorData(raw);
    const baseline = createActorFoundation({ ...options, revisionRequired: true }).snapshot();
    if (!record(raw) || !exact(raw, Object.keys(baseline)) || raw.version !== "1.0.0" || raw.revisionRequired !== true)
      fail();
    const snapshot = raw as unknown as ActorCheckpoint;
    for (const key of ["actorId", "worldId", "rulesVersion", "continuityRef", "queueLimit", "receiptLimit"] as const)
      if (snapshot[key] !== baseline[key])
        fail();
    for (const key of ["embodiments", "contexts", "bindings"] as const)
      if (!Array.isArray(snapshot[key]) || snapshot[key].length !== baseline[key].length || canonicalActorData(snapshot[key]) !== canonicalActorData(baseline[key]))
        fail();
    if (!record(snapshot.authority) || !exact(snapshot.authority as unknown as Record<string, unknown>, ["providerId", "epoch", "kind"]) || !id(snapshot.authority.providerId) || !counter(snapshot.authority.epoch) || !["player", "npc", "script"].includes(snapshot.authority.kind))
      fail();
    if (!counter(snapshot.revision) || !counter(snapshot.revision + 1) || !counter(snapshot.focusEpoch) || !counter(snapshot.focusEpoch + 1))
      fail();
    if (snapshot.authority.kind === "player" ? snapshot.focusEpoch < 1 : snapshot.focus !== null)
      fail();
    if (snapshot.focus !== null && (!record(snapshot.focus) || !exact(snapshot.focus as unknown as Record<string, unknown>, ["embodimentId", "contextId"]) || !options.bindings.some(b => b.embodimentId === snapshot.focus?.embodimentId && b.contextId === snapshot.focus?.contextId)))
      fail();
    if (!Array.isArray(snapshot.seenCommandIds) || snapshot.seenCommandIds.length > baseline.receiptLimit || !snapshot.seenCommandIds.every(id) || new Set(snapshot.seenCommandIds).size !== snapshot.seenCommandIds.length || !Array.isArray(snapshot.pending) || snapshot.pending.length > options.queueLimit)
      fail();
    let lastSequence = 0;
    const pendingIds = new Set<string>();
    for (const entry of snapshot.pending) {
      if (!record(entry) || !exact(entry as unknown as Record<string, unknown>, ["sequence", "command"]) || !counter(entry.sequence) || entry.sequence <= lastSequence || entry.sequence > snapshot.revision)
        fail();
      const command = parseActorCommand(entry.command);
      if (!command || !counter(command.expectedRevision) || command.expectedRevision + 1 !== entry.sequence || command.actorId !== options.actorId || command.authorityEpoch > snapshot.authority.epoch || command.authorityEpoch === snapshot.authority.epoch && command.providerId !== snapshot.authority.providerId || command.focusEpoch > snapshot.focusEpoch || snapshot.authority.kind === "player" && command.authorityEpoch === snapshot.authority.epoch && command.focusEpoch < 1 || !options.bindings.some(b => b.embodimentId === command.embodimentId && b.contextId === command.contextId) || !snapshot.seenCommandIds.includes(command.commandId) || pendingIds.has(command.commandId))
        fail();
      pendingIds.add(command.commandId);
      lastSequence = entry.sequence;
    }
    return { ...snapshot, authority: { ...snapshot.authority }, focus: snapshot.focus && { ...snapshot.focus }, embodiments: snapshot.embodiments.map(e => ({ ...e })), contexts: [...snapshot.contexts], bindings: snapshot.bindings.map(b => ({ ...b })), seenCommandIds: [...snapshot.seenCommandIds], pending: snapshot.pending.map(p => ({ sequence: p.sequence, command: { ...p.command } })) };
  }
  catch {
    return fail();
  }
}
