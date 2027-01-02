# ADR0018: Admitted local navigation

Status: candidate for game-runtime #57, site Story #2615 / Feature #2606,
related #2623, #2820 and #2827. Inherit existing default-off actor
services/runtime and host authorization; no new flags or execution rights.

Existing regional generation constructs settlement roads, not per-actor
local routes through current loaded collision occupancy. Keep path selection
pure and portable in game-runtime; physics remains the owner of supporting
floor, occupancy, and swept-body clearance. Do not implement pathfinding by
reading raw models, estimating collision from endpoint walkability, or
assigning control to the planner.

The host authenticates the world instance, current geometry and occupancy
revisions, loaded tile revisions, specific support and occupancy evidence at
integer-millimetre grid centres, existing mobility profile and max step limits,
and **directional** physical sweep evidence for each admitted edge. An explicit
blocked cell/edge is known; absent cell/edge or an unknown domain boundary is
unknown. No diagonal edges, corner cuts, unswept inferred adjacency or
speculative tile loads. Endpoint differences must obey the profile's up/down
limits; the proof still must come from actual current physics, not from that
arithmetic test. The caller supplies independently authorized eligible target
cells and their current contextual revisions.

A deterministic bounded breadth-first search visits cardinal neighbours in
(-x, -z, +z, +x) order. Minimal count is a local route over uniform horizontal
grid edges, not a globally optimal terrain, journey or travel-time claim.
Budget and record caps reject whole work, not a truncated apparent route.
Unknown frontier with no known route remains unknown unless the target itself
is known blocked; only a wholly known obstructed domain returns blocked.
The output contains exact waypoints, selected tile/support/occupancy and
incoming sweep proof references and snapshot/mobility bindings. It is inert.
Revalidation recomputes and compares exact current output against the
independently retained/authenticated proposal; changed exposure, occupancy,
tile or route proof requires replan. Actual movement remains normal
Control/world admission and fresh collision sweeps per tick. No teleport,
automatic queue insertion, NPC lease, provider service or world write.

Qualification uses strict untrusted-format input boundaries and engineering
caps, exact tie order, loaded/unknown/blocked target and edge cases,
revision/profile/step constraints and budget/receipt negatives. The packed
root ESM/CJS, strict declarations and browser bundle must retain existing
entries. An independent authored-district consumer using published
Physics0.2.0 rechecks actual support and collision per movement tick to
demonstrate rerouting; proxy occupancy is disposable qualification, not
native PVOX collider, global navigation atlas or production rollout evidence.
