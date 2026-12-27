# ADR0010: Persistent actor checkpoints and fenced restore

Status: Original thin-facade prototype superseded by ADR0015 for Task40 / Story
site2656 / Feature2603. Its source artifacts remain retained. Runtime stays off.

The original fixture established versioned actor identity/topology, bounded
queues/duplicate receipts and independent authority/focus fencing. Those
foundation checks remain internal to the canonical Control checkpoint.

The supported candidate now uses the existing Control owner, as specified in
[ADR0015](adr-0015-supported-actor-control-owner.md). It exposes accepted-input
`apply`, routing `view` and private `snapshot`; raw retirement, settlement,
hydration and provider transfer stay internal. Control owns consent, goals,
operation receipts, one FIFO and private continuity references.

Restore validates and stages retained state unchanged. New work requires explicit
host-authorised resume, advancing the relevant fences without executing a queue
or reading a live clock. The host commits actor/world/journal/outbox state under
native current authority. Actual outcomes still reconcile by their original
operation identities. Replay uses retained accepted records without live calls.

No supported actors entry existed before this review. Thin prototype snapshots
lack Control history/provenance and cannot be automatically converted: preserve
them and reject incompatibility unless retained authoritative source supports an
explicit faithful migration. Existing runtime/browser/save formats stay stable.

Qualify real installed ESM/CJS, strict declarations, browser/legacy consumers,
two neutral worlds and pinned actual private game fixtures before stabilisation.
Keep coverage/executable LCOV, public package privacy, exact-head/main CI and
approved main production/OIDC CD. Verify actual registry artifacts and consumers
before host adoption. No library publication enables application rollout or
establishes production identity, physical enforcement or language-model quality.
