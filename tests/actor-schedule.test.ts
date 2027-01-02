import { describe, expect, it } from "vitest";
import { createPersistentActor, restorePersistentActor, replayPersistentActor, selectDailyNpcActivities, prepareDailyNpcActivity } from "../src/actors.js";
import type { DailyNpcScheduleRequest, DailyNpcActivityEvidence, DailyNpcOccurrence, PersistentActorOptions, PersistentActor, ActorControlInput, ActorControlOperation, ActorControlDecision, ActorRetirementProof, ActorControlRecord } from "../src/actors.js";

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
      { providerKind: "player", mode: "player" }, { mode: "temporary-npc" }, { mode: "retired-npc", providerKind: "player" }, { mode: "suspended" },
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


it("defers a valid expanded page over the serialized byte limit instead of throwing or truncating", () => {
  const r = fixture();
  const template = r.schedule.slots[0]!;
  r.schedule.slots = Array.from({ length: 32 }, (_, i) => ({ ...structuredClone(template), id: "slot-" + i }));
  r.cursor.throughWorldMs = 0; r.throughWorldMs = 31 * DAY; r.clock.worldMs = r.throughWorldMs;
  r.limits = { maxCatchUpMs: 31 * DAY, maxOccurrences: 4096, maxSlots: 32, maxCommitted: 8 };
  // 992 due occurrences are within the declared count and elapsed budget,
  // but the expanded detached JSON exceeds the runtime state byte limit.
  expect(selectDailyNpcActivities(r)).toEqual({ status: "deferred" });
  expect(prepareDailyNpcActivity(r, null, null, null)).toEqual({ status: "deferred" });
  r.throughWorldMs = 2 * DAY;
  const page = due(r);
  expect(page).toHaveLength(64);
  expect(new TextEncoder().encode(JSON.stringify(page)).byteLength).toBeLessThan(256 * 1024);
  const o = page[0]!;
  expect(prepareDailyNpcActivity(r, o, actor(o.actorId).view(), evidence(r, o)).status).toBe("prepared");
  expect(r.cursor.throughWorldMs).toBe(0);
});

it("prepares actual permanently retired NPC work after authenticated resume and preserves the old player fence", () => {
  const r=fixture(), o=due(r)[0]!, id=o.actorId, target=body(id), oldProvider="player:original";
  const options: PersistentActorOptions={actor:{actorId:id,worldId:r.schedule.worldId,continuityRef:"continuity:"+id,rulesVersion:"v1",
    authority:{providerId:oldProvider,kind:"player",epoch:1},initialFocus:target,embodiments:[{id:target.embodimentId,kind:"physical"}],contexts:[target.contextId],bindings:[target],queueLimit:4},policyVersion:"native-v1",completionProviderId:"completion"};
  const proof:ActorRetirementProof={oldActorId:id,oldWorldId:r.schedule.worldId,oldPlayerProviderId:oldProvider,nextActorId:"new-traveller",nextWorldId:r.schedule.worldId,npcProviderId:o.providerId,expectedRosterRevision:1,selectionRef:"verified-selection",confirmationRef:"verified-confirmation"};
  let allowNpc=false;
  const authorize=(input:ActorControlInput,view:ReturnType<PersistentActor["view"]>):ActorControlDecision|null=>{
    const kind=input.operation.kind, source=kind==="retire-player"?"player":kind==="resume"?"world":"npc";
    if(source==="npc"&&!allowNpc)return null;
    const providerId=source==="player"?oldProvider:source==="world"?"world":view.providerId;
    return {allowed:true,actorId:input.actorId,worldId:input.worldId,requestId:input.id,policyVersion:"native-v1",providerId,decisionProviderId:providerId,source,origin:source==="player"?"direct-player":source,reference:"verified-"+input.id,...(kind==="retire-player"?{retirementProof:proof}:{})};
  };
  let a=createPersistentActor(options,{authorize});const records:ActorControlRecord[]=[];
  const packet=(requestId:string,operation:ActorControlOperation):ActorControlInput=>{const v=a.view(),at=a.snapshot().at+1;return {type:"actorControlInput",version:operation.kind==="retire-player"?"1.2.0":"1.0.0",id:requestId,actorId:v.actorId,worldId:v.worldId,expectedRevision:v.revision,at,lease:{authorityEpoch:v.authorityEpoch,focusEpoch:v.focusEpoch,taskGeneration:v.taskGeneration,consentEpoch:v.consentEpoch,expiresAt:at+100},operation};};
  const accept=(requestId:string,operation:ActorControlOperation)=>{const result=a.apply(packet(requestId,operation));expect(result.status).toBe("accepted");if(result.status!=="accepted")throw Error(result.status);records.push(result.record);};
  const command:ActorControlOperation={kind:"command",commandKind:"direct-action",...o.action};
  const oldView=a.view(),oldPacket=packet("old-player-command",command);
  expect(prepareDailyNpcActivity(r,o,oldView,{...evidence(r,o),actor:oldView}).status).toBe("unqualified");
  accept("retire",{kind:"retire-player",npcProviderId:proof.npcProviderId,nextActorId:proof.nextActorId,nextWorldId:proof.nextWorldId,expectedRosterRevision:proof.expectedRosterRevision,selectionRef:proof.selectionRef,confirmationRef:proof.confirmationRef});
  a=restorePersistentActor(options,a.snapshot(),{authorize});
  expect(a.view().mode).toBe("retired-npc");expect(a.snapshot().playerAssociated).toBe(false);
  expect(prepareDailyNpcActivity(r,o,a.view(),{...evidence(r,o),actor:a.view(),controlReady:false}).status).toBe("unqualified");
  accept("resume-world",{kind:"resume"});
  const view=a.view(), before=a.snapshot(), e={...evidence(r,o),actor:view};
  const prepared=prepareDailyNpcActivity(r,o,view,e);
  expect(prepared).toMatchObject({status:"prepared",occurrence:o,action:o.action,actorRevision:view.revision,authorityEpoch:view.authorityEpoch,focusEpoch:view.focusEpoch});
  expect(a.snapshot()).toEqual(before);
  expect(prepareDailyNpcActivity(r,o,view,{...e,actor:oldView}).status).toBe("unqualified");
  expect(a.apply(oldPacket).status).not.toBe("accepted");
  expect(a.apply(packet("not-authorized",command)).status).toBe("unauthorized");
  allowNpc=true;accept("ordinary-npc-action",command);
  expect(records.at(-1)?.decision.origin).toBe("npc");expect(replayPersistentActor(options,records)).toEqual(a.snapshot());
});
