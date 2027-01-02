import { MAX_STATE_BYTES } from "./contracts.js";
import type { ActorControlAction, ActorControlView } from "./actor-control.js";
import { copyActorData as copy, canonicalActorData as canonical } from "./actor-data.js";
import { actorRecord as own, actorFields as exact, actorKey as key, actorCount as count, actorKeys as keys } from "./actor-evidence.js";

const DAY_MS = 86_400_000;
const encoder = new TextEncoder();
const smallKey = (v: unknown): v is string => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,15}$/.test(v);
const bounded = (v: unknown, max: number): v is number => count(v) && v > 0 && v <= max;
const order = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** One host-authored native role/action slot, recurring once per elapsed game day.
 * A slot identity is stable and must never be recycled for a different activity. */
export interface DailyNpcSlot {
  id: string;
  actorId: string;
  providerId: string;
  roleRef: string;
  ruleRef: string;
  offsetMs: number;
  action: ActorControlAction;
}
/** Host-authenticated scheduling input. Clock and cursor refer to the same durable
 * world instance. AI-game/host capacity policy supplies the work bounds. */
export interface DailyNpcScheduleRequest {
  enabled: boolean;
  schedule: { id: string; revision: number; worldId: string; anchorRef: string; effectiveFromWorldMs: number; slots: DailyNpcSlot[] };
  clock: { worldId: string; anchorRef: string; revision: number; worldMs: number; worldRevision: number };
  cursor: { worldId: string; anchorRef: string; scheduleId: string; revision: number; throughWorldMs: number };
  /** Host-selected recovery endpoint; never exceeds the accepted current clock. */
  throughWorldMs: number;
  limits: { maxCatchUpMs: number; maxOccurrences: number; maxSlots: number; maxCommitted: number };
  /** Authenticated terminal occurrence IDs in this schedule's world-instance journal. */
  committedIds: string[];
}
/** Detached deterministic due occurrence; not an authorized command or outcome. */
export interface DailyNpcOccurrence extends DailyNpcSlot {
  slotId: string;
  scheduleId: string;
  scheduleRevision: number;
  worldId: string;
  anchorRef: string;
  clockRevision: number;
  worldRevision: number;
  cursorRevision: number;
  scheduledAtWorldMs: number;
  throughWorldMs: number;
}
/** Independently authenticated current host evidence. Never accept this from a
 * client, model, player emulation or a proposed command. */
export interface DailyNpcActivityEvidence {
  occurrenceId: string;
  clockRevision: number;
  worldRevision: number;
  scheduleRevision: number;
  roleRef: string;
  actor: ActorControlView;
  observationRef: string;
  actionRef: string;
  observedTargetRef: string | null;
  observedAtWorldMs: number;
  /** Host verifies restored Control has explicitly resumed and is ready. */
  controlReady: boolean;
  present: boolean;
  targetVisible: boolean;
  actionAllowed: boolean;
}
/** A whole bounded due page or an inert rejection; no cursor movement or writes. */
export type DailyNpcSelection = { status: "selected"; occurrences: DailyNpcOccurrence[]; throughWorldMs: number }
  | { status: "disabled" | "deferred" | "invalid" };
/** Current eligible action proposal; final Control and world admission remain mandatory. */
export type DailyNpcPreparation = {
  status: "prepared"; occurrence: DailyNpcOccurrence; action: ActorControlAction;
  actorRevision: number; authorityEpoch: number; focusEpoch: number; taskGeneration: number; consentEpoch: number;
  observationRef: string; actionRef: string;
} | { status: "disabled" | "deferred" | "invalid" | "unqualified" };

