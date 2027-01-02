import { describe, expect, it } from "vitest";
import type { AdaptiveCanonicalIntent, AdaptiveDependencyStamp, AdaptiveIdentityContext, AdaptiveResolvedValue } from "@plasius/ai/adaptive-intent";
import { createActorControl, replayActorControl } from "../src/actor-control.js";
import { parseActorPlanBinding, prepareActorPlanBinding, revalidatePreparedActorPlan } from "../src/actor-plans.js";
import type { ActorPlanBinding, ActorPlanPreparationContext } from "../src/actor-plans.js";
import type { ActorControlDecision, ActorControlInput, ActorControlView } from "../src/actor-control.js";
import { canonicalActorData } from "../src/actor-data.js";
import { build } from "esbuild";
import { join } from "node:path";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const body = { embodimentId: "body", contextId: "present" };
const options = (worldId: string) => ({ actor: { actorId: "actor", worldId, rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 }, embodiments: [{ id: "body", kind: "physical" as const }], contexts: ["present"], bindings: [body], initialFocus: body, queueLimit: 12 }, policyVersion: "fixture-v1", completionProviderId: "completion" });
function authorize(input: ActorControlInput, view: ActorControlView): ActorControlDecision {
  const delegated = input.operation.kind === "plan";
  return { allowed: true, actorId: input.actorId, worldId: input.worldId, requestId: input.id, policyVersion: "fixture-v1", providerId: view.providerId, source: delegated ? "delegated" : "player", origin: delegated ? "delegated-ai" : "direct-player", decisionProviderId: delegated ? "planner" : "player", reference: "final-world-admission" };
}
function fixture(worldId = "island") {
  const control = createActorControl(options(worldId), { authorize });
  const dependencies: AdaptiveDependencyStamp = { registryRevision: "registry-1", catalogueRevision: "catalogue-1", templateRevision: "templates-1", knowledgeRevision: "knowledge-1", worldRulesRevision: "rules-1", observationRevision: "observation-1", controlRevision: "control-1", revocationRevision: "revocations-1", evidenceRevision: "evidence-1", experienceRevision: "experience-1", interpreterRevision: "interpreter-1", profileRevision: "profile-1" };
  const identity: AdaptiveIdentityContext = { playerId: "player", speakerId: "player", controllerId: "player", characterId: "actor", playerProfileId: "language", characterExperienceId: "actor-experience", experienceContext: { kind: "present", contextId: "present", revision: "experience-1" }, embodiment: { kind: "physical", revision: "body-1", entityId: "body-entity", contextId: "present" } };
  const frame = { coordinateSpace: "world" as const, worldId, observationRevision: dependencies.observationRevision };
  const unit = Math.fround(Math.SQRT1_2);
  const values: AdaptiveResolvedValue[] = [
    { kind: "entity", entityId: "target", revision: "target-1" },
    { kind: "point", frame, coordinates: [2, 3, 4], units: "metres" },
    { kind: "region", frame, regionId: "plaza", revision: "region-1" },
    { kind: "direction", frame, vector: [unit, unit, 0], units: "unit-vector" },
    { kind: "orientation", frame, quaternion: [0, 0, unit, unit], units: "unit-quaternion" },
    { kind: "entity", entityId: "target", revision: "target-1" },
  ];
  const nodes = values.map((value, index) => ({ kind: "action" as const, occurrenceId: "occurrence-" + index, executorCharacterId: "actor", intent: { intentId: "intent-" + value.kind, revision: "1" }, action: { actionId: "action-" + value.kind, revision: "1" }, arguments: [{ name: "destination", value }] }));
  const definitions: AdaptiveCanonicalIntent[] = nodes.slice(0, 5).map(node => ({ type: "adaptiveCanonicalIntent", version: "1.0.0", intentId: node.intent.intentId, revision: "1", originatingCharacterId: "originating-character", meaning: { effects: [{ conceptId: "concept-" + node.arguments[0]!.value.kind, arguments: [{ name: "destination", value: { kind: "parameter", parameter: "destination" } }] }], conditions: [], prohibitions: [] }, parameters: [{ name: "destination", kind: node.arguments[0]!.value.kind, required: true }] }));
  const binding: ActorPlanBinding = {
    type: "actorPlanBinding", version: "1.0.0", worldId, reference: "immutable-typed-artifact", qualificationRef: "qualified-domain",
    plan: { type: "adaptiveResolvedPlan", version: "1.0.0", planId: "plan", requestId: "request", characterId: "actor", dependencies, roots: nodes.map(node => node.occurrenceId), nodes },
    lease: { type: "adaptiveDecisionLease", version: "1.0.0", decisionId: "decision", requestId: "request", requestDigest: "request-digest", planId: "plan", planDigest: "plan-digest", identity, dependencies, authorityReceiptId: "authority-receipt", clockId: "request-clock", hostReceivedAtMs: 1000, issuedAtMs: 1001, expiresAtMs: 1250 },
    control: { requestId: "transaction", expectedRevision: 0, at: 1, lease: { authorityEpoch: 1, focusEpoch: control.view().focusEpoch, taskGeneration: 0, consentEpoch: 0, expiresAt: 10 }, goalSequence: null },
    commands: nodes.map(node => ({ occurrenceId: node.occurrenceId, commandId: "command-" + node.occurrenceId, targetRef: "typed-" + node.occurrenceId, target: body, phases: ["world-defined-phase"] })),
  };
  const context: ActorPlanPreparationContext = { enabled: true, current: { nowMs: 1100, clockId: "request-clock", requestDigest: "request-digest", planDigest: "plan-digest", identity, dependencies }, control: control.view(), definitions, qualification: { reference: "qualified-domain", decisionId: "decision", planDigest: "plan-digest", requestDigest: "request-digest", confidence: 0.9 } };
  return { binding, context, control, worldId };
}
function prepared(f: ReturnType<typeof fixture>) {
  const result = prepareActorPlanBinding(f.binding, f.context);
  expect(result.status).toBe("prepared");
  if (result.status !== "prepared") throw Error("fixture not prepared");
  return result;
}

