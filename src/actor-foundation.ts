import { createSchema, field } from "@plasius/schema";

/** Provisional source-only actor contracts. Keep these out of package exports. */
export interface ActorTarget {
  readonly embodimentId: string;
  readonly contextId: string;
}

/** Single intentional decision provider, independent of forms and experience focus. */
export interface ActorAuthority {
  readonly providerId: string;
  readonly epoch: number;
  readonly kind: "player" | "npc" | "script";
}

/** Configuration supplied by the trusted host, with no MCC rules or services. */
export interface ActorFoundationOptions {
  readonly actorId: string;
  readonly worldId: string;
  readonly rulesVersion: string;
  readonly continuityRef: string;
  readonly authority: ActorAuthority;
  readonly embodiments: readonly { readonly id: string; readonly kind: "physical" | "nonphysical" }[];
  readonly contexts: readonly string[];
  readonly bindings: readonly ActorTarget[];
  readonly initialFocus: ActorTarget | null;
  readonly queueLimit: number;
  /** Internal policy used by the persistent public boundary. */
  readonly revisionRequired?: boolean;
}

/** Same semantic input envelope for player, NPC and scripted providers. */
export interface ActorCommand extends ActorTarget {
  readonly type: "actorCommand";
  readonly version: "1.0.0";
  readonly commandId: string;
  readonly actorId: string;
  readonly providerId: string;
  readonly authorityEpoch: number;
  readonly focusEpoch: number;
  readonly expectedRevision?: number;
  readonly kind: "direct-action" | "delegate-goal";
  readonly intent: string;
}

/** Minimal command routing view; excludes storage references, world facts and other forms. */
export interface ActorView {
  readonly actorId: string;
  readonly providerId: string;
  readonly authorityEpoch: number;
  readonly focusEpoch: number;
  readonly focus: ActorTarget | null;
  readonly revision: number;
}

/** Validated restoration seed; not part of the supported package surface. */
export interface ActorFoundationRestoreState {
  readonly revision: number;
  readonly focusEpoch: number;
  readonly focus: ActorTarget | null;
  readonly seenCommandIds: readonly string[];
  readonly pending: readonly { readonly sequence: number; readonly command: ActorCommand }[];
}

/** A host receipt settles admission, never executes a world action. */
export type ActorSettlement =
  | { readonly status: "settled"; readonly revision: number }
  | { readonly status: "invalid-settlement" | "empty" | "not-head" | "revision-conflict" | "stale-authority" | "stale-focus" | "sequence-exhausted" };

/** Structured outcome of staging a command. Acceptance is not dispatch or an effect. */
export type ActorAdmission =
  | { readonly status: "accepted"; readonly sequence: number }
  | { readonly status:
      "invalid-command" | "wrong-actor" | "stale-authority" | "stale-focus" | "revision-conflict"
      | "invalid-target" | "duplicate-command" | "queue-full" | "sequence-exhausted" };

/** Outcome from changing the host-authorized focus binding. */
export type ActorFocusChange =
  | { readonly status: "changed"; readonly focusEpoch: number }
  | { readonly status: "stale-focus" | "invalid-target" | "not-player-controlled" | "sequence-exhausted" };

const isId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,63}$/.test(value);
const isCounter = (value: number) => Number.isSafeInteger(value) && value >= 0;
const id = () => field.string().min(1).max(64).validator(isId);
const counter = () => field.number().validator(isCounter);
const commandSchema = createSchema({
  commandId: id(), actorId: id(), providerId: id(), contextId: id(), embodimentId: id(),
  authorityEpoch: counter(), focusEpoch: counter(), expectedRevision: counter().optional(),
  kind: field.string().enum(["direct-action", "delegate-goal"]),
  intent: field.string().min(1).max(128).validator((value) => value.trim() === value),
}, "actorCommand", {
  version: "1.0.0", identity: "exact", unknownFields: "reject",
  schemaValidator: (_value, context) => context?.wasProvided("type") === true && context.wasProvided("version"),
});

