# ADR 0009: Portable actor fixture boundary

- Status: First source fixture implemented; supported entry superseded by ADR0015
- Task: [game-runtime #35](https://github.com/Plasius-LTD/game-runtime/issues/35)

## Decision

Add a source-only actor foundation beside the fixed-step game runtime. Model
actor identity, continuity reference, embodiments, contexts, authority and
player focus independently. The world/host supplies trusted bindings; the
fixture receives no game content, feature flag service, renderer or account
context. Use the existing pinned `@plasius/schema` package for command parsing
and explicit checks where the schema can supply defaults. No new dependency or
change to the released fixed-step player-slot API is required.

Use one direct-action or delegated-goal envelope for scripted, player and NPC
commands. Order accepted changes on the actor's revision. An admission
acknowledges a queued intent only; the host authenticates the provider and owns
game authorization. Each distinct intent gets a queue entry; a retry in the
same authority and focus does not insert another entry. Focus transfers have
their own generation, so a delayed proposal does not become valid when the
actor returns to the same body and context. Accepted entries are retained
untouched for later revalidation and dispatch.

Keep service attachment and failure handling outside the actor state. Expose
only the minimal routing view to fixture adapters, never the trusted topology
or continuity reference. A missing or failing adapter does not alter the
actor or its admitted queue. The two fixtures validate portable admission
without depending on MCC rules or the legacy input model.

## Consequences

Private checkpoint validation compares canonical JSON definitions after the shared
bounded, non-executing JSON guard. Canonical storage may reorder object keys
without changing meaning; restore must accept that order while preserving declared
array order, exact field sets and values. A storage integrity check is separate
from actor ownership and lifecycle permission. Unsupported or altered topology
still fails, and serialization hooks/accessors must never execute during restore.

At this first fixture stage the source entry point was provisional. The stable npm surface, persistence
format and application dependencies remain unchanged. Downstream hosts can
qualify a pinned fixture revision before any supported export is added.
Provider handover, durable dispatch, retries after dequeue, and world effect
reconciliation are later actor slices; the fixture must not perform them.

Before qualification, enforce command text bounds independently of fluent schema
composition. Optional host-side ports have configurable deadlines and concurrent
invocation bounds, cancellation and replacement fences. They return safe reasons,
without altering deterministic actor state. An adapter that ignores cancellation
continues to occupy its slot until it settles; a timeout cannot manufacture free
capacity. These are service-call budgets, not the Analyst's complete 250 ms
decision deadline. Hosts still validate current authority before world effects.

This implements the first slice of the [approved site architecture](https://github.com/Plasius-LTD/plasius-ltd-site/pull/2601).

The source-private checkpoint harness from Task40 was included for boundary qualification before any `actors` package export. Its first thin facade is superseded by [ADR0015](adr-0015-supported-actor-control-owner.md): the supported candidate restores the complete canonical Control snapshot and requires explicit authorised resume. The low-level foundation seed remains trusted internal state. Exhausted revisions/focus, malformed snapshots, non-player restore, pending receipt retention and overlapping/pre-dispatch cancellation remain regression requirements. Stable publication still waits for Task40 downstream qualification.
