# Native game input

The owner requires context-sensitive touch and optional tablet tilt, with no
keyboard-shaped touch UI. Keep generic browser sensing in game-runtime and map
its intentions in each game. Reuse the existing pointer capture, normalized
target, fixed-tick sampler and lifecycle; gpu-interaction describes scene actions
and gpu-camera controls viewing, neither owns player gestures or device tilt.

## Direct touch

Extend `createBrowserGameControls` with opt-in `gestures: true`. Existing calls and
samples remain unchanged. An enabled sample additionally contains a bounded
`gesture` with a coalesced tap and latest cardinal swipe. A tap takes at most
350ms and never travels more than 12 CSS pixels from its origin; a swipe travels
at least 32 pixels within 650ms. Returning to the origin after a drag is not a tap.
Use monotonic event timestamps, reject malformed events, and never dispatch
keyboard events. Pressing anywhere immediately produces its normalized target;
dragging/swiping moves that target. Retain a completed gesture's final target for
one tick so quick touches between frames are not lost. Cancellation never taps.
One pointer owns the gesture; a second pointer cannot take it over. Blur, hidden,
pagehide, focus loss, explicit clear and disposal remove all transient intentions.
No unbounded event queue. Games decide what a tap/swipe means in their current
state. Touch holds remain continuous targets, not repeated discrete actions.

## Optional tilt

Add `createBrowserGameTilt` to the existing isolated browser export. It is off by
default and requests sensor permission only when the host explicitly calls
`enable()` from a user gesture. Require a secure context and a supported API.
Request relative orientation only, without magnetometer permission. Deduplicate
in-flight requests, bound them to 30 seconds, and reject late results after
disable, disposal or suspension. Permission denied, unavailable sensors and
errors leave touch fully usable. Do not retry or persist permission preference.

After permission, retain only the latest finite orientation reading in memory.
`calibrate()` captures the current comfortable neutral pose. `sample()` returns
only normalized tilt axes and in-plane rotation or null when uncalibrated,
hidden or suspended. Reject readings delivered more than 500ms late, in the
future, out of order or from before this enable session. Retain a valid stationary
pose until it changes: the W3C API emits on significant changes, not a guaranteed
heartbeat, so elapsed time alone must not force repeated centring. This refines
the initial age-expiry proposal. Use a 3-degree neutral zone and full scale at 25 degrees.
Compensate screen rotation; portrait/landscape changes clear calibration. Use the
relative rotation between calibrated and current device poses, avoiding Euler
wraparound and singularity errors. Touch takes precedence in the host. Raw sensor
values never enter checkpoints, logs, analytics, storage or network. Focus/blur,
visibility/pagehide and disposal stop listening and clear calibration. Explicit
enable and centring are required to restart after suspension. Document the
physical iPad validation still required; emulation is not device evidence.

## Verification and delivery

Define failing requirements before implementation: stationary tap vs drag/hold,
all swipe directions, rapid between-tick gestures, target clamping, timestamps,
multi-touch ownership, cancellation/teardown, unchanged legacy samples; tilt
permission timing/denial/timeouts/races, calibration, neutral zone/saturation,
rotation/wraparound, stationary holds, stale event delivery, invalid values and
all listener cleanup.
Exercise the browser API in a native browser and clean ESM/CJS/strict consumers.
Run full coverage (every changed source, all metrics >=80%), types/lint/build,
exact public inventory and full dependency audit. Update README, Unreleased,
ADR and bounds TDR. Add no third-party dependency. Consume only after approved
main/cd.yml/production OIDC release and registry verification; no local publish.

Parent Epic site #2382, Feature #2384, Story #2416. Inherit stored remote
`arcade.runtime.enabled`, disabled at zero rollout. Backend capabilities and
qualified-batch admission remain authoritative; no environment bypass or public
game/rights/human/device qualification is granted by this package change.

API semantics: [W3C Device Orientation and Motion](https://www.w3.org/TR/orientation-event/),
particularly the change-triggered orientation event and Z-X'-Y'' coordinate frame.