// Reject incompatible transport identities before the shared schema applies defaults.
const envelopeKeys = new Set([
  "type", "version", "commandId", "actorId", "providerId", "contextId", "embodimentId",
  "authorityEpoch", "focusEpoch", "expectedRevision", "kind", "intent",
]);
export function parseActorCommand(raw: unknown): ActorCommand | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  if (!Object.hasOwn(candidate, "type") || !Object.hasOwn(candidate, "version")
    || candidate.type !== "actorCommand" || candidate.version !== "1.0.0"
    || Object.keys(candidate).some((key) => !envelopeKeys.has(key))) return null;
  const ids = [candidate.commandId, candidate.actorId, candidate.providerId, candidate.contextId, candidate.embodimentId];
  if (!ids.every(isId) || typeof candidate.intent !== "string" || candidate.intent.length === 0 || candidate.intent.length > 128
    || (candidate.kind !== "direct-action" && candidate.kind !== "delegate-goal")
    || typeof candidate.authorityEpoch !== "number" || typeof candidate.focusEpoch !== "number"
    || (candidate.expectedRevision !== undefined && typeof candidate.expectedRevision !== "number")) return null;
  const parsed = commandSchema.validate(candidate);
  return parsed.valid && parsed.value ? parsed.value as unknown as ActorCommand : null;
}

const invalidOptions = () => { throw new TypeError("invalid-actor-foundation"); };
const bindingKey = ({ embodimentId, contextId }: ActorTarget) => `${embodimentId}/${contextId}`;
const sameTarget = (left: ActorTarget | null, right: ActorTarget | null) =>
  left?.embodimentId === right?.embodimentId && left?.contextId === right?.contextId;

/**
 * Isolate identity, form references, focus and staged admission in a headless fixture.
 * Callers authenticate the provider and authorize host lifecycle inputs independently.
 * This entry point never executes an adapter, commits a world effect or generates authority.
 */
