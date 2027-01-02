import { describe, expect, it } from "vitest";
import { createPersistentActor, selectDailyNpcActivities, prepareDailyNpcActivity } from "../src/actors.js";
import type { DailyNpcScheduleRequest, DailyNpcActivityEvidence, DailyNpcOccurrence } from "../src/actors.js";

const HOUR = 3_600_000, DAY = 24 * HOUR;
const body = (id: string) => ({ embodimentId: "body:" + id, contextId: "reach" });
const actor = (id: string, worldId = "world") => createPersistentActor({
  actor: { actorId: id, worldId, continuityRef: "continuity:" + id, rulesVersion: "v1",
    authority: { providerId: "npc:" + id, kind: "npc", epoch: 1 }, initialFocus: null,
    embodiments: [{ id: body(id).embodimentId, kind: "physical" }], contexts: ["reach"], bindings: [body(id)], queueLimit: 4 },
  policyVersion: "native-v1", completionProviderId: "completion",
});
function fixture(): DailyNpcScheduleRequest {
  return {
    enabled: true,
    schedule: { id: "reach", revision: 1, worldId: "world", anchorRef: "anchored-instance", effectiveFromWorldMs: 0, slots: [
      { id: "bread", actorId: "hearth-1", providerId: "npc:hearth-1", roleRef: "soldier", ruleRef: "local-buy", offsetMs: 8 * HOUR,
        action: { intent: "buy-bread", target: body("hearth-1"), targetRef: "hearth-2", phases: ["perform"] } },
      { id: "apple", actorId: "hearth-3", providerId: "npc:hearth-3", roleRef: "adventurer", ruleRef: "local-buy", offsetMs: 8 * HOUR + 5 * 60_000,
        action: { intent: "buy-apple", target: body("hearth-3"), targetRef: "hearth-2", phases: ["perform"] } },
      { id: "greet", actorId: "hearth-2", providerId: "npc:hearth-2", roleRef: "merchant", ruleRef: "local-speak", offsetMs: 8 * HOUR + 10 * 60_000,
        action: { intent: "speak", target: body("hearth-2"), targetRef: "hearth-1", phases: ["perform"] } },
    ] },
    clock: { worldId: "world", anchorRef: "anchored-instance", revision: 2, worldMs: 8 * HOUR + 45 * 60_000, worldRevision: 3 },
    cursor: { worldId: "world", anchorRef: "anchored-instance", scheduleId: "reach", revision: 0, throughWorldMs: 7 * HOUR + 45 * 60_000 },
    throughWorldMs: 8 * HOUR + 45 * 60_000,
    limits: { maxCatchUpMs: 2 * DAY, maxOccurrences: 6, maxSlots: 8, maxCommitted: 8 },
    committedIds: [],
  };
}
function due(r: DailyNpcScheduleRequest) {
  const result = selectDailyNpcActivities(r);
  if (result.status !== "selected") throw Error(result.status);
  return result.occurrences;
}
function evidence(r: DailyNpcScheduleRequest, o: DailyNpcOccurrence): DailyNpcActivityEvidence {
  const view = actor(o.actorId).view();
  return { occurrenceId: o.id, clockRevision: r.clock.revision, worldRevision: r.clock.worldRevision,
    scheduleRevision: r.schedule.revision, roleRef: o.roleRef, actor: view, observationRef: "native-observation", actionRef: o.ruleRef, observedTargetRef: o.action.targetRef, observedAtWorldMs: r.clock.worldMs,
    controlReady: true, present: true, targetVisible: true, actionAllowed: true };
}
describe("native NPC daily activity planning", () => {
  it("selects multiple independent residents in canonical schedule order; stable replay, no queue writes", () => {
    const r = fixture(), os = due(r);
    expect(os.map(o => [o.actorId, o.id])).toEqual([
      ["hearth-1", "daily:reach:0:bread"], ["hearth-3", "daily:reach:0:apple"], ["hearth-2", "daily:reach:0:greet"],
    ]);
    expect(due(JSON.parse(JSON.stringify(r)))).toEqual(os);
    r.schedule.slots.reverse();
    expect(due(r)).toEqual(os);
    for (const o of os) {
      const a = actor(o.actorId), before = a.snapshot(), e = evidence(r, o);
      const result = prepareDailyNpcActivity(r, o, a.view(), e);
      expect(result).toMatchObject({ status: "prepared", occurrence: o, actorRevision: 0, action: o.action });
      expect(a.snapshot()).toEqual(before);
      e.actor = { ...e.actor, revision: 1 };
      expect(prepareDailyNpcActivity(r, o, a.view(), e).status).toBe("unqualified");
    }
    r.committedIds.push(os[0]!.id);
    expect(due(r)).toEqual(os.slice(1));
    r.cursor.throughWorldMs = r.clock.worldMs;
    expect(due(r)).toEqual([]);
    r.cursor.throughWorldMs = r.clock.worldMs;
    r.clock.worldMs += DAY; r.throughWorldMs = r.clock.worldMs;
    expect(due(r).map(o => o.id)).toEqual(["daily:reach:1:bread", "daily:reach:1:apple", "daily:reach:1:greet"]);
  });
  it("fails closed on disabled, malformed, excessive elapsed time or insufficient capacity; no partial page", () => {
    const r = fixture();
    for (const [mutate, status] of [
      [(x: DailyNpcScheduleRequest) => { x.enabled = false; }, "disabled"],
      [(x: DailyNpcScheduleRequest) => { x.limits.maxOccurrences = 2; }, "deferred"],
      [(x: DailyNpcScheduleRequest) => { x.schedule.effectiveFromWorldMs = 8 * HOUR; }, "deferred"],
      [(x: DailyNpcScheduleRequest) => { x.clock.worldMs += 3 * DAY; x.throughWorldMs = x.clock.worldMs; }, "deferred"],
      [(x: DailyNpcScheduleRequest) => { x.cursor.throughWorldMs = x.clock.worldMs + 1; }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.cursor.anchorRef = "different"; }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.schedule.worldId = "different"; }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.schedule.slots.push(x.schedule.slots[0]!); }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.schedule.slots[0]!.offsetMs = DAY; }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.schedule.slots[0]!.action.phases = []; }, "invalid"],
      [(x: DailyNpcScheduleRequest) => { x.committedIds = ["daily:reach:0:bread", "daily:reach:0:bread"]; }, "invalid"],
    ] as const) {
      const x = structuredClone(r); mutate(x); expect(selectDailyNpcActivities(x).status).toBe(status);
    }
    expect(selectDailyNpcActivities(null).status).toBe("invalid");
    expect(prepareDailyNpcActivity(null, null, null, null).status).toBe("invalid");
    expect(prepareDailyNpcActivity({ ...r, enabled: false }, null, null, null).status).toBe("disabled");
    expect(prepareDailyNpcActivity({ ...r, limits: { ...r.limits, maxOccurrences: 1 } }, null, null, null).status).toBe("deferred");
    expect(selectDailyNpcActivities({ ...r, committedIds: ["daily:reach:1:bread"] }).status).toBe("invalid");
    expect(selectDailyNpcActivities({ ...r, committedIds: ["daily:other:0:bread"] }).status).toBe("invalid");

    expect(selectDailyNpcActivities({ ...r, enabled: "true" }).status).toBe("invalid");
  });
  it("rejects forged occurrence, stale dependencies, wrong role/provider/actor, invisibility and absence", () => {
    const r = fixture(), o = due(r)[0]!, v = actor(o.actorId).view(), e = evidence(r, o);
    const changes = [
      { controlReady: false }, { present: false }, { targetVisible: false }, { actionAllowed: false }, { roleRef: "impersonated" }, { worldRevision: 2 },
      { clockRevision: 1 }, { scheduleRevision: 2 }, { occurrenceId: "forged" }, { observationRef: "" }, { actionRef: "" }, { actionRef: "other-rule" }, { observedTargetRef: "different" }, { observedAtWorldMs: -1 },
      { actor: { ...v, providerId: "other" } }, { actor: { ...v, worldId: "other" } },
    ];
    for (const change of changes) expect(prepareDailyNpcActivity(r, o, v, { ...e, ...change }).status).toBe("unqualified");
    for (const change of [
      { providerKind: "player", mode: "player" }, { mode: "temporary-npc" }, { mode: "retired-npc" }, { mode: "suspended" },
      { mode: "disconnected" }, { activeGoal: 3 }, { providerId: "different" }, { worldId: "other" }, { actorId: "other" },
    ]) {
      const current = { ...v, ...change };
      expect(prepareDailyNpcActivity(r, o, current, { ...e, actor: current }).status).toBe("unqualified");
    }
    expect(prepareDailyNpcActivity(r, { ...o, action: { ...o.action, intent: "steal" } }, v, e).status).toBe("unqualified");
    expect(prepareDailyNpcActivity(r, o, v, null).status).toBe("unqualified");
    expect(prepareDailyNpcActivity(r, o, v, { ...e, get present() { throw Error("no execution"); } }).status).toBe("unqualified");
    expect(prepareDailyNpcActivity(r, o, { ...v, focus: body(o.actorId) }, e).status).toBe("unqualified");
    r.committedIds.push(o.id);
    expect(prepareDailyNpcActivity(r, o, v, e).status).toBe("unqualified");
  });
  it("recovers a host-selected bounded window without forging a current world clock or backdating observations", () => {
    const r = fixture();
    r.clock.worldMs += 3 * DAY;
    r.throughWorldMs = 8 * HOUR + 45 * 60_000;
    const os = due(r), o = os[0]!, v = actor(o.actorId).view();
    expect(prepareDailyNpcActivity(r, o, v, evidence(r, o)).status).toBe("prepared");
    expect(prepareDailyNpcActivity(r, o, v, { ...evidence(r, o), observedAtWorldMs: o.scheduledAtWorldMs }).status).toBe("unqualified");
    r.cursor.throughWorldMs = r.throughWorldMs; r.cursor.revision++;
    r.throughWorldMs += DAY;
    expect(due(r).map(next => next.id)).toEqual(["daily:reach:1:bread", "daily:reach:1:apple", "daily:reach:1:greet"]);
    expect(prepareDailyNpcActivity(r, o, v, evidence(r, o)).status).toBe("unqualified");
    r.throughWorldMs = r.clock.worldMs + 1;
    expect(selectDailyNpcActivities(r).status).toBe("invalid");
  });
  it("does not conflate equal-time different slots and includes exactly the inclusive clock endpoint", () => {
    const r = fixture();
    r.schedule.slots[1]!.offsetMs = r.schedule.slots[0]!.offsetMs;
    r.clock.worldMs = 8 * HOUR; r.throughWorldMs = r.clock.worldMs;
    expect(due(r).map(o => o.id)).toEqual(["daily:reach:0:apple", "daily:reach:0:bread"]);
    r.cursor.throughWorldMs = r.clock.worldMs; expect(due(r)).toEqual([]);
  });
});