describe("shared typed plan preparation", () => {
  it.each(["island", "orbital-station"])("retains every exact spatial value and repeated occurrence through actual Control in %s", worldId => {
    const f = fixture(worldId), original = structuredClone(f.binding), result = prepared(f);
    expect(result.binding).toEqual(original);
    expect(f.control.snapshot().actor.pending).toHaveLength(0);
    expect(result.input.operation.kind).toBe("commands");
    const applied = f.control.apply(result.input);
    expect(applied.status).toBe("accepted");
    if (applied.status !== "accepted") throw Error("not admitted");
    expect(Object.values(f.control.snapshot().work).map(work => work.targetRef)).toEqual(f.binding.commands.map(command => command.targetRef));
    expect(f.control.snapshot().actor.pending.map(item => item.command.intent)).toEqual(f.binding.plan.nodes.map(node => node.kind === "action" ? node.intent.intentId : "invalid"));
    expect(replayActorControl(options(worldId), [applied.record])).toEqual(f.control.snapshot());
    f.binding.commands[0]!.phases[0] = "mutated";
    expect(result.binding.commands[0]!.phases).toEqual(["world-defined-phase"]);
    expect(Object.isFrozen(result.binding.plan.nodes)).toBe(true);
    expect(Object.isFrozen(result.input)).toBe(true);
  });

  it("enforces 90% inclusively and the original 250ms deadline exclusively", () => {
    const f = fixture();
    for (const confidence of [0, 0.899999, NaN, Infinity]) {
      f.context.qualification!.confidence = confidence;
      expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("unqualified");
    }
    f.context.qualification!.confidence = 0.9;
    f.context.current = { ...f.context.current, nowMs: 1249.999 };
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("prepared");
    for (const nowMs of [1250, 1251]) {
      f.context.current = { ...f.context.current, nowMs };
      expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("stale");
    }
    const extended = fixture();
    extended.binding.lease = { ...extended.binding.lease, issuedAtMs: 1200, expiresAtMs: 1450 };
    expect(prepareActorPlanBinding(extended.binding, extended.context).status).toBe("invalid-binding");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });

  it.each(["observationRevision", "knowledgeRevision", "controlRevision", "revocationRevision", "registryRevision", "evidenceRevision", "templateRevision", "catalogueRevision", "experienceRevision", "worldRulesRevision", "interpreterRevision"] as const)("rejects changed authoritative %s before producing input", key => {
    const f = fixture();
    f.context.current = { ...f.context.current, dependencies: { ...f.context.current.dependencies, [key]: "changed" } };
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("stale");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });

  it("rejects another controller, character, context or request binding", () => {
    for (const change of [
      (f: ReturnType<typeof fixture>) => { f.context.current = { ...f.context.current, identity: { ...f.context.current.identity, characterId: "foreign" } }; },
      (f: ReturnType<typeof fixture>) => { f.context.control = { ...f.context.control, providerId: "new-controller" }; },
      (f: ReturnType<typeof fixture>) => { f.context.current = { ...f.context.current, requestDigest: "different-request" }; },
      (f: ReturnType<typeof fixture>) => { f.context.current = { ...f.context.current, clockId: "different-host-clock" }; },
      (f: ReturnType<typeof fixture>) => { f.context.control = { ...f.context.control, focusEpoch: f.context.control.focusEpoch + 1 }; },
    ]) {
      const f = fixture(); change(f);
      expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("stale");
    }
    const f = fixture();
    f.binding.commands[0]!.target = { ...f.binding.commands[0]!.target, contextId: "elsewhere" };
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("invalid-binding");
  });

  it("requires available semantic definitions and independently authenticated qualification", () => {
    for (const change of [
      (f: ReturnType<typeof fixture>) => { f.context.qualification = null; },
      (f: ReturnType<typeof fixture>) => { f.context.qualification!.reference = "foreign-receipt"; },
      (f: ReturnType<typeof fixture>) => { f.context.qualification!.planDigest = "different-plan"; },
      (f: ReturnType<typeof fixture>) => { f.context.qualification!.decisionId = "different-decision"; },
    ]) {
      const f = fixture(); change(f);
      expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("unqualified");
    }
    const f = fixture();
    f.context.definitions = f.context.definitions.slice(1);
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("unsupported");
    f.context.enabled = false;
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("disabled");
    const untrusted = fixture(), result = prepared(untrusted);
    expect(createActorControl(options("island")).apply(result.input).status).toBe("unauthorized");
  });

  it("never repairs malformed, omitted, reordered or aliased occurrence bindings", () => {
    for (const change of [
      (b: ActorPlanBinding) => { b.commands.reverse(); },
      (b: ActorPlanBinding) => { b.commands.pop(); },
      (b: ActorPlanBinding) => { b.commands[1]!.commandId = b.commands[0]!.commandId; },
      (b: ActorPlanBinding) => { b.commands[1]!.targetRef = b.commands[0]!.targetRef; },
      (b: ActorPlanBinding) => { b.commands[0]!.phases = []; },
      (b: ActorPlanBinding) => { b.plan = { ...b.plan, dependencies: { ...b.plan.dependencies, observationRevision: "old" } }; },
      (b: ActorPlanBinding) => { b.lease = { ...b.lease, planId: "other-plan" }; },
    ]) {
      const f = fixture(); change(f.binding);
      expect(() => parseActorPlanBinding(f.binding)).toThrow("invalid-actor-plan-binding");
      expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("invalid-binding");
    }
    const f = fixture();
    let invoked = false;
    Object.defineProperty(f.binding, "secret", { enumerable: true, get() { invoked = true; return "private-value"; } });
    expect(() => parseActorPlanBinding(f.binding)).toThrow("invalid-actor-plan-binding");
    expect(invoked).toBe(false);
  });

  it("rejects non-unit geometry, foreign world frames and unbound parameters without normalising", () => {
    for (const value of [
      { kind: "direction", frame: { coordinateSpace: "world", worldId: "island", observationRevision: "observation-1" }, vector: [2, 0, 0], units: "unit-vector" },
      { kind: "point", frame: { coordinateSpace: "world", worldId: "foreign", observationRevision: "observation-1" }, coordinates: [2, 3, 4], units: "metres" },
      { kind: "parameter", parameter: "destination" },
    ]) {
      const f = fixture(), raw = structuredClone(f.binding) as any;
      raw.plan.nodes[0].arguments[0].value = value;
      expect(prepareActorPlanBinding(raw, f.context).status).toBe("invalid-binding");
    }
  });

  it("retains actor-relative frames and named source/destination roles for a new world-defined action", () => {
    const f = fixture(), original = f.binding.plan.nodes[0]!;
    if (original.kind !== "action") throw Error("fixture action missing");
    const source: AdaptiveResolvedValue = { kind: "point", frame: { coordinateSpace: "actor-relative", worldId: "island", observationRevision: "observation-1", anchorEntityId: "body-entity" }, coordinates: [-0.25, 0.5, 1.75], units: "metres" };
    const destination: AdaptiveResolvedValue = { kind: "point", frame: { coordinateSpace: "world", worldId: "island", observationRevision: "observation-1" }, coordinates: [9, 8, 7], units: "metres" };
    const node = { ...original, intent: { intentId: "new-world-defined-intent", revision: "1" }, action: { actionId: "new-world-defined-action", revision: "1" }, arguments: [{ name: "destination", value: destination }, { name: "source", value: source }] };
    f.binding.plan = { ...f.binding.plan, nodes: [node, ...f.binding.plan.nodes.slice(1)] };
    f.context.definitions = [...f.context.definitions, { type: "adaptiveCanonicalIntent", version: "1.0.0", intentId: node.intent.intentId, revision: "1", originatingCharacterId: "creator-character", meaning: { effects: [{ conceptId: "new-world-defined-concept", arguments: [{ name: "source", value: { kind: "parameter", parameter: "source" } }, { name: "destination", value: { kind: "parameter", parameter: "destination" } }] }], conditions: [], prohibitions: [] }, parameters: [{ name: "source", kind: "point", required: true }, { name: "destination", kind: "point", required: true }] }];
    const result = prepared(f);
    expect(result.binding.plan.nodes[0]).toEqual(node);
    expect(f.control.apply(result.input).status).toBe("accepted");
    expect(f.control.snapshot().actor.pending[0]!.command.intent).toBe(node.intent.intentId);
    // This is an admitted DTO fixture, not natural-language recognition or proof
    // of the world's law/ability/knowledge permission for the invented action.
  });

  it("does not flatten delegation consent or partially admit siblings", () => {
    const f = fixture();
    f.binding.plan = { ...f.binding.plan, roots: ["delegate"], nodes: [{ kind: "delegate", occurrenceId: "delegate", executorCharacterId: "actor", delegateCharacterId: "other-actor", children: [...f.binding.plan.roots], consent: "granted", consentReceiptId: "unverified-receipt" }, ...f.binding.plan.nodes.map(node => ({ ...node, executorCharacterId: "other-actor" }))] };
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("unsupported");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });

  it("routes an already active delegated goal through Control's existing plan operation", () => {
    const f = fixture();
    const input: ActorControlInput = { type: "actorControlInput", version: "1.0.0", id: "goal", actorId: "actor", worldId: "island", expectedRevision: 0, at: 1, lease: f.binding.control.lease, operation: { kind: "command", commandKind: "delegate-goal", intent: "patrol", target: body, phases: [], targetRef: "region" } };
    const first = f.control.apply(input);
    expect(first.status).toBe("accepted");
    const activated = f.control.apply({ ...input, id: "activate", expectedRevision: f.control.view().revision, at: 2, operation: { kind: "activate-goal" } });
    expect(activated.status).toBe("accepted");
    f.binding.control = { ...f.binding.control, expectedRevision: f.control.view().revision, at: 3, goalSequence: f.control.view().activeGoal, lease: { ...f.binding.control.lease, taskGeneration: f.control.view().taskGeneration } };
    f.context.control = f.control.view();
    const result = prepared(f);
    expect(result.input.operation.kind).toBe("plan");
    expect(f.control.apply(result.input).status).toBe("accepted");
    expect(Object.values(f.control.snapshot().work).every(work => work.goalSequence === f.binding.control.goalSequence && work.origin === "delegated-ai")).toBe(true);
  });

  it("accepts a current plan and requires the final host transaction to reject later changes", () => {
    // Synthetic transactional contract fixture. This does not qualify a native
    // database, selected-character authentication or a real world effect guard.
    for (const scenario of ["current", "moved-target", "unknown-fact", "correction", "rollback", "expired", "artifact-substitution", "out-of-order"] as const) {
      const f = fixture(), proposed = prepared(f), before = f.control.snapshot();
      const durableArtifact = canonicalActorData(proposed.binding);
      let current = structuredClone(f.context.current), nativeRevision = before.actor.revision;
      const payload = structuredClone(proposed.binding);
      switch (scenario) {
        case "current": break;
        case "moved-target": current = { ...current, dependencies: { ...current.dependencies, observationRevision: "target-moved" } }; break;
        case "unknown-fact": current = { ...current, dependencies: { ...current.dependencies, knowledgeRevision: "fact-withdrawn" } }; break;
        case "correction": current = { ...current, dependencies: { ...current.dependencies, revocationRevision: "revocation-2", evidenceRevision: "corrected-2" } }; break;
        case "rollback":
          // Rolling a template pointer back never rolls back independent revocations.
          current = { ...current, dependencies: { ...current.dependencies, templateRevision: "templates-1", revocationRevision: "revocation-3" } }; break;
        case "expired": current = { ...current, nowMs: 1250 }; break;
        case "artifact-substitution": {
          const node = payload.plan.nodes[0]!;
          if (node.kind !== "action") throw Error("fixture action missing");
          payload.plan = { ...payload.plan, nodes: [{ ...node, arguments: [{ name: "destination", value: { kind: "entity", entityId: "different-target", revision: "target-1" } }] }, ...payload.plan.nodes.slice(1)] };
          break;
        }
        case "out-of-order": nativeRevision++; break;
      }
      let admissions = 0, committed = false;
      // Current world/native actor version and exact authenticated artifact are
      // checked inside the fixture's commit, rather than trusting an old read.
      if (nativeRevision === proposed.input.expectedRevision) {
        const checked = revalidatePreparedActorPlan(payload, proposed.input, JSON.parse(durableArtifact), { ...f.context, current });
        if (checked.status === "prepared") {
          const result = f.control.apply(checked.input);
          if (result.status === "accepted") { committed = true; admissions++; }
        }
      }
      const expected = scenario === "current";
      expect({ scenario, committed, admissions }).toEqual({ scenario, committed: expected, admissions: expected ? 1 : 0 });
      if (expected) {
        const after = f.control.snapshot();
        expect(after.actor.pending).toHaveLength(6);
        expect(f.control.apply(proposed.input).status).toBe("duplicate");
        expect(f.control.snapshot()).toEqual(after);
      } else expect(f.control.snapshot()).toEqual(before);
    }
  });

  it("revalidates the exact retained artifact and ordered input before actual Control acceptance", () => {
    const f = fixture(), previous = prepared(f), durable = structuredClone(previous.binding);
    // The host independently loaded durable from verified storage; no identifier or digest
    // supplied by the proposal can replace the whole stored artifact.
    const checked = revalidatePreparedActorPlan(previous.binding, previous.input, durable, f.context);
    expect(checked).toEqual(previous);
    expect(checked.status).toBe("prepared");
    if (checked.status !== "prepared") throw Error("not revalidated");
    const before = f.control.snapshot(), accepted = f.control.apply(checked.input);
    expect(accepted.status).toBe("accepted");
    if (accepted.status !== "accepted") throw Error("not accepted");
    expect(f.control.snapshot().actor.pending.map(item => item.command.intent)).toEqual([
      "intent-entity", "intent-point", "intent-region", "intent-direction", "intent-orientation", "intent-entity",
    ]);
    const after = f.control.snapshot();
    expect(replayActorControl(options(f.worldId), [accepted.record])).toEqual(after);
    expect(f.control.apply(checked.input).status).toBe("duplicate");
    expect(f.control.snapshot()).toEqual(after);
    expect(revalidatePreparedActorPlan(previous.binding, previous.input, durable, { ...f.context, control: f.control.view() }).status).toBe("stale");
    expect(before.actor.pending).toEqual([]);
  });

  it("rejects a substituted typed target, routing envelope, lease or command despite matching opaque identifiers", () => {
    const f = fixture(), previous = prepared(f), before = f.control.snapshot();
    const mutations: ((b: ActorPlanBinding) => void)[] = [
      b => {
        const node = b.plan.nodes[0]!;
        if (node.kind !== "action") throw Error("missing action");
        b.plan = { ...b.plan, nodes: [{ ...node, arguments: [{ name: "destination", value: { kind: "entity", entityId: "moved-target", revision: "target-1" } }] }, ...b.plan.nodes.slice(1)] };
      },
      b => { b.commands[0]!.targetRef = "forged-target"; },
      b => { b.commands[0]!.phases = ["unqualified-phase"]; },
      b => { b.control.lease.expiresAt += 100; },
      b => { b.control.requestId = "different-transaction"; },
    ];
    for (const mutate of mutations) {
      const tampered = structuredClone(previous.binding);mutate(tampered);
      expect(revalidatePreparedActorPlan(tampered, previous.input, previous.binding, f.context)).toEqual({ status: "invalid-binding", reasons: ["artifact-mismatch"] });
      expect(revalidatePreparedActorPlan(previous.binding, previous.input, tampered, f.context)).toEqual({ status: "invalid-binding", reasons: ["artifact-mismatch"] });
    }
    const input = structuredClone(previous.input);
    if (input.operation.kind !== "commands") throw Error("missing commands");
    input.operation.actions.reverse();
    expect(revalidatePreparedActorPlan(previous.binding, input, previous.binding, f.context)).toEqual({ status: "invalid-binding", reasons: ["command-mismatch"] });
    expect(f.control.snapshot()).toEqual(before);
  });

  it("refuses stale or unqualified final state and malformed proof without reading active getters", () => {
    const f = fixture(), previous = prepared(f), before = f.control.snapshot();
    const check = (context: ActorPlanPreparationContext) => revalidatePreparedActorPlan(previous.binding, previous.input, previous.binding, context);
    expect(check({ ...f.context, enabled: false }).status).toBe("disabled");
    expect(check({ ...f.context, qualification: null }).status).toBe("unqualified");
    expect(check({ ...f.context, definitions: [] }).status).toBe("unsupported");
    for (const key of ["observationRevision", "knowledgeRevision", "revocationRevision", "evidenceRevision"] as const) {
      expect(check({ ...f.context, current: { ...f.context.current, dependencies: { ...f.context.current.dependencies, [key]: "new-revision" } } }).status).toBe("stale");
    }
    expect(check({ ...f.context, current: { ...f.context.current, nowMs: 1250 } }).status).toBe("stale");
    for (const context of [{ ...f.context, control: { ...f.context.control, focusEpoch: 99 } }, { ...f.context, control: { ...f.context.control, consentEpoch: 99 } }]) expect(check(context).status).toBe("stale");
    let invoked = false;
    const malformed = Object.defineProperty({}, "type", { enumerable: true, get() { invoked = true;throw Error("getter"); } });
    for (const [candidate, input, artifact] of [[malformed, previous.input, previous.binding], [previous.binding, malformed, previous.binding], [previous.binding, previous.input, malformed], [null, previous.input, previous.binding]]) {
      expect(revalidatePreparedActorPlan(candidate, input, artifact, f.context)).toEqual({ status: "invalid-binding", reasons: ["invalid-final-proof"] });
    }
    expect(invoked).toBe(false);
    expect(f.control.snapshot()).toEqual(before);
  });

  it("bounds malformed envelopes and host definition sets without changing a good baseline", () => {
    const f = fixture();
    for (const raw of [null, [], { ...f.binding, version: "9.0.0" }, { ...f.binding, unexpected: true }, { ...f.binding, control: { ...f.binding.control, lease: { ...f.binding.control.lease, authorityEpoch: -1 } } }]) {
      expect(prepareActorPlanBinding(raw, f.context).status).toBe("invalid-binding");
    }
    f.context.definitions = Array.from({ length: 129 }, () => f.context.definitions[0]!);
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("unsupported");
    f.context.definitions = [null as any];
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("invalid-binding");
    expect(f.control.snapshot().actor.pending).toEqual([]);
  });

  it("rejects an unrepresentable canonical identifier without truncating it or admitting another intent", () => {
    const f = fixture(), node = f.binding.plan.nodes[0]!;
    if (node.kind !== "action") throw Error("fixture action missing");
    const longId = "i".repeat(129);
    f.binding.plan = { ...f.binding.plan, nodes: [{ ...node, intent: { intentId: longId, revision: "1" } }, ...f.binding.plan.nodes.slice(1)] };
    f.context.definitions = [...f.context.definitions, { ...f.context.definitions[0]!, intentId: longId }];
    expect(parseActorPlanBinding(f.binding).plan).toEqual(f.binding.plan);
    expect(prepareActorPlanBinding(f.binding, f.context).status).toBe("invalid-binding");
    expect(f.control.snapshot().actor.pending).toEqual([]);
    expect(f.binding.plan.nodes[0]).toEqual({ ...node, intent: { intentId: longId, revision: "1" } });
  });

  it("bundles only pure shared helpers for isolated browser-compatible ESM and CJS", async () => {
    const f = fixture(), directory = mkdtempSync(join(tmpdir(), "actor-plan-portable-"));
    try { for (const format of ["esm", "cjs"] as const) {
      const result = await build({ entryPoints: ["src/actor-plans.ts"], bundle: true, platform: "browser", format, target: "es2022", write: false, metafile: true, logLevel: "silent" });
      const included = Object.values(result.metafile!.outputs).flatMap(output => Object.entries(output.inputs).filter(([, part]) => part.bytesInOutput > 0).map(([name]) => name));
      expect(included.some(name => name.includes("adaptive-intent.validation"))).toBe(true);
      expect(included.filter(name => /(?:node_modules\/(?:react|@plasius\/(?:profile|entity-manager|translations|error))\/)|(?:\/platform\/)|(?:chatWithAI)|(?:\/components\/)/.test(name))).toEqual([]);
      expect(Object.values(result.metafile!.outputs).flatMap(output => output.imports)).toEqual([]);
      const code = result.outputFiles[0]!.text;
      const target = join(directory, "actor-plans." + (format === "esm" ? "mjs" : "cjs"));
      writeFileSync(target, code);
      // Fresh actual runtimes supply native structuredClone/TextEncoder. A VM
      // lacking those web APIs is not a supported browser or Node environment.
      // No inherited credentials, network calls or runtime imports are allowed.
      const before = format === "esm"
        ? "import{readFileSync}from'node:fs';import assert from'node:assert/strict';import{pathToFileURL}from'node:url';import{registerHooks}from'node:module';const target=pathToFileURL(process.argv[1]).href;registerHooks({resolve(id,context,next){if(id!==target)throw Error('Unexpected runtime import');return next(id,context)}});const api=await import(target);"
        : "const{readFileSync}=require('node:fs');const assert=require('node:assert/strict');const M=require('node:module');const target=process.argv[1];const load=M._load;M._load=function(id,...args){if(id!==target)throw Error('Unexpected runtime import');return load.call(this,id,...args)};const api=require(target);";
      const child = spawnSync(process.execPath, [...(format === "esm" ? ["--input-type=module"] : []), "-e", "globalThis.fetch=()=>{throw Error('Unexpected network call')};" + before + "const raw=JSON.parse(readFileSync(0,'utf8'));const parsed=api.parseActorPlanBinding(raw);assert.deepEqual(parsed,raw);assert(Object.isFrozen(parsed));", target], { input: JSON.stringify(f.binding), encoding: "utf8", env: {}, timeout: 5000 });
      expect(child.status, child.stderr).toBe(0);
    } } finally { rmSync(directory, { recursive: true, force: true }); }
  });

  it("qualifies standalone private declarations without a downstream AI, Node or UI dependency", () => {
    const child = spawnSync(process.execPath, ["tests/fixtures/actor-plan-declarations.mjs"], { encoding: "utf8", env: {}, timeout: 12000 });
    expect(child.status, child.stderr || child.error?.message).toBe(0);
    expect(JSON.parse(child.stdout)).toEqual({ formats: ["esm", "cjs"], diagnostics: 0, externalSources: 0 });
  }, 15000);
});