export function createActorFoundation(options: ActorFoundationOptions, restored?: ActorFoundationRestoreState) {
  const { actorId, worldId, rulesVersion, continuityRef, queueLimit } = options;
  const revisionRequired = options.revisionRequired ?? false;
  const receiptLimit = Math.max(16, queueLimit * 2);
  const { providerId, epoch, kind } = options.authority;
  let authority = { providerId, epoch, kind };
  if (![actorId, worldId, rulesVersion, continuityRef, authority.providerId].every(isId)
    || !isCounter(authority.epoch) || !["player", "npc", "script"].includes(authority.kind)
    || !isCounter(queueLimit) || queueLimit < 1 || queueLimit > 4096 || typeof revisionRequired !== "boolean") invalidOptions();
  if (options.embodiments.length < 1 || options.embodiments.length > 256
    || options.contexts.length < 1 || options.contexts.length > 256
    || options.bindings.length < 1 || options.bindings.length > 4096) invalidOptions();

  const embodiments = options.embodiments.map(({ id: formId, kind }) => ({ id: formId, kind }));
  const contexts = [...options.contexts];
  const formIds = new Set(embodiments.map(({ id: formId }) => formId));
  const contextIds = new Set(contexts);
  if (formIds.size !== embodiments.length || ![...formIds].every(isId)
    || embodiments.some(({ kind }) => kind !== "physical" && kind !== "nonphysical")
    || contextIds.size !== contexts.length || !contexts.every(isId)) invalidOptions();

  const bindings = new Set<string>();
  const targetBindings = options.bindings.map(({ embodimentId, contextId }) => ({ embodimentId, contextId }));
  for (const binding of targetBindings) {
    const key = bindingKey(binding);
    if (!formIds.has(binding.embodimentId) || !contextIds.has(binding.contextId) || bindings.has(key)) invalidOptions();
    bindings.add(key);
  }
  let focus = options.initialFocus === null ? null : {
    embodimentId: options.initialFocus.embodimentId, contextId: options.initialFocus.contextId,
  };
  if (focus !== null && (authority.kind !== "player" || !bindings.has(bindingKey(focus)))) invalidOptions();
  let focusEpoch = restored?.focusEpoch ?? (authority.kind === "player" ? 1 : 0);
  let revision = restored?.revision ?? 0;
  if (restored) focus = restored.focus && { ...restored.focus };
  const seen = new Set<string>(restored?.seenCommandIds ?? []);
  const pending: { sequence: number; command: ActorCommand }[] = (restored?.pending ?? []).map((entry) => ({ sequence: entry.sequence, command: { ...entry.command } }));

  function trimReceipts() {
    if (seen.size <= receiptLimit) return;
    const queued = new Set(pending.map(({ command }) => command.commandId));
    for (const receipt of seen) {
      if (!queued.has(receipt)) seen.delete(receipt);
      if (seen.size <= receiptLimit) break;
    }
  }

  function submit(raw: unknown): ActorAdmission {
    const command = parseActorCommand(raw);
    if (!command) return { status: "invalid-command" };
    if (command.actorId !== actorId) return { status: "wrong-actor" };
    if (command.providerId !== authority.providerId || command.authorityEpoch !== authority.epoch) {
      return { status: "stale-authority" };
    }
    if (command.focusEpoch !== focusEpoch) return { status: "stale-focus" };
    if (!bindings.has(bindingKey(command)) || (authority.kind === "player" && !sameTarget(command, focus))) {
      return { status: "invalid-target" };
    }
    if (seen.has(command.commandId)) return { status: "duplicate-command" };
    if ((revisionRequired || command.expectedRevision !== undefined) && command.expectedRevision !== revision) return { status: "revision-conflict" };
    if (pending.length === queueLimit) return { status: "queue-full" };
    if (!isCounter(revision + 1)) return { status: "sequence-exhausted" };

    const sequence = ++revision;
    seen.add(command.commandId);
    pending.push({ sequence, command });
    trimReceipts();
    return { status: "accepted", sequence };
  }

  function moveFocus(expectedEpoch: number, target: ActorTarget | null): ActorFocusChange {
    if (authority.kind !== "player") return { status: "not-player-controlled" };
    if (expectedEpoch !== focusEpoch) return { status: "stale-focus" };
    if (target !== null && !bindings.has(bindingKey(target))) return { status: "invalid-target" };
    if (sameTarget(focus, target)) return { status: "changed", focusEpoch };
    if (!isCounter(revision + 1) || !isCounter(focusEpoch + 1)) return { status: "sequence-exhausted" };
    focus = target === null ? null : { embodimentId: target.embodimentId, contextId: target.contextId };
    revision++;
    return { status: "changed", focusEpoch: ++focusEpoch };
  }

  function view(): ActorView {
    return { actorId, providerId: authority.providerId, authorityEpoch: authority.epoch, focusEpoch, revision, focus: focus && { ...focus } };
  }

  /** Trusted lifecycle primitive. Host/control policy authorizes the incoming provider independently. */
  function transferAuthority(request: {
    expectedRevision: number; expectedAuthorityEpoch: number; expectedFocusEpoch: number;
    providerId: string; kind: ActorAuthority["kind"]; target: ActorTarget | null;
  }): { status: "changed"; revision: number; authorityEpoch: number; focusEpoch: number }
    | { status: "revision-conflict" | "stale-authority" | "stale-focus" | "invalid-authority" | "invalid-target" | "sequence-exhausted" } {
    if (!isId(request.providerId) || !["player", "npc", "script"].includes(request.kind)) return { status: "invalid-authority" };
    if (request.expectedRevision !== revision) return { status: "revision-conflict" };
    if (request.expectedAuthorityEpoch !== authority.epoch) return { status: "stale-authority" };
    if (request.expectedFocusEpoch !== focusEpoch) return { status: "stale-focus" };
    if (request.target !== null && (request.kind !== "player" || !bindings.has(bindingKey(request.target)))) return { status: "invalid-target" };
    if (!isCounter(revision + 1) || !isCounter(authority.epoch + 1) || !isCounter(focusEpoch + 1)) return { status: "sequence-exhausted" };
    authority = { providerId: request.providerId, kind: request.kind, epoch: authority.epoch + 1 };
    focus = request.target && { embodimentId: request.target.embodimentId, contextId: request.target.contextId };
    revision++;focusEpoch++;
    return { status: "changed", revision, authorityEpoch: authority.epoch, focusEpoch };
  }

  /** Internal metadata revision, never a world effect or a public authority grant. */
  function touch(expectedRevision: number): { status: "changed"; revision: number } | { status: "revision-conflict" | "sequence-exhausted" } {
    if (expectedRevision !== revision) return { status: "revision-conflict" };
    if (!isCounter(revision + 1)) return { status: "sequence-exhausted" };
    return { status: "changed", revision: ++revision };
  }

  /** Internal retirement after the controller validates an issued operation's authoritative receipt. */
  function retire(sequence: number, expectedRevision: number): ActorSettlement {
    if (!isCounter(sequence) || sequence < 1 || !isCounter(expectedRevision)) return { status: "invalid-settlement" };
    if (expectedRevision !== revision) return { status: "revision-conflict" };
    const head = pending[0];
    if (!head) return { status: "empty" };
    if (head.sequence !== sequence) return { status: "not-head" };
    if (!isCounter(revision + 1)) return { status: "sequence-exhausted" };
    pending.shift();trimReceipts();
    return { status: "settled", revision: ++revision };
  }

  function settle(sequence: number, expectedRevision: number, disposition: "committed" | "cancelled"): ActorSettlement {
    if (!isCounter(sequence) || sequence < 1 || !isCounter(expectedRevision) || !["committed", "cancelled"].includes(disposition)) return { status: "invalid-settlement" };
    if (expectedRevision !== revision) return { status: "revision-conflict" };
    const head = pending[0];
    if (!head) return { status: "empty" };
    if (head.sequence !== sequence) return { status: "not-head" };
    if (disposition === "committed") {
      if (head.command.providerId !== authority.providerId || head.command.authorityEpoch !== authority.epoch) return { status: "stale-authority" };
      if (head.command.focusEpoch !== focusEpoch || authority.kind === "player" && !sameTarget(head.command, focus)) return { status: "stale-focus" };
    }
    return retire(sequence, expectedRevision);
  }

  function snapshot() {
    return {
      version: "1.0.0" as const, revisionRequired, receiptLimit, queueLimit,
      actorId, worldId, rulesVersion, continuityRef, revision, authority: { ...authority },
      focusEpoch, focus: focus && { ...focus }, contexts: [...contexts],
      embodiments: embodiments.map((form) => ({ ...form })),
      bindings: targetBindings.map((target) => ({ ...target })),
      pending: pending.map(({ sequence, command }) => ({ sequence, command: { ...command } })),
      seenCommandIds: [...seen],
    };
  }

  return { submit, moveFocus, view, snapshot, settle, transferAuthority, touch, retire };
}

