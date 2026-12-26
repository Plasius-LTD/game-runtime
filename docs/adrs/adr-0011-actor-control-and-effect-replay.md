# ADR 0011: Actor control, consent and effect replay

Source-private implementation under qualification for Task36, Story site2608 / Feature2603.
Runtime/services rollout stays off. Extends ADR0009 and the provisional Task40
checkpoint design; does not publish the actor entry before cross-system review.

## One actor and one ordered queue

Reuse the foundation's identity, topology, authority, independent focus counter,
revision and FIFO. A control checkpoint adds consent, task/goal metadata,
per-entry execution metadata, stable operation references and bounded admission
receipts. It does not create another actor model, learner or queue. Continuity,
goals and accepted entries survive provider changes. An original command keeps
its issuer; reassessment records a new execution lease rather than rewriting
who originally chose it.

Core transitions are deterministic. The host supplies accepted logical time,
lifecycle permission and game/effect decisions; no reducer reads wall time,
calls a model, invokes a world adapter or modifies a resource balance. A prepared
or locally accepted transition is not a durable transaction or a world effect.
Hosts must fence and persist actor/world/receipt/outbox changes atomically where
supported, or explicitly preserve reservation/uncertain/recovery states.

## Authority and consent

Authority, focus, consent and task generations never regress, including while
the provider is an NPC. Initial NPC focus may be zero; that is not a restriction
on an NPC reached after player control. Restoring a checkpoint fences stale
work without creating control rights or automatically executing its queue.
The initial zero-only NPC restore assumption must be revised before the first
supported actor release, with explicit compatibility and boundary tests.

Lifecycle permission is checked independently of the outgoing provider. A
returning player's authorized handover and first direct command form one
ordered transition; the NPC cannot veto it. Player-associated actors need an
active recorded player consent grant before a normal NPC takeover can start
new work. Native autonomous actors use world-issued control permission under
the same state/contracts. A grant lasts until cancelled, not a core timer. Its checkpoint retains the
player/chooser, logical time and authoritative source reference independently
of the bounded admission-receipt cache.
Revocation fences new intentional work and pending absence upgrades; legitimate
receipts for already-issued operations still reconcile. Game rules determine
eligible absence time/threshold and player-return permission. An eligible
temporary-to-full upgrade is idempotent and grants no additional game powers.

Direct player input cancels the interrupted delegated generation by default.
Provider handover alone retains the goal, marks execution for reassessment and
keeps queue order. Distinct IDs preserve A/B/A even with identical payloads;
transport replay reuses an immutable request identity. A reused identity with
changed content is a conflict. Bounded receipt eviction cannot readmit an old
revision or remove a pending command's identity.

## Operations and forced disconnect

Execution metadata distinguishes queued, reserved, proven-started, uncertain and
terminal work. Operation identities derive from an accepted queue occurrence and
step, not from text or a retry counter. Never issue a new operation identity to
escape an uncertain old one. Queued entries cannot pass an uncertain head.
Resources retain explicit actor/form/context owner references; the world owns
reservations, spending, progression and actual results. The same actor-owned
resource reference from two forms does not duplicate a balance.

Without a separate takeover grant, forced disconnect authorizes only completion
of action A proven underway before the accepted disconnect. It cannot start a
merely reserved A, advance to waiting B/C or manufacture standing consent.
Where A has multiple already-authorized steps, completion stays inside that
action's fixed identity/scope and still obeys current game restrictions.
Delayed authoritative start evidence can establish prior execution; ambiguous
or post-disconnect evidence cannot authorize a new start. A reconnect fences
the completion owner; issued outcomes continue to reconcile once by operation
identity without launching a second completion or replaying effects.

Alternate experience focus is not absence. Protection/collapse/resource and
world-clock policy remain host decisions under site2620/2613, using the same
fenced control boundary. Core focus changes cannot authorize unsafe entry or
deliberate activity in a collapsed body.

## Replay, restore and evidence

Accepted records bind before/after revision, actor/world identity, schema/policy
versions, original request, authoritative decision/source references and exact
outcome identities. Replay consumes those retained records with no live policy,
world or inference calls. Unsupported migration, missing history, corruption or
conflicting revisions fail without changing a good baseline. It cannot rebuild
discarded evidence or turn an unverified client report into world authority.

