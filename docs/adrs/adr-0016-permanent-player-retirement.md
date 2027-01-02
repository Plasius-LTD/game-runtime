# ADR0016: Explicit permanent player retirement in the canonical Control owner

Status: Implemented candidate for Task53 / actor Control Story2608 /
Feature2603 / Epic2602, following explicit owner requirement: one active
player character and voluntary restart retaining the prior character as an
autonomous NPC. Inherit existing actor runtime/services/world-continuity
controls disabled/default-disabled/0%. No live host, new capability, model,
provider, world rule or storage deployment is established by this decision.

## Decision

A permanent retirement must not be simulated as elapsed absence, disconnect,
revocable takeover, actor deletion or creation of a new copy. Add an explicit
`retire-player` operation to Control input1.2.0 and a distinct
`retired-npc` mode. The operation includes the exact new actor/world,
expected roster revision, NPC provider and opaque selection/confirmation
references. The existing trusted host admission port must independently
resolve these references from deliberately confirmed human input and its
authoritative roster selection and return matching structured
`ActorRetirementProof` in the decision. The proof binds the original
actor/world/player provider, new actor/world, NPC provider and the exact
roster revision and selection/confirmation references. An input's own refs,
generic allowed decision, approved model proposal, current account token,
or historical grant is insufficient. The host still verifies actual
ownership, new character readiness, consent and body/world safety.

Retirement requires the current direct-player authority with its current
lease, focused body/context and no live goal, queued work, reserved/started/
uncertain operation or outstanding reconciliation. It does not dispatch,
erase or implicitly reassign prior work. The existing explicit cancel,
completion/receipt and reconciliation protocols remain responsible for
clearing these conditions before retirement. Completed world evidence,
actor/world/continuity identifiers, concept/memory/behaviour references,
resources and previously accepted history remain untouched. Any current
standing consent becomes inactive; all authority/focus/task/consent epochs
advance. The former human provider is not a valid NPC provider. The retired
actor operates through ordinary native NPC/world permissions, not former
player consent, copied player style, or model-generated authority.

The durable private retirement marker retains the verified proof. It is
present only on retired checkpoints and never in the ordinary routing view.
The accepted record also retains the decision, and a retained retirement
receipt must agree with the marker. Normal NPC/world activity and
world-authorized NPC provider handover preserve the marker. Existing
return-player, player resume/takeover and direct input fail closed for the
retired actor. The current API does not define a reselection, reinstatement
or undo policy; if a future owner-approved policy is introduced it needs a
new explicit protocol and evidence. Legacy input1.0/1.1, existing snapshot
shapes and accepted record replay remain valid; older runtimes deny an
unsupported new operation or retired checkpoint rather than interpreting it
as an ordinary NPC or player.

## Atomic host boundary

This is a local, deterministic preparation in the existing portable Control
owner, not a roster, storage, identity, world or permission service. A host
must atomically commit the accepted old-actor retirement, the new ready
active-character selection and actor provisioning, exact source/decision
journal/outbox, and their current authority revisions. For a single
authority use its conditional aggregate/transaction boundary; if different
authorities are involved, an explicit recoverable staged protocol with
fail-closed active-selection fencing is required. An accepted local
transition or proof DTO cannot mint a new active character or assert that
the host committed. A lost acknowledgement must reconcile exact original
operation identity, not grant another retirement or duplicate old actor.
Replay remains effect-free. Preserve account/character property and
history associations through the actual lifecycle policy; do not transfer
old property or infer a clone entitlement from retirement.

The prior synthetic standing-consent handover qualification is not a
permanent retirement claim. Actual hosted atomic ownership, lifecycle
persistence, world-effect producers, all-system autonomous NPC progression,
and semantic/deadline/cost qualification remain separate obligations.
