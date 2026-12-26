import { expect, it } from "vitest";
import { isActorData, copyActorData, canonicalActorData } from "../src/actor-data.js";

it("copies bounded plain JSON and canonicalizes object keys without changing array order", () => {
  const original = { b: [2, 1, null], a: { value: true, text: "fixture" } }, result = copyActorData(original);
  expect(result).toEqual(original);expect(result).not.toBe(original);result.b[0] = 0;expect(original.b[0]).toBe(2);
  expect(canonicalActorData({ b: 2, a: 1 })).toBe('{"a":1,"b":2}');
  expect(copyActorData(Object.assign(Object.create(null), { value: "safe" }))).toEqual({ value: "safe" });
});
it("rejects active/non-JSON values without invoking serialization hooks or accessors", () => {
  let calls = 0;const getter = Object.defineProperty({}, "value", { enumerable: true, get() { calls++;return 1; } });
  const hidden = Object.defineProperty([], "toJSON", { value() { calls++;return []; } });
  const inherited = Object.setPrototypeOf([1], { toJSON() { calls++;return [1]; } });
  const cycle: { self?: unknown } = {};cycle.self = cycle;
  for (const value of [getter, hidden, inherited, cycle, new Date(), undefined, 1n, Symbol("fixture"), () => 1, NaN, Infinity, [undefined], Array(2), Object.assign([1], { extra: 2 }), { [Symbol("hidden")]: 1 }]) {
    expect(isActorData(value)).toBe(false);expect(() => copyActorData(value)).toThrow("invalid-actor-json");
  }
  expect(calls).toBe(0);
});
it("enforces depth, member and serialized byte limits", () => {
  let nested: unknown = null;for (let i = 0; i < 18; i++) nested = { next: nested };
  expect(isActorData(nested)).toBe(false);expect(isActorData(Array(20001).fill(1))).toBe(false);
  expect(() => copyActorData("x".repeat(300000))).toThrow("state-too-large");
});