Validate normal and late/duplicate receipts, stale epochs/focus/task/consent,
standing/revoked grants, repeated absence/disconnect, reconnect races, FIFO
repeats, reservation-versus-started work, per-resource references, invalid
restore/migration, competing revisions and byte-identical online/replay state.
Use two neutral worlds and the private Hearthward fixture, then knowledge and
host integration fixtures before stabilising supported exports. Preserve the
90% confidence, complete250ms and independent accuracy gates for Analyst work.

## Bounded retention and compatibility

The exact policy descriptor (not a credential or cryptographic proof) binds
operational limits to snapshots and replay. Replay accepts bounded pages against
an explicit matching baseline. Hosts retain the full accepted journal. A
world-authorised archive transition names already durable source history before
removing terminal operation caches or unreferenced closed goals. It cannot
remove active/uncertain work or permit operation-ID reuse. Missing old outcomes
require journal reconciliation. Configured counts remain subject to the existing
256KiB serialized-state ceiling.

Operation identities include world and actor identity, accepted queue occurrence
and fixed step. Actor/form/context resource references retain the actor qualifier
so two actors' locally named forms cannot collide. Snapshot validation checks
queue/execution links, mode/grant consistency, source provenance, receipt metadata
and exact versions before replacing state. Explicit migrations operate on a
detached value; unsupported, failing or malformed migrations keep the baseline.

No actor entry has been released. The initial source-only snapshot schema's NPC
zero-focus assumption is corrected before stabilisation: an NPC may retain
nonzero focus history through player/NPC transitions. Existing released runtime
entries remain compatible. The provisional control checkpoint and record versions
are not supported external storage formats yet.

## Evidence boundary

Task36 tests use deterministic, synthetic neutral worlds and a transactional
store simulator. They prove one-writer commit, preservation on failed write,
lost-acknowledgement reconciliation and one resource/progression result per
operation identity. These are host-contract fixtures, not a replacement database
or a production ACID claim. Real Hearthward storage, protected experience entry,
knowledge, scheduling and model qualification remain their owning tracked gates.

## Temporal proof qualification before stabilisation

The unreleased control snapshot/record draft advances to1.1.0. Each operation
retains the accepted logical time of its first reservation. A receipt's actual
event time cannot precede that issue or exceed the accepted receipt time. A
retry retains the original bound, since valid delayed outcomes may predate the
latest retry. A reservation alone still proves no execution. Input DTO and
foundation actor formats are unchanged.

Draft1.0 history is not silently repaired. A host may provide an explicit pure
migration using retained accepted reservation events; without them keep the
original snapshot and report incompatibility. Record versions and exact policy
bindings are checked on replay. Migration cannot change the foundation actor,
accepted queue, logical clock, mode or consent/task generations. Missing history
must not reset authority, drop work or manufacture consent. These source-only
formats have not been published or adopted by the live host.

## Retained history during cross-system migration

Migration must preserve completed operation outcomes and their source/chooser
provenance, closed goals, work, admission receipts and archive references, as well
as foundation/control fields. A structurally valid new checkpoint is insufficient
when retained history was silently removed or rewritten. Operation identities and
all existing operation fields stay fixed; explicit schema migration may add the
required issue-time metadata using retained accepted history. Reject malformed
prior history and keep the source checkpoint untouched. Schema migration cannot
invent an archive receipt or replace a world-authorised archive transition. This
validation tightening changes no draft1.1 field or existing runtime export.

## Private continuity publication

Task37 advances the unreleased control snapshot/record draft to1.2.0 to add a
bounded map of private continuity references. Each entry binds an immutable root,
revision, schema/policy versions and source generation/cursor. A world-authorised
operation with exact prior-root and actor revision preconditions publishes an
entry without changing FIFO, focus, consent or decision rights. Same-generation
root revisions advance; source cursors and generations cannot regress, and a
reference cannot be reused with altered metadata. A newer erased/rebuilt source
generation may explicitly start a new empty view.

These references are excluded from the cognitive/routing actor view. The host
authenticates page ownership and source access, verifies immutable artifacts and
atomically commits the accepted actor revision. Staging a page or accepting a
local proposal alone does not grant visible memory or prove a durable write.
Reuse shared conditional storage/outbox mechanics; do not assert a cross-store
transaction. Replay consumes committed references without resolving data or
calling providers. Draft1.1 requires explicit migration retaining all existing
control history; a legacy checkpoint without a map can only gain an empty map,
and migration cannot mint knowledge or replace an existing reference. No supported
package export or live checkpoint format changes in this source qualification.