/** Separately attachable service categories; adapters run only in the host. */
export type ActorPortName = "analyst" | "control" | "animation" | "chat" | "memory" | "learning";

/** Safe finite results; diagnostics and actor/world authority stay with the host. */
export type ActorPortFailure = "missing" | "failed" | "timed-out" | "cancelled" | "replaced" | "busy";

/** Host adapter lookup and bounded failure isolation; this object does not hold actor state. */
export function createActorPorts<T>(policy: { timeoutMs?: number; maxActive?: number } = {}) {
  const timeoutMs = policy.timeoutMs ?? 1000;
  const maxActive = policy.maxActive ?? 8;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000
    || !Number.isSafeInteger(maxActive) || maxActive < 1 || maxActive > 256) {
    throw new TypeError("invalid-actor-port-policy");
  }
  const services = new Map<ActorPortName, { port: T; lifetime: AbortController }>();
  let active = 0;
  return {
    attach(key: ActorPortName, port: T) {
      services.get(key)?.lifetime.abort();
      services.set(key, { port, lifetime: new AbortController() });
    },
    detach(key: ActorPortName) { services.get(key)?.lifetime.abort(); services.delete(key); },
    async call<R>(key: ActorPortName, invoke: (port: T, signal: AbortSignal) => R | Promise<R>, signal?: AbortSignal): Promise<
      | { readonly status: "available"; readonly value: R }
      | { readonly status: "unavailable"; readonly reason: ActorPortFailure }
    > {
      const unavailable = (reason: ActorPortFailure) => ({ status: "unavailable" as const, reason });
      if (signal?.aborted) return unavailable("cancelled");
      const service = services.get(key);
      if (service === undefined || service.port === undefined) return unavailable("missing");
      if (active >= maxActive) return unavailable("busy");
      const controller = new AbortController();
      let stopped: ActorPortFailure | undefined;
      let interrupt!: (value: ReturnType<typeof unavailable>) => void;
      const cancelled = new Promise<ReturnType<typeof unavailable>>((resolve) => { interrupt = resolve; });
      const stop = (reason: ActorPortFailure) => {
        if (stopped) return;
        stopped = reason; interrupt(unavailable(reason)); controller.abort();
      };
      const cancel = () => stop("cancelled");
      const replace = () => stop("replaced");
      signal?.addEventListener("abort", cancel, { once: true });
      service.lifetime.signal.addEventListener("abort", replace, { once: true });
      const timer = setTimeout(() => stop("timed-out"), timeoutMs);
      active++;
      const work = Promise.resolve().then(() => {
        if (controller.signal.aborted) return unavailable(stopped!);
        return Promise.resolve(invoke(service.port, controller.signal)).then(
          (value) => stopped ? unavailable(stopped) : { status: "available" as const, value },
        );
      }).catch(() => unavailable(stopped ?? "failed"));
      // A timeout is not proof that work stopped. Keep its slot until actual settlement.
      void work.then(() => { active--; });
      try { return await Promise.race([work, cancelled]); }
      finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", cancel);
        service.lifetime.signal.removeEventListener("abort", replace);
      }
    },
  };
}
