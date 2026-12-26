# ADR 0012: Actor memory, private origin and replayed recall

Status: Implemented provisionally in source for Task37, Story site2609 /
Feature2604 / Epic2602; stable export and host qualification pending.
The knowledge prerequisite shipped through sitePR2689, exact-main CI51993453595
and approved production CD52002136618. Native stored
`harmony.actor.knowledge.enabled` was verified disabled/default-disabled/0%
before source implementation. No durable memory service or supported export is
claimed by the pure reducer.

## One actor, separate knowledge values

Keep memory in the same logical actor continuity and serialized authority stream
as control. Implement its deterministic transitions as a separate pure module;
compose accepted memory operations with the existing control checkpoint and
actor revision. Do not create another actor, command queue or decision provider.
Optional cognitive services can be absent without deleting retained knowledge.
An unsupported or missing policy during restore is an incompatibility, not a
reason to discard stored state and construct an empty memory.

Memory owns recollection strength, retained detail/derived summaries, accessible
source beliefs and belief evidence. It links to canonical concept understanding
from Task38 without creating a second understanding value. Belief confidence is
not world truth; neither memory nor understanding grants an ability. Behaviour,
concepts, verified mastery and resource eligibility remain distinct concerns.

## Bounded pages and one publication boundary

The base specification permits paged collections and durable references. Do not
copy lifetime memories, every concept or raw conversations into the bounded
control snapshot. Pure reducers operate on explicit bounded memory pages. The
same actor's continuity record references their committed roots and records the
accepted parent revision, source cursor/generation and policy versions. Page
revisions do not create another actor authority or command queue.

The host stages verified immutable page outcomes using qualified storage, then
conditionally publishes their references with the actor's accepted revision.
Uncommitted/orphan pages are not visible memory; a failed or uncertain parent
commit cannot replace a good view. Reuse existing conditional-store, receipt and
outbox protocols instead of adding a private persistence engine or asserting a
cross-store transaction. Host admission authenticates ownership and the page
baseline; a caller-supplied reference is not permission to load private data.

Retain the matching page baselines and accepted outputs needed for the declared
replay window. Replay consumes those records/references without regenerating a
summary or recovering erased sources. Cold-source traversal and ordered rebuild
staging are bounded background work. Warm recall returns only the authorized
active view; it does not scan a lifetime archive inside the250ms action path.

## Source authority and storage reuse

The trusted host admits versioned actor/world-scoped source contributions and
records their original producer/controller/context provenance. Admission records
are not proof that a requested action executed or an AI proposal was human-chosen.
Only character-accessible content is eligible for cognitive projection; privileged
System quest knowledge is outside delegated character control.

Reuse qualified storage private records and ai-rag source-journal/rebuild/erasure
mechanics for durable originals. Task37 adds no Blob/Cosmos adapter, credential,
provider client or private persistence engine. Typed gameplay journal support
remains ai-rag79; never encode it as fabricated dialogue. Working-detail compaction
is distinct from deletion of raw sources, legal retention and physical erasure.
A host source cursor/generation and independently verified receipts must fence
withdrawn evidence and prevent old sources or stale rebuilds from being reapplied.

## Deterministic contributions, decay and beliefs

Host policy explicitly configures contribution weights, eligible reinforcement,
recall bounds, decay axis/curve, late-event handling and count/byte/page limits.
A witnessed event has weaker recall than comparable direct experience under the
fixture policy; combined facets are represented together without counting a
transport replay as new experience. Distinct intentional repetitions may reinforce
recall. Study/experience concept evidence is retained for the canonical learner.

The core consumes explicit accepted time and outcomes. Lazy decay must equal the
selected policy over that elapsed interval, without reading wall time or reducing
concept understanding simply because recall fades. Beliefs retain accessible
supporting and contradicting evidence and can be revised without changing world
laws or mastery. Unsupported policy/schema versions fail explicitly.

## Private origin and cognitive projection

Keep actual source/context identifiers and origin metadata only in the private
checkpoint/journal. Actor-accessible recollection can misattribute a dream to the
present and express uncertainty. Construct a detached allowlisted recall/belief
view instead of spreading the private state. Analyst, Chat, Learning and planners
receive that projection through their ordinary knowledge boundary. A service port,
rejection message or summary must not become another route to private origin.

## Revision-guarded compaction and replay

A proposal names exact retained source revisions and the intended replacement
set. Atomically validate the complete set and publish a sourced, explicitly derived
summary before retiring weak detail. A stale source, failure, overflow, unsupported
version or failed durable host commit leaves the previous valid detail/index intact.
Preserve attribution, uncertainty, concept links and source lineage. New evidence
cannot disappear because a summarizer started from an older view. Summary text is
an accepted outcome, not recovered raw detail or an authoritative new world fact.

Record all accepted weighted updates, explicit decay inputs, belief revisions and
summary outputs in the existing accepted actor stream. Replay applies those
records without a summarizer, inference or world callback. Operational replay
requires a matching retained baseline/history window; it cannot regenerate erased
sources or missing detail. Bounded retained caches must not manufacture permission
to reapply an old source identity.

## Qualification before stabilization

Define tests before source: V07/V08/V16–V22 and C07–C11/C16, private-origin sentinels
through every cognitive path, changed source revisions during compaction, failed
atomic publication, explicit incompatible/missing-history outcomes, repeated inputs
versus new experiences, sourced contradictory beliefs, and exact replay with zero
provider calls. Compose with control consent/focus/receipt histories in two neutral
worlds and the actual private Hearthward fixture before stabilizing actor exports.

Any changed provisional checkpoint/record shape needs an explicit version and
retained-history migration that preserves actor identity, accepted queue, consent,
generations, pending effects and clock. Keep existing runtime exports compatible.
This design leaves game weights, capacity and retention values configurable and
preserves the Analyst's90% confidence, complete250ms deadline and accuracy gates.

## Current source contract

Memory page/input/accepted-record draft1.0 is source-private. The implementation
reuses the runtime's bounded JSON serializer and shares the non-executing JSON
guard with control. Policies bind an explicit time axis, integer recall cap and
weights, rational linear decay, compaction threshold and page budgets. Saturation
and compaction retain the appropriate fractional decay baseline. An alternate
curve requires an explicit supported policy/format migration; a policy label
alone cannot reinterpret retained state.

Each accepted contribution has an independently admitted journal generation,
sequence/event identity, public evidence identity and private origin. Source
sequence must advance beyond the current page cursor. A durable host journal
enforces original event identity beyond bounded pages and verifies source access;
the reducer is not that admission authority. A withdrawal names exact accessible
evidence and invalidates dependent summaries/beliefs without restoring the old
evidence if a later correction is withdrawn. Tombstone overflow rejects the
complete operation; host generation/rebuild policies handle longer histories.

Control draft1.2 adds a bounded continuity-reference map, with exact-root
preconditions, source generation/cursor fencing and independent world-authorised
publication. Pure preparation never commits its outputs. The host stages verified
immutable pages and uses the same actor revision to publish the manifest; recall
must use that current authenticated manifest revision, not a caller-selected old
page. The existing actor view does not expose these private references.

The implementation tests deterministic replay, stale/failed publication and
projection without introducing a storage adapter. V16–V21's canonical concept and
behaviour assertions require Task38 and their later combined qualification;
preserving concept links here does not claim those values already exist. Actual
Blob/Cosmos composition, typed-journal release and live host adoption remain their
tracked prerequisites before the full memory slice is delivered.
