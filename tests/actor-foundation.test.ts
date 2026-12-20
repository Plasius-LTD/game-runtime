import { describe, expect, it } from "vitest";
import {
  createActorFoundation,
  createActorPorts,
  type ActorCommand,
  type ActorFoundationOptions,
  type ActorView,
} from "../src/actor-foundation.js";

const worlds = [
  { id: "island", physical: "traveller", other: "dream-form", present: "coast", alternate: "dream", action: "walk" },
  { id: "station", physical: "robot", other: "signal", present: "bay", alternate: "mesh", action: "inspect" },
] as const;

function setup(world = worlds[0] as (typeof worlds)[number], kind: "player" | "npc" | "script" = "player") {
  const primary = { embodimentId: world.physical, contextId: world.present };
  const alternate = { embodimentId: world.other, contextId: world.alternate };
  const options: ActorFoundationOptions = {
    actorId: "one-actor", worldId: world.id, rulesVersion: "fixture-1", continuityRef: "private-record",
    authority: { providerId: "provider", epoch: 1, kind },
    embodiments: [{ id: world.physical, kind: "physical" }, { id: world.other, kind: "nonphysical" }],
    contexts: [world.present, world.alternate], bindings: [primary, alternate],
    initialFocus: kind === "player" ? primary : null, queueLimit: 4,
  };
  const actor = createActorFoundation(options);
  const intent = (overrides: Partial<ActorCommand> = {}): ActorCommand => {
    const { actorId, providerId, authorityEpoch, focusEpoch } = actor.view();
    return {
      type: "actorCommand", version: "1.0.0", commandId: "first", actorId, providerId, authorityEpoch,
      focusEpoch: kind === "player" ? focusEpoch : 0, ...primary,
      kind: "direct-action", intent: world.action, ...overrides,
    };
  };
  return { actor, intent, options, primary, alternate };
}

