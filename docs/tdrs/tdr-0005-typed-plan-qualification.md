# TDR0005: Typed plan qualification

Proposed implementation order for game-runtime42, Story site2665 / Feature2606.
This refines the source qualification allowed by site TDR0039. It does not remove
the Task's qualified-host or released-contract prerequisites for live use.

1. Commit ADR0014 and record this staged scope in the tracked Task before source.
2. Derive failing Control tests for atomic ordered batches, A/B/A, identity reuse,
   rollback on an invalid/over-capacity later entry, stale authority, expiry,
   restore/resume, direct interruption and callback-free replay. Preserve input1.0.
3. Reuse released adaptive-intent contracts in a source-private typed binding and
   preparation adapter. Reject malformed, unbound, reordered or missing actions,
   stale target/knowledge/control/revocation dependencies, changed principals,
   unqualified/low confidence, unavailable service and expired full deadlines.
   Keep exact Float32 direction/quaternion values without normalisation.
4. Test one actor's direct batch and an existing delegated goal through actual
   Control. Preserve source, chooser, operation/outcome and typed payload links.
   Unsupported cross-character trees reject as a whole before any actor change.
5. Exercise the final host contract with current-state races: moved target,
   unknown fact, correction/rollback, same transaction delivery versus a new
   repeated command, and a deadline expiring between preparation and commit.
   A synthetic transaction fixture qualifies only its contract, not a database.
   The exact-artifact revalidation helper compares the authenticated retained
   binding (all typed values, occurrence order, phases, routing references and
   lease) to the previous binding and the re-derived input to the previous
   command batch. Test altered target/routing/lease, forged/reordered command,
   getter-bearing proof, current control/consent, deadline and disabled paths.
   Installed ESM and CJS retain the same pure API. This is still not a native
   transaction, authority proof or cross-character consent protocol.
6. Compose pinned clean source with the actual private Hearthward world and
   native provider. Bind exact artifacts to actor records; guard every world
   effect producer and retained body generation; reconcile lost acknowledgements.
   Supply selected-character ownership and actual all-route revision fences.
   Cross-character trees require independently verified current consent and an
   ordered, recoverable multi-actor protocol before claiming full Task42 support.
7. Require >=80% in every coverage metric and LCOV for every changed executable,
   lint/types/build, ESM/CJS/browser/type consumers, unchanged legacy exports,
   private artifact/public package checks, exact-head CI and independent review.
   Fold this qualified source into the actor-entry candidate before supported
   publication through approved main CD; verify its actual consuming host.

The first exact-head Linux CI run exposed a build-fixture cost: inline
declaration generation and two separate strict compiler graphs took30.97s under
runtime coverage profiling, exceeding the fixture's15s limit. Keep that limit
and every strict consumer assertion. Run the build-time compiler in a fresh
credential-free process with a12s process deadline, and qualify ESM/CJS together
in one strict graph. Runtime/game code remains covered normally. This is not a
change to confidence, the original250ms action deadline or accuracy gates.

The external patch report also identified three missing/partial changed lines,
despite high total line coverage. Add explicit requirements-derived cases for
a current batch from another chooser, new work after consent withdrawal while
retaining earlier FIFO entries, and a canonical identifier that cannot fit the
existing Control bound. Reject the latter without truncation or substitution.
Keep the external97.11% target and every existing coverage gate unchanged.

Operational limits are explicit structural bounds, not measured population or
catalogue capacity. Keep complete source history in the host journal and immutable
blob artifacts. Bounded Control caches cannot authorize old identity reuse or
replace full replay history. Recognition at30,000 actions, fresh held-out spells,
phrasing and ambiguity, model attempts/backbone passes, complete telemetry and
the full250ms path remain independently qualified in their owning packages.

The owning site evaluates `harmony.actor.services.enabled` before new admission;
runtime and services remain disabled/default-disabled/0%. Disabling the route
prevents new proposals; already-issued actual outcomes still reconcile by stable
operation identity. No env switch, local package publication or paid inference is
needed for these deterministic fixtures.
