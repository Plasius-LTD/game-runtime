# ADR 0010: Persistent actor checkpoints and fenced restore

- Status: Proposed; qualifies the provisional foundation before a stable subpath
- Task: game-runtime #40; Story plasius-ltd-site #2656 / Feature #2603
- Host rollout: harmony.actor.runtime.enabled, currently disabled

Reuse the actor foundation from draft PR39. Add a separate `actors` entry point
for persistent creation/restoration and optional service ports. Existing fixed
step, browser and save exports remain compatible. A durable snapshot contains
versioned identity, topology, counters, pending commands and bounded duplicate
receipts; adapters, account data, world facts and renderer state remain outside.

Persistent admission requires the current expected revision. This allows bounded
duplicate receipts without admitting an old packet after a receipt ages out.
Never evict a pending receipt. Host acknowledgement removes only the queue head,
is revision fenced and distinguishes committed from cancelled commands. A
committed acknowledgement must still match authority and focus; cancellation can
retire stale work. Neither operation executes world effects.

Restore validates the complete bounded snapshot against trusted actor/world/rules/
continuity/topology configuration. The authenticated host supplies a strictly
newer authority generation. Advance the actor revision and focus generation for every provider kind
on restore. Keep old pending entries for explicit revalidation/cancellation, never
automatic execution. A stale focus remains stale after a player returns to the
same embodiment. Hosts commit world state, actor settlement and checkpoint as one
transaction; an actor snapshot alone does not establish effect durability.

Qualify the two existing headless worlds plus a pinned Hearthward consumer fixture
before stabilizing `@plasius/game-runtime/actors`. Test malformed, oversized,
cross-identity, duplicate, stale and exhausted-counter cases and save/reload.
Maintain required coverage, package privacy/build/CJS contracts and CI. Publish
only through approved CD, and consume the released version in the game. This
extends ADR0009 after downstream qualification; no production rollout or service
implementation is implied by adding a library export.

## Control qualification update

The unpublished candidate incorporates ADR0011 and the source-only control
checkpoint1.1 temporal-proof fixes before stabilization. Actor checkpoints retain
monotonic focus history through player/NPC changes; the public persistent facade
does not expose internal lifecycle/receipt primitives. The control reducer remains
source-private while knowledge and cross-system fixtures qualify. Re-run actual
packed ESM/CJS/types/browser/legacy consumers after each contract change. No
registry release or live host adoption is implied by candidate integration.
