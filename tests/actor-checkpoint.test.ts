import { expect, it } from "vitest";
import { createActorFoundation } from "../src/actor-foundation.js";
import { parseActorCheckpoint } from "../src/actor-checkpoint.js";
import { createActorControl, restoreActorControl } from "../src/actor-control.js";
import { canonicalActorData } from "../src/actor-data.js";

const body = { embodimentId: "body", contextId: "present" }, signal = { embodimentId: "signal", contextId: "elsewhere" };
const options = () => ({ actorId: "actor", worldId: "island", rulesVersion: "v1", continuityRef: "continuity", authority: { providerId: "player", kind: "player" as const, epoch: 1 },
  embodiments: [{ id: "body", kind: "physical" as const }, { id: "signal", kind: "nonphysical" as const }], contexts: ["present", "elsewhere"], bindings: [body, signal], initialFocus: body, queueLimit: 4, revisionRequired: true });
it("restores canonical JSON object-key order without changing actor state or accepted FIFO", () => {
  const config = options(), actor = createActorFoundation(config), view = actor.view();
  expect(actor.submit({ type: "actorCommand", version: "1.0.0", commandId: "first", actorId: config.actorId, providerId: "player", authorityEpoch: 1, focusEpoch: view.focusEpoch,
    ...body, kind: "direct-action", intent: "inspect", expectedRevision: 0 }).status).toBe("accepted");
  const saved = actor.snapshot(), reordered = JSON.parse(canonicalActorData(saved));
  expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(saved));
  const restored = parseActorCheckpoint(config, reordered);expect(restored).toEqual(saved);expect(reordered).toEqual(saved);
  restored.pending.length = 0;expect(reordered.pending).toHaveLength(1);
});
it("accepts canonical storage ordering through composed control restore", () => {
  const config = { actor: options(), policyVersion: "fixture-v1", completionProviderId: "completion" }, control = createActorControl(config);
  const saved = control.snapshot(), reordered = JSON.parse(canonicalActorData(saved));
  expect(restoreActorControl(config, reordered).snapshot()).toEqual(saved);
});
it("still rejects changed declared topology, array ordering and extra fields", () => {
  const config = options(), saved = createActorFoundation(config).snapshot();
  const changes = [
    (s: typeof saved) => { s.embodiments.reverse(); },
    (s: typeof saved) => { s.contexts.reverse(); },
    (s: typeof saved) => { s.bindings.reverse(); },
    (s: typeof saved) => { Object.assign(s.embodiments[0]!, { unknown: true }); },
    (s: typeof saved) => { s.bindings[0]!.contextId = "elsewhere"; }
  ];
  for (const change of changes) { const candidate = structuredClone(saved);change(candidate);expect(() => parseActorCheckpoint(config, candidate)).toThrow("invalid-actor-snapshot"); }
});
it("rejects serialization hooks before execution at the private checkpoint boundary", () => {
  const config = options(), saved = createActorFoundation(config).snapshot();let calls = 0;
  const trap = Object.setPrototypeOf([...saved.embodiments], { toJSON() { calls++;return saved.embodiments; } });
  expect(() => parseActorCheckpoint(config, { ...saved, embodiments: trap })).toThrow("invalid-actor-snapshot");expect(calls).toBe(0);
});
