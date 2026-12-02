# ADR 0008: Native game gestures and optional device controls

Status: proposed for release. Task #31, site Feature #2384 / Story #2416.

## Context

The owner requires touch interactions appropriate to each game's state and an
optional way to steer with tablet tilt/rotation. A keyboard-shaped directional
pad distracts from a screen-filling game. Existing runtime pointer coordinates
already express direct targets; gpu-camera gestures change a view and
gpu-interaction action descriptors do not supply game input or sensor lifecycle.

## Decision

Extend the existing lazy browser entry, preserving the headless root and all
legacy calls. Opt-in gestures add bounded semantic tap/swipe intentions to the
current single-pointer adapter. The game maps them; no synthetic keys, general
gesture framework or third-party dependency is introduced. Continuous targets
and independent keyboard accessibility remain intact.

Keep optional sensor permission, relative-pose calibration, coordinate transforms
and cancellation in a separate browser tilt adapter. It does not know game state
or account identity. Hosts use direct touch first and disable sensors on their
own pause/menu transition. Raw poses stay transient and private; only normalized
axes and rotation reach the mapper. Sensor permission is never requested on load.

Use relative rotation matrices to avoid Euler wrapping at upright poses. Screen
orientation changes require recalibration. Sensor timestamps reject delayed or
old-session input. Retain stationary readings: the [W3C orientation API](https://www.w3.org/TR/orientation-event/)
does not guarantee a heartbeat. Lack of updates is not hardware-health evidence.

## Consequences and release

The host owns translated instructions, context-sensitive meanings, a touch
alternative, optional enable/centre UI and physical-device qualification. The
package tests verify deterministic bounds, permission/cancellation races,
coordinates and cleanup; browser emulation does not establish iPad comfort.

Inherit remotely stored `arcade.runtime.enabled` with existing disabled rollout.
Backend capabilities and approved game-batch admission still govern exposure.
Disable/rollback preserves progress. No local environment bypass or public game
qualification follows from this additive API. Publish only through approved
main `cd.yml` / production OIDC, then verify the public artifact before consumer
adoption. README, Unreleased, design and bounds TDR form the API documentation.
