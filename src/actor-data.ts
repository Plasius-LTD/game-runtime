import { serializeState } from "./contracts.js";

/** Source-private bounded JSON boundary shared by actor reducers. */
export function isActorData(value: unknown, seen = new Set<object>(), depth = 0): boolean {
  if (depth > 16) return false;
  if (value === null || typeof value === "string" || typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value !== "object" || seen.has(value)) return false;
  const array = Array.isArray(value), prototype = Object.getPrototypeOf(value);
  if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) return false;
  const keys = Object.keys(value), descriptors = Object.getOwnPropertyDescriptors(value);
  if (keys.length > 20000 || Object.getOwnPropertySymbols(value).length
    || array && (keys.length !== value.length || keys.some((key, index) => key !== String(index)))) return false;
  if (Object.keys(descriptors).some(key => !(array && key === "length") && (!descriptors[key]!.enumerable || !Object.hasOwn(descriptors[key]!, "value")))) return false;
  seen.add(value);
  const valid = keys.every(key => isActorData(descriptors[key]!.value, seen, depth + 1));
  seen.delete(value);
  return valid;
}
/** Detach plain JSON without invoking custom serializers, accessors or class hooks. */
export function copyActorData<T>(value: T): T {
  if (!isActorData(value)) throw new TypeError("invalid-actor-json");
  return JSON.parse(serializeState(value)) as T;
}
/** Exact deterministic descriptor; not an authentication token or cryptographic proof. */
export function canonicalActorData(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalActorData).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return "{" + Object.keys(object).sort().map(key => JSON.stringify(key) + ":" + canonicalActorData(object[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