function target(v: unknown): boolean {
  return own(v) && exact(v, ["embodimentId", "contextId"]) && key(v.embodimentId) && key(v.contextId);
}
function action(v: unknown): boolean {
  return own(v) && exact(v, ["intent", "target", "phases", "targetRef"]) && key(v.intent) && target(v.target)
    && Array.isArray(v.phases) && v.phases.length > 0 && v.phases.length <= 64 && v.phases.every(key)
    && key(v.targetRef); // This first slice is target-bearing; no inferred visibility for untargeted work.
}
function slot(v: unknown): boolean {
  return own(v) && exact(v, ["id", "actorId", "providerId", "roleRef", "ruleRef", "offsetMs", "action"])
    && smallKey(v.id) && [v.actorId, v.providerId, v.roleRef, v.ruleRef].every(key)
    && count(v.offsetMs) && v.offsetMs < DAY_MS && action(v.action);
}
function checked(raw: unknown): DailyNpcScheduleRequest {
  const r = copy(raw) as DailyNpcScheduleRequest;
  if (!own(r) || !exact(r, ["enabled", "schedule", "clock", "cursor", "throughWorldMs", "limits", "committedIds"]) || typeof r.enabled !== "boolean"
    || !own(r.schedule) || !own(r.clock) || !own(r.cursor) || !own(r.limits)) throw new TypeError();
  const { schedule: s, clock: c, cursor: p, limits: l } = r;
  if (!exact(l, ["maxCatchUpMs", "maxOccurrences", "maxSlots", "maxCommitted"])
    || !bounded(l.maxCatchUpMs, 31 * DAY_MS) || !bounded(l.maxOccurrences, 4096) || !bounded(l.maxSlots, 256) || !bounded(l.maxCommitted, 4096)
    || !exact(s, ["id", "revision", "worldId", "anchorRef", "effectiveFromWorldMs", "slots"]) || !smallKey(s.id) || !count(s.revision) || !count(s.effectiveFromWorldMs)
    || !key(s.worldId) || !key(s.anchorRef) || !Array.isArray(s.slots) || s.slots.length > l.maxSlots || !s.slots.every(slot)
    || new Set(s.slots.map(v => v.id)).size !== s.slots.length
    || !exact(c, ["worldId", "anchorRef", "revision", "worldMs", "worldRevision"]) || c.worldId !== s.worldId || c.anchorRef !== s.anchorRef
    || ![c.revision, c.worldMs, c.worldRevision].every(count)
    || !exact(p, ["worldId", "anchorRef", "scheduleId", "revision", "throughWorldMs"]) || p.worldId !== s.worldId || p.anchorRef !== s.anchorRef
    || p.scheduleId !== s.id || !count(p.revision) || !count(p.throughWorldMs) || !count(r.throughWorldMs) || p.throughWorldMs > r.throughWorldMs || r.throughWorldMs > c.worldMs
    || !keys(r.committedIds, l.maxCommitted) || !r.committedIds.every(id => {
      const fields = id.split(":");
      return fields.length === 4 && fields[0] === "daily" && fields[1] === s.id && /^(0|[1-9][0-9]*)$/.test(fields[2]!)
        && count(Number(fields[2])) && Number(fields[2]) <= Math.floor(c.worldMs / DAY_MS) && smallKey(fields[3]);
    })) throw new TypeError();
  return r;
}

/** Select exact due day/slot identities from an authenticated elapsed interval.
 * Does not read time, dispatch work, advance a cursor or create receipts.
 * Refuses over-budget pages atomically; the host chooses a bounded recovery window. */
