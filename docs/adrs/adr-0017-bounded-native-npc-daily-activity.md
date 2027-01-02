# ADR0017: Bounded native NPC daily-activity selection

Status: implementation candidate for runtime #55, site Story #2615 / Feature
#2606, site Task #2623 and clock Story #2613. Inherit the default-off
`harmony.actor.services.enabled` evaluation; do not change rollout.

## Decision

Keep autonomous scheduling a pure, portable selection seam, exposed alongside
the supported Control owner. Released AI-game capacity admission still owns
independent simulation/reasoning limits; world hosts own schedules, roles,
target legality, proximity/occlusion, durable authority, and the accepted world
clock. The runtime does not read wall time, fabricate daily hours, decide a
player takeover, or grant an effect just because clock time elapsed.

Select from `(cursor.throughWorldMs, throughWorldMs]` within an authenticated
current world/anchor clock. A bounded endpoint may lag the true current clock
for recovery; it cannot exceed it. Day and offset are elapsed game milliseconds
(24-hour day); time conversion, anchors and the Harmony 2:1 policy remain
outside the runtime. Stable IDs bind schedule ID, game day and slot ID, scoped
by the world instance. The host must not reuse a schedule or slot ID for a
different activity. Current schedule, world, clock and cursor revisions travel
with each occurrence. The schedule's authored role, native provider, target
and rule reference travel unchanged. Sort time then slot ID using locale-free
order. Defer also if the authenticated schedule revision does not yet apply at
the cursor; the host reconciles retained historical revisions separately, never
backfilling a new timetable into history. Defer a whole over-budget range without consuming its cursor: expanded occurrences must fit the existing serialized 256 KiB state boundary, as well as elapsed/count caps. Engineering caps bound scan/retention, not game balance.

Preparation recomputes exact due selection and compares the prior occurrence
with the current authenticated request. It rejects unknown/committed or stale
occurrences, player/delegated/suspended actors, active goals,
Control without explicit host-verified resume readiness, mismatched world/role/provider/current Control view, missing current target
visibility, absent actor, stale observation, or unapproved action. This first
slice handles explicitly target-bearing actions; untargeted activities require
their own evidence contract. The retired-npc mode from durable permanent retirement (#54) is eligible only with the actual independently authenticated current NPC Control view and the same ordinary role, visibility, explicit readiness and action permissions. Prior player authority is not restored. A recovery candidate uses current observation
time, never a fabricated historical observation. No model calls, side effects,
leases, authorizations, or receipts are produced.

The host authenticates these inputs independently; strings and booleans from
a model/client do not establish permission. Returned prepared proposals must
still pass normal Control admission, final action legality and current world
CAS. On successful terminal outcome, commit occurrence ID and corresponding
actor/world journal and cursor atomically. Never advance the cursor past an
unresolved occurrence; retry a retained bounded window with current evidence.
Reconcile uncertainty before repeating an effect; a prepared proposal is not a
terminal receipt. Do not backdate settlement to the historical due time. Do
not silently drop a blocked/dormant occurrence or assume elapsed time is proof
of action.

## Qualification

Requirements-first tests cover independent soldiers, merchants and adventurers
using disposable sample schedules, 30 real minute/one world hour windows
consistent with the site native clock fixture, restart/terminal-ID exclusion,
ordered ties, bounded catch-up, exact world/role/action evidence, and unchanged
Control state. Packed installed ESM/CJS, strict declarations and browser tests
exercise the same native NPC planning seam. Site #2816 supplies separate actual
native clock/commerce/role qualification; neither fixture authorizes live
host scheduling, additional canonical hours, new capacity, or player grants.
