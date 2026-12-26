/** Source-private ownership of one bounded actor page, authenticated independently by the host. */
export interface ActorEvidenceIdentity {
  actorId: string; worldId: string; continuityRef: string; pageId: string; journalRef: string; sourceGeneration: number;
}
/** An admitted journal position, not a client-created permission or a world-effect receipt. */
export interface ActorEvidenceSource { journalRef: string; generation: number; sequence: number; eventId: string; originRef: string }
export const actorRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
export const actorFields = (v: object, keys: readonly string[]) => Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
export const actorKey = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(v);
export const actorCount = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
export const actorKeys = (v: unknown, max: number): v is string[] => Array.isArray(v) && v.length <= max && v.every(actorKey) && new Set(v).size === v.length;
export function actorIdentity(v: unknown): v is ActorEvidenceIdentity {
  return actorRecord(v) && actorFields(v, ["actorId", "worldId", "continuityRef", "pageId", "journalRef", "sourceGeneration"])
    && [v.actorId, v.worldId, v.continuityRef, v.pageId, v.journalRef].every(actorKey) && actorCount(v.sourceGeneration) && v.sourceGeneration > 0;
}
export function actorSource(v: unknown, identity: ActorEvidenceIdentity): v is ActorEvidenceSource {
  return actorRecord(v) && actorFields(v, ["journalRef", "generation", "sequence", "eventId", "originRef"])
    && v.journalRef === identity.journalRef && v.generation === identity.sourceGeneration
    && actorCount(v.sequence) && v.sequence > 0 && actorKey(v.eventId) && actorKey(v.originRef);
}
/** Own-key lookup also handles valid identifiers that match Object.prototype properties. */
export function actorEntry<T>(values: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(values, key) ? values[key] : undefined;
}