export function selectDailyNpcActivities(raw: unknown): DailyNpcSelection {
  try {
    return selectChecked(checked(raw));
  } catch { return { status: "invalid" }; }
}
function selectChecked(request: DailyNpcScheduleRequest): DailyNpcSelection {
  const { enabled, schedule: s, clock: c, cursor: p, limits: l, committedIds, throughWorldMs } = request;
  if (!enabled) return { status: "disabled" };
  if (p.throughWorldMs < s.effectiveFromWorldMs || throughWorldMs - p.throughWorldMs > l.maxCatchUpMs) return { status: "deferred" };
  const occurrences: DailyNpcOccurrence[] = [], committed = new Set(committedIds);
  // Reserve the exact serialized size of the complete result envelope and
  // array brackets, not just the intermediate occurrence list.
  let bytes = encoder.encode(JSON.stringify({ status: "selected", occurrences: [], throughWorldMs })).byteLength;
  const slots = s.slots.sort((a, b) => a.offsetMs - b.offsetMs || order(a.id, b.id));
  for (let day = Math.floor(p.throughWorldMs / DAY_MS); day <= Math.floor(throughWorldMs / DAY_MS); day++) {
    for (const v of slots) {
      const at = day * DAY_MS + v.offsetMs;
      if (at <= p.throughWorldMs || at > throughWorldMs) continue;
      const id = "daily:" + s.id + ":" + day + ":" + v.id;
      if (committed.has(id)) continue;
      if (occurrences.length === l.maxOccurrences) return { status: "deferred" };
      const occurrence: DailyNpcOccurrence = { ...v, id, slotId: v.id, scheduleId: s.id, scheduleRevision: s.revision, worldId: s.worldId, anchorRef: s.anchorRef,
        clockRevision: c.revision, worldRevision: c.worldRevision, cursorRevision: p.revision, scheduledAtWorldMs: at, throughWorldMs };
      // The checked request is detached plain JSON. Include the array's comma
      // and actual UTF-8 serialized bytes before expanding another occurrence.
      bytes += encoder.encode(JSON.stringify(occurrence)).byteLength + (occurrences.length ? 1 : 0);
      if (bytes > MAX_STATE_BYTES) return { status: "deferred" };
      occurrences.push(occurrence);
    }
  }
  return { status: "selected", occurrences: copy(occurrences), throughWorldMs };
}

function eligibleView(v: unknown, o: DailyNpcOccurrence): v is ActorControlView {
  return own(v) && exact(v, ["actorId", "worldId", "providerId", "providerKind", "authorityEpoch", "focusEpoch", "revision", "focus",
    "mode", "consentEpoch", "taskGeneration", "activeGoal"])
    && v.actorId === o.actorId && v.worldId === o.worldId && v.providerId === o.providerId && v.providerKind === "npc"
    && (v.mode === "autonomous" || v.mode === "retired-npc") && v.focus === null && v.activeGoal === null
    && [v.authorityEpoch, v.focusEpoch, v.revision, v.consentEpoch, v.taskGeneration].every(count);
}

/** Reconcile one selected occurrence with independently authenticated current
 * role, actor view, world observation and action permission. Returns an inert
 * proposal only; revalidate and use normal Control/world CAS before execution. */
export function prepareDailyNpcActivity(raw: unknown, proposed: unknown, currentActor: unknown, rawEvidence: unknown): DailyNpcPreparation {
  let request: DailyNpcScheduleRequest;
  try { request = checked(raw); } catch { return { status: "invalid" }; }
  const selected = selectChecked(request);
  if (selected.status !== "selected") return selected;
  try {
    const p = copy(proposed), v = copy(currentActor), e = copy(rawEvidence) as DailyNpcActivityEvidence;
    const o = selected.occurrences.find(candidate => own(p) && p.id === candidate.id && canonical(p) === canonical(candidate));
    if (!o || !eligibleView(v, o) || !own(e) || !exact(e, ["occurrenceId", "clockRevision", "worldRevision", "scheduleRevision", "roleRef",
      "actor", "observationRef", "actionRef", "observedTargetRef", "observedAtWorldMs", "controlReady", "present", "targetVisible", "actionAllowed"])
      || e.occurrenceId !== o.id || e.clockRevision !== o.clockRevision || e.worldRevision !== o.worldRevision || e.scheduleRevision !== o.scheduleRevision
      || e.roleRef !== o.roleRef || !eligibleView(e.actor, o) || canonical(e.actor) !== canonical(v)
      || !key(e.observationRef) || e.actionRef !== o.ruleRef || e.observedTargetRef !== o.action.targetRef
      || e.observedAtWorldMs !== request.clock.worldMs || e.controlReady !== true || e.present !== true || e.targetVisible !== true || e.actionAllowed !== true) return { status: "unqualified" };
    return copy({ status: "prepared", occurrence: o, action: o.action,
      actorRevision: v.revision, authorityEpoch: v.authorityEpoch, focusEpoch: v.focusEpoch, taskGeneration: v.taskGeneration,
      consentEpoch: v.consentEpoch, observationRef: e.observationRef, actionRef: e.actionRef });
  } catch { return { status: "unqualified" }; }
}
