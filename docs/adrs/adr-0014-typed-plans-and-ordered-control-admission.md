# ADR0014: Typed plans and ordered Control admission

Status: First source-private slice implemented for Task42 / site2665 /
Feature2606 / Epic2602; exact-head CI and full host qualification pending.
Qualification precedes a supported export, host adoption or rollout. Inherit
`harmony.actor.services.enabled`; the owning site keeps services and runtime off.

## Reuse and ownership

Use the released `@plasius/ai`1.6.0 focused adaptive-intent types, parsers, semantic plan
assessment and freshness comparison. Do not copy their validators or invent a
second spatial taxonomy. Keep recognition, confidence calibration, registration,
language profiles and evidence qualification outside the deterministic actor.
The game supplies available actions, phases, coordinate frames, entity/region
revisions, knowledge and actual outcomes. Parsed geometry is not permission.

The AI package is a pinned development dependency for this source-only slice.
No actor entry is added to the manifest. The requirements-first browser bundle
failed on the old root's Node provider imports; strict upstream type consumers
also exposed indirect Buffer declarations. AI Task89/PR90 added a pure focused
entry and rollout type leaf, released through approved CD52036991698 at1.6.0
after exact release-commit CI52036886063. Registry metadata and publication were
verified before adoption. Keep isolated ESM/CJS/browser and standalone declaration
checks: no React, provider, credential, network or heavy initial-load dependency
may enter the portable actor. Supported entry packaging still requires its own
final review and approved release.

## One queue, typed payloads outside its routing view

An immutable private binding retains the exact resolved plan, decision lease and
one host-assigned command/target reference per action occurrence. Typed arguments
retain their values, names, coordinate frame, observation and target revisions.
The host verifies the immutable artifact's exact content and digest; an opaque
reference or matching caller-supplied digest cannot authenticate it.

Add one atomic `commands` operation to the existing Control reducer. It appends
ordered direct actions to the same FIFO and cancels an interrupted delegated
generation once, according to existing rules. Intentional A/B/A occurrences have
different command identities even when A's payload repeats. Changed content under
one transaction identity conflicts. Capacity or a bad later entry preserves the
entire previous checkpoint. No second scheduler, pending queue or effect runner
is introduced. Existing goal execution uses the existing `plan` operation.

Input1.1 permits the new operation. Input1.0 retains its original operations and
rejects `commands`; retained histories remain replayable. Control snapshot/record
1.2 and all published package APIs are unchanged. These draft formats remain
unreleased, with no implicit migration or supported external adoption.

## Preparation is not admission

Pure preparation uses the shared plan/lease checks plus a host-supplied,
independently authenticated calibration receipt and current snapshot. Require
confidence at least0.90 and a decision deadline no later than250ms from original
host receipt. It cannot renew a stale control lease, substitute another actor,
change typed values, reorder occurrences or deduplicate repeats. It returns a
provisional Control input and the retained binding, never a world effect or an
accepted record. Actual Control admission still checks current generations,
provider consent, restore/resume, focus and queue capacity.

The first slice supports one actor's direct ordered actions and actions for its
already active delegated goal. Cross-character delegation trees remain explicitly
unsupported here: do not flatten them, treat a model's `granted` field as consent,
partially execute their siblings or report them as correct clear requests.
Their qualified multi-actor host protocol remains a Task42 completion gate.

## Final authoritative host boundary

Immediately before durable admission and before actual execution, the host must
recheck current action availability, canonical meaning, character knowledge,
entity/region/frame observations, ownership, control/consent, all-route correction
and revocation revisions, artifact content, qualification and the original
monotonic deadline. Protect actor, accepted journal, source references and world
effects in the owning native transaction where possible. Cross-container state
requires explicit fences/outbox acknowledgement; a read-current callback does
not create distributed ACID. Unknown commits reconcile the original identity.

The optional plan entry now provides `revalidatePreparedActorPlan` for this
comparison. It accepts the previous provisional binding/input and an exact
durable binding obtained by the host, checks the entire detached artifact
(including routing envelope and Control lease), and re-derives the input using
current context. Equality is structural and not cryptographic authentication.
The host must authenticate the durable artifact, bind it within the authoritative
transaction, and apply current Control/physical policy; the helper returns no
accepted record, authorization or durable mutation. Redelivery reconciliation
remains separate from new admission after expiry.

Core focusEpoch and the world's body focusGeneration are independent fences.
Returning to the same body does not resurrect either old authority. A protected
sleeping body cannot deliberately act; world return must retain protection until
the current controller focus is published. The clock continues independently.
This module cannot supply those physical world or selected-character guarantees.

## Validation and release gates

See [TDR0005](../tdrs/tdr-0005-typed-plan-qualification.md). Use synthetic neutral
worlds before pinned private Hearthward composition. Keep raw accuracy,
zero-wrong-dispatch, >=0.90 and complete <250ms gates unchanged. Structural tests
and synthetic authority are not fresh held-out semantic or production latency
qualification. No live enablement before the qualified host, new output-domain
evidence, sketch review, supported release and approved deployment are complete.
