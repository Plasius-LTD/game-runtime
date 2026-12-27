# ADR0015: One supported actor Control owner

Status: Implemented candidate for Task40 / Story site2656 / Feature2603 / Epic2602;
full qualification/release pending.
This completes the deferred entry-contract review after the control, knowledge
and typed-plan source slices. Inherit `harmony.actor.runtime.enabled`; runtime,
services, knowledge and world-continuity remain disabled/default-disabled/0%.

## Canonical state and API

Replace the unpublished thin persistent-foundation facade with a facade over the
existing Control owner. One object owns identity, authority/focus generations,
consent, FIFO, goals, operation outcomes and private continuity references. Do
not add a queue or run a second independent foundation beside Control.

`createPersistentActor` takes the existing Control options and trusted admission
ports. Its public methods are `apply`, `view` and `snapshot`. Restore delegates
to the existing validated Control restore, stages the retained state and requires
explicit authorised resume before new work. Replay consumes retained accepted
records without policy, model, world, clock or storage calls. Publish resource
owner identity and optional service-port contracts from the same core entry.
Keep internal hydration, lifecycle transfer, raw retirement and settlement behind
Control's accepted-input boundary.

The root is a local deterministic state owner, not a database. A local accepted
result still needs the host's authoritative actor/world/journal/outbox commit.
After a failed or uncertain write the host reconciles the original identity and
reloads durable state; it cannot execute speculative effects or bypass resume.
Source-private input1.0/1.1 and Control snapshot/record1.2 retain their explicit
versions and existing migration rules. The private snapshot is not a cognitive
view and must not become a model prompt or ordinary telemetry.

The earlier thin facade was never a supported export. Do not invent a migration
from its incomplete checkpoints: they lack Control provenance, consent and phase
history. Preserve those source artifacts and report incompatibility unless an
explicit migration can use retained authoritative history. No supported runtime
0.3 root/browser/save API or format changes.

## Optional pure systems

Use `./actors` for the Control owner and composable service contracts. Add
separate `./actors/knowledge` and `./actors/plans` entries for the existing pure
memory/concept/behaviour helpers and typed-plan preparation. These reuse canonical
Control continuity publication; they are not independently authoritative actor
models, source journals or schedulers. The host keeps entire experience history
in conditional storage and builds bounded sourced views for recall and learning.

The plan entry reuses the approved pure AI1.6.0 entry. Bundle those pure helpers
and inline their declaration types; do not impose provider/React/AI runtime or
declaration dependencies on game consumers. Optional imports keep unused systems
out of the initial game load. Models, voice choice, credentials, budgets and world
rules remain host-owned; these entries perform no provider requests.

## Dependency correctness in the packed consumer

The package builder externalises declared runtime dependency names. Pure shared
AI validators require Schema1.5.9's array-member whole-object validation. Upgrade
the current runtime Schema1.4.9 pin to the qualified released1.5.9 before exposing
plans; otherwise a source bundle with a nested correct Schema could mask an
incorrect packed consumer. Keep a requirements-first invalid-node regression in
the actual installed tarball tests. Never copy the validator or alias the old
dependency around the qualification.

Strict installed `.mts` and `.cts` consumers must import every optional entry,
with no ambient types and `skipLibCheck: false`. Importing only the core entry
missed a plan declaration that still referred to development-only AI types.
Configure the existing declaration generator to inline that entry's referenced
AI types, matching the pure JavaScript bundle. Do not add a runtime dependency
or use declaration text rewriting to hide the missing type graph.

That installed-package regression fails before the dependency update: an action
node with its action reference removed is incorrectly accepted under the old
external Schema. The same source tests with AI's nested Schema had not exposed
the packed graph. Retain the failure and use the existing upstream fix.

## Authority and release boundaries

The owning host evaluates the remote flags and supplies authenticated admission
decisions. It checks selected-character ownership, current knowledge, available
actions, targets, consent, corrections/revocations and deadline at the final
native boundary and again when executing queued work. It owns physical body
protection, resource balances, world time and configured inactive-actor policy.
Core focusEpoch and body focusGeneration stay separate. No generic helper grants
world permission or turns a model claim into authoritative evidence.

Keep >=0.90 confidence, the original host-receipt250ms deadline and exact-clear/
zero-wrong accuracy unchanged. Unsupported cross-character trees still reject
wholly. Source/packaging fixtures do not qualify a language model or a production
host. Runtime publication cannot enable the stored flags or close those separate
Tasks. See [TDR0006](../tdrs/tdr-0006-supported-actor-entry-qualification.md).