describe("portable actor foundation", () => {
  it.each(worlds)("uses the same command boundary and actor identity in the $id world", (world) => {
    const { actor, intent, alternate, primary } = setup(world);
    expect(actor.snapshot().embodiments.map(({ kind }) => kind)).toEqual(["physical", "nonphysical"]);
    expect(actor.view()).toMatchObject({ actorId: "one-actor", focus: primary });
    expect(actor.view()).not.toHaveProperty("continuityRef");
    expect(actor.view()).not.toHaveProperty("embodiments");

    const initial = intent();
    expect(actor.submit(initial)).toEqual({ status: "accepted", sequence: 1 });
    expect(actor.moveFocus(1, alternate)).toEqual({ status: "changed", focusEpoch: 2 });
    expect(actor.submit(intent({ commandId: "queued", ...alternate, kind: "delegate-goal" }))).toEqual({
      status: "accepted", sequence: 3,
    });

    expect(actor.moveFocus(2, primary)).toEqual({ status: "changed", focusEpoch: 3 });
    expect(actor.submit({ ...initial, commandId: "late" })).toEqual({ status: "stale-focus" });
    expect(actor.snapshot()).toMatchObject({ actorId: "one-actor", continuityRef: "private-record" });
    expect(actor.snapshot().pending.map(({ command }) => command.commandId)).toEqual(["first", "queued"]);
  });

  it.each(["player", "npc", "script"] as const)("admits semantic intent from a %s provider without a different actor model", (kind) => {
    const { actor, intent } = setup(worlds[1], kind);
    const parseText = (s: string) => intent({ intent: s.trim(), commandId: "typed" });
    const interpretTranscript = (s: string) => intent({ intent: s.trim(), commandId: "spoken" });
    expect(actor.submit(parseText("inspect"))).toEqual({ status: "accepted", sequence: 1 });
    expect(actor.submit(interpretTranscript(" inspect "))).toEqual({ status: "accepted", sequence: 2 });
    const [text, voice] = actor.snapshot().pending.map(({ command }) => command);
    const semantic = ({ kind: k, intent: i }: ActorCommand) => ({ kind: k, intent: i });
    expect(semantic(text!)).toEqual(semantic(voice!));
  });

  it("rejects invalid, unauthorized, stale and out-of-context input without mutating the actor", () => {
    const { actor, intent, alternate } = setup();
    const before = actor.snapshot();
    for (const malformed of [
      null, [], { ...intent(), type: undefined }, { ...intent(), version: "2.0.0" },
      { ...intent(), extra: true }, { ...intent(), intent: "" }, { ...intent(), authorityEpoch: NaN },
      { ...intent(), focusEpoch: undefined }, { ...intent(), expectedRevision: "0" },
      { ...intent(), kind: "wake" }, { ...intent(), intent: "  " },
    ]) expect(actor.submit(malformed), JSON.stringify(malformed)).toEqual({ status: "invalid-command" });
    expect(actor.submit(intent({ actorId: "another-actor" }))).toEqual({ status: "wrong-actor" });
    expect(actor.submit(intent({ providerId: "other-provider" }))).toEqual({ status: "stale-authority" });
    expect(actor.submit(intent({ authorityEpoch: 0 }))).toEqual({ status: "stale-authority" });
    expect(actor.submit(intent({ expectedRevision: 1 }))).toEqual({ status: "revision-conflict" });
    expect(actor.submit(intent({ ...alternate }))).toEqual({ status: "invalid-target" });
    expect(actor.submit(intent({ contextId: "unbound" }))).toEqual({ status: "invalid-target" });
    expect(actor.snapshot()).toEqual(before);
  });

  it("preserves distinct repeats, rejects retries and bounds staged admissions", () => {
    const { actor, intent } = setup();
    const first = intent({ expectedRevision: 0 });
    expect(actor.submit(first)).toEqual({ status: "accepted", sequence: 1 });
    expect(actor.submit(first)).toEqual({ status: "duplicate-command" });
    for (let index = 2; index <= 4; index++) {
      expect(actor.submit(intent({ commandId: `input-${index}` }))).toEqual({ status: "accepted", sequence: index });
    }
    expect(actor.submit(intent({ commandId: "one-too-many" }))).toEqual({ status: "queue-full" });
    expect(actor.snapshot().pending).toHaveLength(4);
  });

  it("allows one player focus, rejects unbound transfers and detaches caller-owned data", () => {
    const { actor, intent, primary, alternate } = setup();
    expect(actor.moveFocus(0, alternate)).toEqual({ status: "stale-focus" });
    expect(actor.moveFocus(1, { ...primary, contextId: "unbound" })).toEqual({ status: "invalid-target" });
    expect(actor.moveFocus(1, primary)).toEqual({ status: "changed", focusEpoch: 1 });
    expect(actor.submit(intent({ expectedRevision: 0 }))).toEqual({ status: "accepted", sequence: 1 });
    const snapshot = actor.snapshot();
    (snapshot.pending[0]!.command as { intent: string }).intent = "tampered";
    expect(actor.snapshot().pending[0]!.command.intent).toBe("walk");
    expect(actor.moveFocus(1, null)).toEqual({ status: "changed", focusEpoch: 2 });
    expect(actor.view().focus).toBeNull();
    expect(actor.submit(intent())).toEqual({ status: "invalid-target" });
    const { actor: npc } = setup(worlds[0], "npc");
    expect(npc.moveFocus(1, primary)).toEqual({ status: "not-player-controlled" });
  });

  it("rejects duplicate, invalid and incompatible foundation bindings", () => {
    const { options, primary } = setup();
    for (const input of [
      { ...options, actorId: "" }, { ...options, queueLimit: 0 },
      { ...options, contexts: ["coast", "coast"] }, { ...options, embodiments: [] },
      { ...options, bindings: [primary, primary] },
      { ...options, bindings: [{ ...primary, embodimentId: "unbound" }] },
      { ...options, initialFocus: { ...primary, contextId: "unbound" } },
      { ...options, authority: { ...options.authority, kind: "npc" as const } },
    ]) expect(() => createActorFoundation(input)).toThrow("invalid-actor-foundation");
  });

  it("isolates optional adapters, reports failure and leaves continuity and admissions intact", async () => {
    const { actor, intent } = setup();
    const ports = createActorPorts<(view: ActorView) => Promise<string>>();
    expect(actor.submit(intent())).toMatchObject({ status: "accepted" });
    const before = actor.snapshot();
    const ask = () => ports.call("analyst", (analyze) => analyze(actor.view()));
    await expect(ask()).resolves.toEqual({ status: "unavailable", reason: "missing" });
    ports.attach("analyst", async () => { throw new Error("private diagnostic"); });
    await expect(ask()).resolves.toEqual({ status: "unavailable", reason: "failed" });
    ports.attach("analyst", async ({ actorId }) => actorId);
    await expect(ask()).resolves.toEqual({ status: "available", value: "one-actor" });
    ports.detach("analyst");
    await expect(ask()).resolves.toEqual({ status: "unavailable", reason: "missing" });
    expect(actor.snapshot()).toEqual(before);
  });
});
