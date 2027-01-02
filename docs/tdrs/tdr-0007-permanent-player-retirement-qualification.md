# TDR0007: Permanent player retirement qualification

See [ADR0016](../adrs/adr-0016-permanent-player-retirement.md).

The portable root owns the explicit `retire-player` transition. A valid
input1.2.0 structure does not confer authorization. The independently
returned decision must have direct-player provenance, a current provider,
and exact matching `ActorRetirementProof` including the old/new actor,
world, providers, roster revision, selection and confirmation refs.
The host supplies this proof from current independently verified authority;
the runtime cannot authenticate a roster or an account itself.

Run the retirement suite alongside all existing Control, actor checkpoint,
knowledge, typed plan, replay and packed consumer checks. Cases cover
missing/foreign/mismatched proof, wrong version, stale/expired lease,
queued/active/started work denial, preserved previous authority history and
continuity, stale old-player request rejection, duplicate/collision,
retained private marker, marker tampering and replay, receipt cache
eviction, authorized world NPC-provider change and old player return,
resume or takeover rejection. The previous modes and accepted replay
records are unchanged. No automatic reselection is supplied.

The retired checkpoint extends the existing shape only when its mode is
retired-npc, with an explicit verified proof marker. Earlier modes have
exactly their old fields. A previous binary that does not support the
operation or marker must fail closed; do not downgrade the checkpoint.
Hosts must coordinate compatible adoption before publishing a retired
actor. A schema migration cannot erase or replace the retirement marker
or silently grant old control.

The local transition provides no persistence proof. Qualification of the
one-active roster transition must conditionally publish the old retired
actor and new ready playable character together; exercise concurrent
choices, stale selection, pre-commit failure, lost acknowledgement and
actual restart/replay. Actual property rights, account/character admission,
effect reconciliation, world body/focus, autonomous scheduling/interaction
and all progression rates remain world/host owners. No new flags, live
records, providers or model activity are required for this slice.
