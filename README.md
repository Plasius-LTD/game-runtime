# @plasius/game-runtime

Deterministic, headless game lifecycle for Plasius spatial games. This foundation
provides fixed 60 Hz rules, bounded ordered input, reproducible gameplay random
streams and versioned checkpoints. It does not contain a playable game, renderer,
account system or multiplayer transport.

Tracked by [Task #1](https://github.com/Plasius-LTD/game-runtime/issues/1),
[site Feature #2384](https://github.com/Plasius-LTD/plasius-ltd-site/issues/2384)
and [Epic #2382](https://github.com/Plasius-LTD/plasius-ltd-site/issues/2382).
Package publication and site consumption remain separate delivery gates.

Browser boundary tests cover capture disappearing during cleanup, invalid or
hidden movement, delayed visibility events, callbacks that pause/dispose during
input or presentation, and hosts with no notification callbacks. The real fixed
tick runtime remains in these tests; notifications cannot revive stopped loops.

```ts
import { createGameRuntime } from "@plasius/game-runtime";

const runtime = createGameRuntime(gameRules, {
  seed: 42,
  players: ["p1"],
  ports: {
    render: (snapshot, alpha) => renderer.draw(snapshot, alpha),
  },
});

runtime.enqueue({
  type: "gameInput", version: "1.0.0", playerId: "p1",
  tick: 1, sequence: 1, axes: { x: 0, y: 0, z: 1 }, buttons: 0,
});
runtime.advance(1000 / 60);
const checkpoint = runtime.checkpoint();
runtime.restore(checkpoint);
runtime.dispose();
```

`gameRules` supplies stable game/rules/content identity, `initialState`, a strict
`parseState` validator (reuse `@plasius/schema`) and a pure `step`. Use only the
step's fixed delta and random stream; ambient randomness, wall time and I/O break
replay. Rules receive the current tick's inputs; missing input is neutral, not a
latched prior intention. `snapshot()` and host hooks receive detached values.
Hooks are synchronous handoffs. Async persistence/transport adapters must own
timeouts, cancellation, bounded queues, retries and account authorization.

`enqueue` returns a bounded decision code. Out-of-order delivery is accepted
within the configured future window; duplicate sequences, one player's conflicting
tick/sequence ordering, foreign slots and overfull queues are rejected. Axis
values are finite in [-1, 1]. Button masks are uint16. Player slots contain no
account identifiers. Never accept client scores or transforms as authoritative.

`advance` reports completed steps, discarded overload/interruption time, interpolation alpha
and presentation failure. Defaults allow five catch-up ticks, 256 queued inputs
and 120 future ticks. Hosts must qualify performance and stop server admission
on overload; discarded time is not proof of realtime capacity. Pause clears the
queue and fractional time. Solo browser adapters should pause on backgrounding;
one online client must not pause the authoritative session for everyone.

Calling `pause` or `dispose` from a hook ends the current batch immediately after
the last committed tick. A pause followed by a resume in the same callback also
ends that batch. Remaining elapsed time, including its fraction, is discarded;
the next explicit `advance` starts without hidden catch-up. Interrupted rules
and state validation do not commit their candidate state or random stream.

Hooks may read `snapshot`/`status` and call `pause`/`resume`/`dispose`. During a
rule, migration or host callback, nested `advance`, `restore` and `checkpoint`
calls throw `runtime-busy`, and `enqueue` returns `inactive`. Restore interrupted
by a lifecycle change throws `runtime-interrupted` without committing its
candidate. Lifecycle callbacks can change status, but nested lifecycle
notifications are suppressed; read `status()` for the final state. Disposal is
terminal and calls its cleanup hook once. Explicit checkpoint handoff failures
propagate so hosts cannot accidentally report a failed save as persisted.

Checkpoint state is JSON, limited to 256 KiB UTF-8; the complete envelope is
limited to 1 MiB. Restore validates identity, slots, sequence watermarks, queue
and game state before committing. For known older rules/content, supply an
explicit migration keyed by `sourceRulesVersion/sourceContentVersion`; its
output must validate under the current rules. Unknown versions remain rejected.
Keep the original checkpoint when restoration fails. A valid checkpoint is not
proof of server authority or entitlement.

## Admitted local navigation

`selectLocalNavigation` on the existing root entry selects an inert bounded
local path over an authenticated host snapshot. Supply actual loaded tile,
current world/geometry/occupancy revisions, occupied/supported grid centre
evidence, existing mobility profile and exact **directional** swept edge
proofs plus known eligible target cells. Missing data stays unknown; it
does not make a safe edge. Equal-length paths resolve deterministically over
cardinal neighbours only, with explicit whole-request work caps.

`revalidateLocalNavigation` recomputes the exact currently prepared path and
compares it to an independently retained proposal. It does not authenticate
client/model claims, load tiles, schedule actor work, teleport, or execute
movement. Ordinary Control/world admission and current collision sweeps
remain mandatory. See [ADR0018](docs/adrs/adr-0018-admitted-local-navigation.md).

## Portable actor fixtures

The actor entry uses the existing Control owner and FIFO, following the review
in [ADR0015](docs/adrs/adr-0015-supported-actor-control-owner.md) and
[TDR0006](docs/tdrs/tdr-0006-supported-actor-entry-qualification.md). Optional pure
knowledge and plan modules share its continuity references.
Application host/model qualification and remotely gated rollout stay separate.

An additive input1.2.0 `retire-player` transition is distinct from temporary
NPC consent and absence: an independent host decision must bind explicit
direct-player confirmation, old/new actor and world, exact roster revision
and selection, and the new NPC provider. It rejects queued or unresolved
work rather than replaying it. The durable retired-NPC marker retains actor
identity, completed evidence and private continuity while fencing former
human authority; no return-player or automatic reselection is provided.
The host still atomically commits the new active roster selection with the
staged old actor retirement. See
[ADR0016](docs/adrs/adr-0016-permanent-player-retirement.md) and
[TDR0007](docs/tdrs/tdr-0007-permanent-player-retirement-qualification.md).
This candidate grants no live retirement route or clone authority.

Typed action-plan intake is being qualified privately under
[ADR0014](docs/adrs/adr-0014-typed-plans-and-ordered-control-admission.md) and
[TDR0005](docs/tdrs/tdr-0005-typed-plan-qualification.md). It reuses shared spatial
contracts and the existing Control queue. The pure plan entry grants no live
action route; final world authority and
independent semantic/deadline evidence remain required.

The source adapter retains immutable shared typed plans and prepares an ordered
Control input. A direct batch appends all occurrences to the existing FIFO or
leaves the prior checkpoint intact. Input1.1 adds this operation; legacy input1.0
retains its original commands. Typed arguments stay outside routing views and
are resolved through private per-occurrence artifact references.

Preparation requires current host snapshots and authenticated calibration at
>=0.90 under the original250ms lease. The actual controller still checks consent,
epochs, restore/resume and capacity; the native host must check every action,
knowledge, target, revocation and deadline again at final admission/execution.
Cross-character delegation trees reject as a whole until their consenting,
recoverable host protocol is qualified. Source fixtures do not establish model
accuracy, physical world enforcement or production latency.

The internal actor foundation backs the Control owner; fixed-step, browser and
save APIs remain compatible. Run `npm exec -- vitest run tests/actor-foundation.test.ts`
to exercise the same actor contracts in two headless worlds, including multiple
embodiments, one player focus, input validation, and optional service failure.

The fixture checks admission only. The host owns authorization and lifecycle
inputs. A queued command does not run a world effect. Review the contracts
against pinned downstream fixtures before enabling a live game host.
See [ADR 0009](docs/adrs/adr-0009-portable-actor-fixture-boundary.md) and
[Task #35](https://github.com/Plasius-LTD/game-runtime/issues/35).

## Browser controls and animation

Task [#7](https://github.com/Plasius-LTD/game-runtime/issues/7) adds the lazy
`/browser` subpath. Importing it or the root does not access browser globals.

```ts
const { createBrowserGameControls, createBrowserGameLoop } =
  await import("@plasius/game-runtime/browser");
const controls = createBrowserGameControls(aimingElement);
const runtime = createGameRuntime(gameRules, {
  seed: 42, players: ["p1"],
  ports: {
    sampleInput({ tick, players }) {
      const intentions = controls.sample();
      return players.map(({ playerId, sequence }) => ({
        type: "gameInput", version: "1.0.0", tick, playerId, sequence: sequence + 1,
        // This example game uses directional movement; target-based games map pointer instead.
        axes: { ...intentions.direction, z: 0 }, buttons: intentions.buttons,
      }));
    },
    render: (snapshot, alpha) => renderer.draw(snapshot, alpha),
  },
});
const loop = createBrowserGameLoop(runtime, {
  window, document,
  onSuspend: reason => { controls.clear(); showResumeOrReconnect(reason); },
  onError: code => showLocalGameError(code),
});
// Labelled native buttons provide touch, keyboard and assistive activation.
launchButton.onclick = () => controls.pulse(1);
leftButton.onclick = () => controls.nudge(-1, 0);
startButton.onclick = () => loop.start();
// On route/account teardown, release each owned adapter.
loop.dispose(); controls.dispose(); runtime.dispose();
```

`sampleInput` runs synchronously before every actual simulation tick, including
bounded catch-up, and never for discarded ticks. Context slots omit players with
queued commands for that tick; `sequence` is the last committed watermark.
Return at most one next-tick command per remaining slot. The existing schema,
roster, sequence and queue bounds apply to the whole batch. Invalid or throwing
samplers fault with `input-sampling-failed`, without committing the tick. Do not
return a Promise. Omitted input remains neutral and replay inputs are preserved.
Use this local sampler only for locally controlled slots; remote authority still
validates authenticated commands through its transport and `enqueue` boundary.

Controls return a detached absolute pointer target (or null), directional axes
and button mask. One primary touch/mouse/pen owns the aiming surface until up,
cancel or lost capture. X runs left-to-right and Y bottom-to-top. Arrows/WASD and
Space apply only when the aiming surface itself has focus; child controls and
browser shortcuts retain normal behavior. Quick Space presses and semantic
`pulse` activations are coalesced for one tick. `nudge` accepts -1, 0 or 1 per
axis. Focus loss, blur, hidden documents, `clear` and disposal discard intentions.

The host must supply `tabindex`, a translated accessible name, visible focus,
44 CSS-pixel semantic buttons, handedness/safe-area layout and non-drag controls.
Set `touch-action` only on the aiming area; retain page zoom. Game-specific
mapping must respect neutral missing inputs and use actual tick time for motion.

The loop starts explicitly and owns one animation frame at a time. Hidden tabs,
blur and pagehide pause **local simulation**, reset elapsed time and notify the
host. Visible/focused again does not restart it. For online games, present the
host's reconnect policy; this does not pause server authority. Stale cancelled
frames are ignored. Invalid timestamps/runtime/scheduling failures stop with a
bounded code and no retry. Notification callbacks cannot recursively restart.
An optional `AbortSignal` disposes the loop. Dispose leaves the caller's runtime
paused and does not delete saves or dispose external render/network resources.

The [browser design](docs/design/browser-input-lifecycle.md),
[ADR](docs/adrs/adr-0006-browser-input-lifecycle.md) and
[bounds TDR](docs/tdrs/tdr-0004-browser-input-bounds.md) describe ownership/tests.
After building, serve this repository locally and open `tests/browser/input.html`
for native controls/frame checks. It uses synthetic state only; real device and
gameplay qualification are separate. Keep artifacts in `output/playwright/`.

### Native gestures and optional tilt

Enable `{ gestures: true }` in `createBrowserGameControls` to add
`sample.gesture = { tap, swipe }`. A press or drag still supplies an absolute
target. A quick tap retains its final target for one tick; a swipe is `left`,
`right`, `up`, `down` or null. Each game maps gestures to its current context—for
example, tap to serve when ready, or swipe to hop in a lane-crossing game. These
intentions never dispatch keyboard events. Existing calls/sample shapes remain
compatible. A tap/press on the playfield can be the single-pointer alternative
to dragging; a keyboard-shaped on-screen pad is not required.

```ts
const { createBrowserGameControls, createBrowserGameTilt } =
  await import("@plasius/game-runtime/browser");
const controls = createBrowserGameControls(playfield, { gestures: true });
const tilt = createBrowserGameTilt(playfield);
enableTiltButton.onclick = async () => {
  const result = await tilt.enable(); // Invoke directly from the user's click.
  showTiltPermission(result); // A grant does not prove that sensors are available.
};
centreButton.onclick = () => showTiltCentred(tilt.calibrate());
// Inside the existing per-tick game input mapper:
const touch = controls.sample();
const motion = touch.pointer ? null : tilt.sample();
// Map touch.pointer, touch.gesture and motion to this game's actions/targets.
// On pause, menu entry or teardown:
controls.clear(); tilt.disable();
// Final teardown:
controls.dispose(); tilt.dispose();
```

Tilt is off by default. The enable action requires HTTPS (or a secure local
context), browser support and, where provided, the device permission prompt.
Permission denial/unavailability leaves touch usable. A 30-second deadline and
cancellation protect the permission request; there are no retries. Call
`calibrate()` after a reading arrives while holding the device comfortably.
`sample()` returns bounded `x`, `y` and `rotation` intentions with a 3-degree
neutral zone and full movement at 25 degrees. Display rotation clears centring.
Window blur, pagehide and hidden documents disable sensing; explicit enable and
centring are required to resume. A host must also disable tilt on its own pause.

Delayed, out-of-order, invalid or previous-session sensor events are discarded.
A stationary pose remains valid because orientation events are change-triggered;
the adapter does not infer hardware health from a missing heartbeat. Permission
and calibration status are available as `tilt.state`. Raw readings remain in
memory only and are never stored, transmitted or exposed by the API. Touch takes
priority, keyboard accessibility remains independent, and physical iPad control
comfort/performance still needs testing. See the [native input design](docs/design/native-game-input.md)
and [ADR 0008](docs/adrs/adr-0008-native-game-input.md).

## Account save recovery

Task [#2](https://github.com/Plasius-LTD/game-runtime/issues/2) adds independent
`/saves` and `/browser-recovery` entry points. The root import remains headless.
Reuse the site's authenticated cloud adapter; this package adds no transport,
credentials or backend authorization. The host evaluates stored
`arcade.progress.enabled` and the backend capability before creating a session.

```ts
const { createSaveSession } = await import("@plasius/game-runtime/saves");
const { createBrowserRecoveryStore } = await import("@plasius/game-runtime/browser-recovery");
const local = createBrowserRecoveryStore();
const saves = createSaveSession({ scope: opaqueAccountScope, identity: gameIdentity,
  local, cloud: authenticatedCloudSaveAdapter, timeoutMs: 5000 });
const recovery = await saves.load();
// Present blocked/offline states and validate recovered game state with runtime.restore.
if (recovery.status === "ready" || recovery.status === "offline") {
  if (recovery.checkpoint) runtime.restore(recovery.checkpoint);
  const staged = await saves.stage(runtime.checkpoint());
  if (staged.status === "stored") {
    const upload = await saves.flush();
    // Handle unavailable/conflict outcomes: a local save is not a cloud acknowledgement.
    showSaveOutcome(upload.status);
  }
}
// On logout/account change, stop callbacks and release this account's session.
saves.dispose();
local.dispose();
```

Each session binds an immutable opaque account scope and game identity. Scopes
are 1–128 ASCII letters, digits, `_` or `-`; never use emails, credentials or
profile data. Checkpoints must contain game state only. Cloud adapters must
authenticate and authorize the passed scope server-side on every request, and
atomically deduplicate the operation ID **before** checking the expected cloud
revision. A repeat ID with different request content must be rejected. Injected
`operationId` functions must produce globally unique IDs across devices/tabs and
restarts; the default is native `crypto.randomUUID()`.

`load()` returns a detached checkpoint and a state. `ready` and `offline` permit
staging; `incompatible`, `invalid-data`, `conflict` and `unavailable` block writes.
`stage()` acknowledges a local commit with `stored`; it holds one active and one
latest pending stage, immediately resolving displaced pending calls as
`superseded`. `flush()` uploads one durable attempt, returning `saved`, `idle`,
`not-ready`, `conflict`, `unavailable` or `disposed`. Await `stage()` first;
flush during an unfinished stage returns `not-ready`. Concurrent load/flush
calls share the active promise. There is no automatic network retry.

An uncertain upload retains its ID, expected revision and checkpoint across
restarts. A later explicit flush replays that exact attempt before sending newer
staged progress. Acknowledgements preserve that newer progress. Local atomic
compare-and-swap and cloud revision conflicts block further writes without
selecting a winner. `exportRecovery()` returns bounded detached evidence for an
explicit host recovery decision; never log it. Dispose clears in-memory recovery
access and aborts pending calls, preserving stored data. An already committed
server request cannot be undone by cancellation and remains scoped to its
original account.

Only explicit `migrate()` invokes a supplied migration keyed by
`sourceRulesVersion/sourceContentVersion`. Reuse the game's `runtime.restore`
validation in that callback and return its current checkpoint. Unknown versions,
failed migrations and incompatible uncertain attempts remain preserved and
blocked. A valid envelope alone does not validate game state or score authority.

The native adapter uses IndexedDB database `plasius-game-recovery`, version 1,
store `saves`, with compound account/game keys and strict-durability transactions.
It acknowledges only transaction completion and never resets a future or broken
database. No public offline cache or fallback stores account saves. Browser
eviction, private browsing, device loss and user-cleared storage still apply;
cloud acknowledgement is required for cross-device recovery. Account partitions
prevent accidental cross-account access, not access by other scripts in the same
origin; keep credentials and personal data out of these records.

Recovery records are limited to 4 MiB UTF-8 in total, including JSON escaping and
up to three checkpoint copies. Existing 1 MiB checkpoint and 256 KiB state limits
also apply. Port deadlines default to 5 seconds and permit 10–30000 ms. Local and
cloud calls each admit at most four unresolved operations, retaining slots when
a provider ignores cancellation; cloud saturation leaves local staging available. The native
adapter admits at most four active/unresolved opens and rejects excess work with
`recovery-busy`. Timeout, unavailable/blocked storage, quota and abort failures
never trigger deletion. Rollback disables new work through the host flag and
preserves recovery records; no local environment override is provided.

The host evaluates stored `arcade.runtime.enabled` and backend capabilities.
There is no local/environment rollout override. Disabling the feature must
preserve saves. The core sends no telemetry or network requests; host adapters
own approved analytics/NFR collection and privacy controls.

## Development and release

Use Node from `.nvmrc`, then `npm ci`. Run `npm run typecheck`, `npm run lint`,
`npm run test:coverage`, `npm run build`, `npm run pack:check` and `npm run audit:npm`.
Also run `npm audit --audit-level=high` to include development dependencies.
The lockfile uses patched `cross-spawn` 7.1.2 within ESLint's existing range.
Installed-dependency tests check Windows batch parsing and escaping in simulation,
plus literal arguments through a real child process; they do not replace native
Windows execution checks.
Tests and all coverage metrics must meet the 80% gate. ESM and CJS exports are
built from the same source. Build each entry sequentially after one clean to keep
declarations self-contained and the packed path allowlist exact. Only the exact runtime distribution and public
package metadata may enter the npm tarball; contributor records stay private.

The schema template supplies legal/tooling/privacy controls and two-phase,
exact-main OIDC `cd.yml`. CI uses repository-owned pushes in the `Public CI -
Quarantined` runner group. Admit only reviewed, protected/frozen workflow refs;
no fork execution or alternate hosted CI. Before CD, verify the trusted npm
publisher, release-preparation App and protected-branch-only `production`
environment. Publish only via approved `cd.yml` on `main`; never publish locally.
CD pins npm 11.6.2, validates Node 24.18.0 and npm >=11.5.1, and rechecks current
main before release mutation and again immediately before npm publication.
The foundation is published and verified through ordinary OIDC as `0.1.1` under
[Task #17](https://github.com/Plasius-LTD/game-runtime/issues/17). Its enrollment is
retired; subsequent releases require the exact trusted publisher and ordinary
OIDC. The [shared registration design](docs/design/shared-first-registration.md)
records the registration controls; Task #17 records the verified handover.
The [earlier design](docs/design/first-publication.md) retains historical context.
The browser entry follows the same approved release path. Package publication
does not establish ten-hour game qualification.

See [design](docs/design/runtime-foundation.md),
[ADR 0001](docs/adrs/adr-0001-deterministic-headless-game-runtime.md),
[first-registration ADR](docs/adrs/adr-0002-one-time-first-publication.md),
[bounds TDR](docs/tdrs/tdr-0001-input-and-checkpoint-bounds.md),
[lifecycle boundaries](docs/design/runtime-reentrancy.md),
[save recovery](docs/design/account-save-recovery.md),
[save ADR](docs/adrs/adr-0003-account-save-recovery.md),
[save bounds TDR](docs/tdrs/tdr-0003-save-journal-bounds.md),
[contributing](CONTRIBUTING.md) and [security](SECURITY.md). Apache-2.0.

## Release notes

Add meaningful changes under `Unreleased`; the approved release pipeline alone
promotes versioned sections. Preparation and the merged-main check reuse
Schema's dependency-free `scripts/release-changelog.mjs`, reject placeholder or
empty release notes, and preserve published history on retries. See the
[release-note design](docs/design/release-notes.md) for the template revision
and validation contract. The first-registration and permanent OIDC handover
remain governed by the [publication route](docs/design/first-publication.md).

## Build tooling

The first-party build script uses exact-pinned esbuild and dts-bundle-generator
with the installed TypeScript compiler. Explicit public entries build sequentially
into independent ESM/CJS bundles, maps and self-contained declarations. Runtime
dependencies stay external; optional browser/provider adapters remain separate.
Legal comments are retained inline and the sealed package inventory is unchanged.
See [ADR 0005](docs/adrs/adr-0005-build-tool-dependency-removal.md) and the
[removal design](docs/design/build-tool-dependency-removal.md).

The dependency override resolves upstream `picomatch` imports to the verified
published `@plasius/glob@1.1.5` adapter with its exact Minimatch 11.0.10 engine.
That upstream module name remains for compatibility; the installed package,
integrity and implementation identify Plasius. Regression checks reject the
original dependency and embedded implementations across all installed code.
The adapter intentionally rejects `makeRe()`; keep custom Vite `assetsInclude`
filters as reviewed RegExp values, not glob strings. Complete discovery, coverage,
build and packed-consumer checks remain required. Publication and OIDC handover
still use the approved release workflow.

## Package registration and trusted publishing

All releases use this repository's main `cd.yml`, protected `production`
environment and npm Trusted Publishing through OIDC. The obsolete credential
registration input and branch are removed. The legacy helper permanently refuses
registration without reading credentials, enrollment files or the registry.

The [tokenless publication design](docs/design/tokenless-npm-publication.md) and
[ADR 0007](docs/adrs/adr-0007-tokenless-npm-publication.md) describe empty npm
configuration, immutable artifacts, exact-main checks and release verification.
The read-only pack phase validates and builds the package without publication
permissions. It does not register a package or authorize local publication.
Publication remains incomplete until approved CD, provenance, signatures and
clean consumers are verified. A failure holds release; credentials are never a
fallback. Package builds, browser/runtime APIs and coverage requirements remain
unchanged.

## Persistent actor boundary

`@plasius/game-runtime/actors` provides one Control owner through
`createPersistentActor`, `restorePersistentActor` and `replayPersistentActor`.
Use the existing Control options and trusted `authorize` port; the public object
exposes only `apply`, `view` and `snapshot`. It owns one identity, FIFO, consent
history, goal state, outcome cache and private continuity map. Raw hydration,
foundation settlement and lifecycle transfer are internal.

`apply` accepts versioned Control inputs and returns a local transition result.
The host authenticates the source and commits accepted actor/world/journal/outbox
changes with its native concurrency guards before dispatching any effect. Restore
validates retained state and stages it unchanged. Explicit authorised `resume`
fences older work before any new execution; it neither grants consent nor runs
the pending queue. Actual outcomes reconcile through operation receipts. Replay
uses retained accepted records without live services, policy or clock reads.

Snapshots contain private persistence references and are not model prompts.
The routing view excludes them. Optional service implementations remain outside
persisted state. Old unpublished thin-facade checkpoints need authoritative
history for any explicit migration; they are never silently reset or upgraded.
Existing supported runtime/browser/save entries remain compatible. See
[ADR0015](docs/adrs/adr-0015-supported-actor-control-owner.md).

Import `@plasius/game-runtime/actors/knowledge` for the existing pure memory,
concept and behaviour page helpers, and `@plasius/game-runtime/actors/plans` for
typed plan preparation. The host stores entire source journals, publishes exact
immutable roots through Control, and applies current character knowledge,
privacy and recall/detail policy when packing cognitive context. Retained raw
history and ranked memory candidates are not automatic conscious recall.
At the final host transaction, pass the original proposed binding/input and the
exact independently authenticated durable artifact to
`revalidatePreparedActorPlan(previous.binding, previous.input, durable, current)`.
This rechecks current preparation/qualification and requires exact typed and
ordered routing content, not just matching opaque identifiers or supplied digests.
It returns a fresh provisional input only. The host must fetch the authenticated
artifact and current context transactionally, then perform existing Control and
native admission; the helper does not authorize writes or renew a deadline.

Plans retain exact typed values and occurrence identities; current native world
authority is still required. These optional entries add no provider/React/AI
runtime or declaration dependency. The packed validator uses Schema1.5.9.

Optional actor service ports accept configurable `timeoutMs` and `maxActive` budgets. Calls pass an abort signal to the adapter and return safe unavailable reasons for cancellation, replacement, timeout, failure or capacity. An uncooperative timed-out invocation retains its slot until it settles. Service budgets do not replace complete action-admission deadlines or authorize world effects.

Actor checkpoint fixtures exercise malformed restore, exhausted counters and
preservation of pending receipts. Package qualification does not enable any
application service or establish production host/model qualification.

## Native NPC daily activity

The existing actors entry also exposes `selectDailyNpcActivities` and
`prepareDailyNpcActivity`. The host supplies its authenticated world clock and
durable schedule/cursor, configured work bounds, and committed occurrence IDs.
Select a bounded recovery endpoint no later than current accepted world time;
eligible daily slots are ordered by due time and stable ID. Over-budget count, elapsed window or serialized byte ranges
defer without truncation. Never recycle IDs for other activities. No timetable
or game balancing rules are supplied by the package. The authenticated schedule
revision must apply from or before the selected cursor; reconcile a historical
revision separately instead of backfilling it with a freshly authored schedule.

For each selected occurrence, obtain current native NPC Control view and
authenticated host evidence of explicit Control readiness, current role,
present actor, visible target and
allowed rule; preparation rederives the exact current occurrence. An inert
prepared action still needs ordinary Control authorization and current world
validation. Commit terminal outcomes and the cursor with the actor/world
journal. Repeating the interval produces stable IDs; authenticated committed
IDs are excluded, and elapsed time alone never grants an effect. Reject
unavailable or stale evidence without inventing world history. Native autonomous NPCs and permanently retired NPCs with an independently authenticated current NPC Control view are eligible under identical ordinary role, visibility, readiness and action rules. No retired player authority is restored. See
[ADR0017](docs/adrs/adr-0017-bounded-native-npc-daily-activity.md).

## Provisional actor control qualification

Task [#36](https://github.com/Plasius-LTD/game-runtime/issues/36) exercises
source-private authority, consent, ordered work and replay under
[ADR0011](docs/adrs/adr-0011-actor-control-and-effect-replay.md). These contracts
are exposed through the single owner after the entry review in ADR0015. Existing
root/browser/save imports remain unchanged; game host rollout stays separate.

The controller reuses the foundation actor and FIFO. Player/NPC/script providers
share admission; independent authority, focus, task, consent and revision fences
reject stale work. Distinct request identities preserve intentional repeated
actions. Accepted goals survive handover for reassessment, while direct player
input cancels interrupted delegation. A standing player consent grant is needed
for ordinary NPC takeover of a player-associated actor and remains revocable
after a game-authorised absence upgrade. The retained grant keeps its player,
chooser, logical time and authority-source references when admission caches roll
over. Core contains no absence timer.

Forced disconnect authorises completion only for the head action proven underway
before disconnect. Its remaining fixed steps use stable operation identities;
waiting actions stay queued. Reserved or uncertain work cannot be assumed to
have started. Returning-player authority fences completion execution; genuine
issued receipts still reconcile. Cancellation never invents a cancelled world
effect. Original chooser/source/approval references survive completion by an AI,
and an approved proposal is not blanket human evidence for every interpreted
field. Public cognitive routing excludes private checkpoint state.

A host must independently authenticate lifecycle requests, decisions and world
receipts, validate game laws and consent scope on every reservation, and commit
actor/world/resource/receipt/outbox changes with compare-and-swap and applicable
transaction guarantees. Local `accepted` is not durable storage or world success.
Synchronous authority ports consume already available host decisions; network
lookups, models, deadlines and cancellation belong outside the reducer. Never
expose checkpoint hydration as a client permission or feed raw client history
back as authoritative learning evidence.

Snapshots and replay records bind the actor, world, continuity and exact policy
limits. Restore requires explicit authorised resume before new intentional work;
it can reconcile already-issued receipts. Migrations are explicit, pure and
validated before replacement. Replay uses bounded pages and a matching retained
baseline, without calling models, policy or world services. Failed migrations or
conflicts preserve the prior valid checkpoint. Hosts authenticate the current
checkpoint and its journal position; a structurally valid old snapshot is not
permission to roll back live world authority.

Admission receipts, operation records, goals and replay pages are configurable
bounded caches, additionally subject to the existing 256KiB state limit. Only
a world-authorised archive transition may compact terminal operations and
unreferenced closed goals after proving durable history retention. Active or
uncertain operations are retained. A later outcome missing from the cache
requires authoritative journal reconciliation; it cannot create a new operation
identity. Full source history belongs in the host's scoped journal/blob store.
Actor/form/context resource references include world and actor identity; the
world retains balances, costs and progression decisions.

The owning site evaluates `harmony.actor.runtime.enabled`; disabling admission
must preserve authorised receipt reconciliation and retained history. The
library has no remote flag client. Runtime/services rollout remains off during
qualification, and Analyst confidence (90%), complete deadline (250ms) and
accuracy gates are unchanged. Neutral world fixtures cover conflicting writers,
failed writes, lost acknowledgements, shared resources and replay. They are not
production storage, live model or gameplay load qualification.

The Control snapshot/record format is `1.2.0`: each operation
retains its original `issuedAt` on the accepted logical clock. Receipts must
fall between original issue and accepted receipt time. Retries keep that first
issue bound so genuine late outcomes remain reconcilable. Input and foundation
formats remain unchanged. Unsupported draft1.0 data requires explicit trusted
retained-history migration; never invent missing issue times. Migration preserves
the foundation actor, accepted work, clock and control/consent generations.
Draft1.2 adds bounded private continuity references to the same accepted actor
revision. A world-authorised compare-and-replace records an immutable root,
schema/policy versions and source generation/cursor without changing FIFO or
granting a service access to the root. Same-generation revisions advance and
cursors cannot regress. Explicit older-draft migration preserves all existing
references; absence of a legacy reference map permits only an empty map.
The actors entry retains Control1.2 snapshot/record and input1.0/1.1 versions.
Library formats do not supply production world authority or enable host routes.

Provisional control migrations also preserve completed operation outcomes,
source/chooser provenance, closed goals and archive references. A valid new
structure does not authorize loss of retained history; explicit migration can
add issue metadata but cannot substitute for an accepted archive transition.

Actor restore accepts equivalent JSON object-key order, including canonical
private-record storage output. Declared array order, field sets and values remain
strict. The checkpoint boundary uses the shared bounded, non-executing JSON guard
before comparison; serialization hooks and accessors are rejected rather than run.

## Provisional actor memory qualification

Task37 provides bounded private recall/belief pages through the knowledge entry,
as specified in
[ADR0012](docs/adrs/adr-0012-actor-memory-and-private-recall.md), following the
deployed, verified-off knowledge control. Its pure helpers are exposed by the
optional knowledge entry after the ADR0015 review; live memory service and host
qualification remain separate. Raw source storage stays
in shared storage/RAG contracts; memory links to canonical Task38 concepts rather
than duplicating understanding, behaviour or mastery.

The game explicitly supplies the time axis, recall weights/cap, integer decay
fraction, compaction threshold and all working-set budgets. Contributions can
combine witnessing, experience and learning. Distinct new evidence can reinforce;
redelivered source identities cannot. Accepted times never run backwards, and
fractional decay is preserved across updates and compaction. Beliefs retain
supporting/contradicting evidence and remain fallible. Recall decay has no concept
or world-effect write.

Preparation validates a detached page against actor/world/page identity, parent
revision, schema, exact policy and current source generation. Compaction requires
exact source revisions, carries attribution/uncertainty/concept links and records
the accepted summary with private lineage. Authorised evidence withdrawal removes
dependent beliefs and invalidates affected summaries while preserving later
independent contributions. Bounded tombstones prevent reusing withdrawn evidence;
the host's durable journal/generation fence remains responsible beyond that page.

The host stages immutable pages, then atomically publishes their manifest through
the actor's continuity revision using existing conditional-store protocols. A
prepared page alone is not visible memory. Recall checks the current authenticated
manifest revision and returns a detached, bounded projection with explicit
omissions; it excludes true origin, controller and journal/lineage addresses.
Rebuild and cold traversal are background work. Replay needs its retained page
baseline and ordered accepted records; it never calls a summarizer or provider,
and cannot recover erased or missing history. Page JSON uses the existing 256KiB
serializer boundary with depth/member limits. All count limits are explicit and
fail atomically instead of dropping retained state to fit.

Current tests prove reducer/replay and simulated publication behavior. Actual
storage/hosting, canonical concepts and cross-system V/C qualification remain
separate delivery gates. Runtime/services/knowledge rollout stays off; the90%
confidence, complete250ms deadline and existing accuracy checks are unchanged.

## Provisional concepts and behaviour

Task38 provides pure concept and behaviour pages through the knowledge entry,
as specified in
[ADR0013](docs/adrs/adr-0013-actor-concepts-and-behaviour.md), following the
qualified memory/control implementation. The helper entry does not enable a
learning service or replace game authority.

Each concept has one earned integer value on the configured scale, an immutable
definition reference and sourced accepted outcomes. The world owns rates,
complexity/fundamentality, observable prerequisites and study admission. The core
checks exact prior value/revision and retains the accepted result; it does not
evaluate MCC laws or treat a model's proposed receipt as authority. Study and
experience preserve accumulated evidence. Explicit corrective evidence may revise
understanding and replace its basis without changing recall, beliefs, behaviour
or previously verified mastery. Time alone cannot reduce understanding.

Behaviour pages retain bounded classified signals and original chooser/input/
outcome/context references. Deterministic weighted aggregates express tendencies,
without awarding skills, items or world facts. Character views may include admitted
NPC/AI experience. Player-emulation views use direct player choices and separately
attributed human approvals, excluding delegated AI, native NPC, script, reflex and
simulation choices from human ground truth. Withdrawing evidence recomputes the
aggregate; bounded tombstones and durable source-generation fences prevent
resurrection. Method/policy changes require an explicit compatible rebuild rather
than silently reinterpreting an old profile.

The host can publish related pages together through one immutable knowledge
manifest on the same actor revision. It authenticates scope and the exact loaded
artifacts against that committed manifest, then supplies each component's current
revision to its detached projection. A numeric revision alone is not storage
authentication. Views exclude private origin, source-store addresses and world
receipts; returned omissions are explicit. Source/reference/count/byte limits and
safe aggregate arithmetic reject the whole preparation on exhaustion. Ordered
retained replay makes no model, classifier, learning-policy or world call.

Neutral fixtures exercise fully-understood prerequisite portions, differing rates,
combined learning, and a power-seeking actor mastering delicate magic through
suitable study/practice. The composed fixture preserves concepts through memory
decay, embodiment changes and consented NPC control, retaining FIFO and separating
the clone's own choices from player evidence. These are provisional contract
fixtures; live source authority, MCC feasibility/mastery, storage/host adoption,
service consumption and release qualification remain delivery gates.
