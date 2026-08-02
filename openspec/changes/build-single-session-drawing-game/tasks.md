## 1. Workspace and Tooling

- [x] 1.1 Create the root Bun workspace, shared TypeScript configuration, and root scripts for development, type-checking, testing, and production builds.
- [x] 1.2 Scaffold the `shared`, `server`, and `client` packages with explicit package boundaries and dependencies.
- [x] 1.3 Configure the Vue 3/Vite client with Nuxt UI in standalone mode, global styles, and a root `UApp` wrapper.
- [x] 1.4 Add automated test configuration and reusable fake-clock/test-fixture helpers for shared, server, and client packages.

## 2. Shared Protocol Contracts

- [x] 2.1 Define public phase, roster, settings, score, rating, hint, stroke, deadline, and snapshot schemas with documented defaults and bounds.
- [x] 2.2 Define a discriminated TypeBox union for all client commands, including turn/cycle identifiers and bounded text or point payloads.
- [x] 2.3 Define separate public-live, slot-targeted, drawer-private, and turn-reveal server message schemas without exposing internal state types.
- [x] 2.4 Export inferred client-safe TypeScript types and add schema tests for malformed commands, bounds, and discriminant coverage.

## 3. Server Domain Foundation

- [x] 3.1 Define server-private game, slot, participant, turn, guess-cycle, suspension, token, and used-word state types.
- [x] 3.2 Define the closed reducer event and effect unions for delivery, deadline scheduling/cancellation, and connection lifecycle changes.
- [x] 3.3 Implement initial state creation plus phase-entry helpers that update `turnId`, `phaseRevision`, `phaseEndsAt`, and guarded deadline effects.
- [x] 3.4 Implement normalization utilities for words, guesses, and typed hints, including canonical-word containment detection.
- [x] 3.5 Implement explicit public and drawer snapshot projectors and safe partial-reveal projection without any generic internal-state serialization.

## 4. Session Lifecycle Reducer

- [x] 4.1 Implement lobby slot assignment, stable join indexes, names, spectator admission, reconnect-token issuance, and the eight-slot limit.
- [x] 4.2 Implement host-only setting changes and start validation with at least two present players and frozen participant indexes.
- [x] 4.3 Implement unexpected disconnect state, 20-second reconnect grace, token-based resume, and stale connection replacement.
- [x] 4.4 Implement post-grace and intentional-leave slot claiming with atomic first-wins behavior, token rotation, and score inheritance.
- [x] 4.5 Implement immediate next-present host reassignment and ensure reconnect does not automatically restore former host authority.
- [x] 4.6 Implement sole-present-host force stop, final-results state, retained-roster play again, and score/progress reset on the next start.

## 5. Turn and Scoring Reducer

- [x] 5.1 Implement random first-drawer selection, three-option private word choice, choose timeout selection, and used-word tracking.
- [x] 5.2 Implement initial `DRAW` entry and authoritative transition into the first `GUESS` cycle.
- [x] 5.3 Implement per-cycle guess eligibility, one submission per slot, exact-match auto-confirmation, and early guess-phase completion.
- [x] 5.4 Implement drawer-only `RATE` actions, `cold`/`warm`/`hot` ratings, semantic correctness confirmation, and timeout defaulting.
- [x] 5.5 Implement safe `PARTIAL_REVEAL`, persistent correct-slot eligibility, all-present-correct termination, and configured cycle exhaustion.
- [x] 5.6 Implement `none`, `bonusDraw`, and `typedSteer` hint transitions, including canonical-word rejection for typed hints.
- [x] 5.7 Implement symmetric cycle-weighted score awards with two-decimal storage and no points for subjective non-correct ratings.
- [x] 5.8 Implement drawer rotation by frozen slot order, absent-drawer opportunity skips, round counting, turn reveal, and final game completion.
- [x] 5.9 Implement active-drawer suspension, saved remaining time, reconnect resume with a new phase revision, and abort/rotation on leave or grace expiry.

## 6. Live Drawing Domain

- [x] 6.1 Implement `beginStroke`, `appendStroke`, and `endStroke` reducer handling with stroke identity and ordered chunk appends.
- [x] 6.2 Enforce drawer/phase authorization, finite normalized coordinates, style bounds, batch limits, per-connection rate limits, and a per-turn point ceiling.
- [x] 6.3 Emit ordered non-drawer stroke relay effects and retain accepted strokes for snapshots, bonus drawing, reconnects, and spectators.
- [x] 6.4 Clear retained drawing at normal turn cleanup and discard it when a drawer-aborted turn rotates.

## 7. WebSocket Server Shell

- [x] 7.1 Implement the Elysia WebSocket endpoint with TypeBox body validation and bounded error responses for malformed input.
- [x] 7.2 Implement the connection registry, actor binding, socket open/close translation, token resume, and stale-binding cleanup.
- [x] 7.3 Implement the event dispatcher that supplies timestamps, secure opaque tokens, random drawer indexes, and sampled word options to the pure reducer.
- [x] 7.4 Implement distinct delivery handlers for public, drawer-private, slot-targeted, and turn-reveal effects with per-recipient failure/backpressure isolation.
- [x] 7.5 Implement the single next-deadline scheduler and ignore stale callbacks using deadline kind, `turnId`, and `phaseRevision`.
- [x] 7.6 Add a curated server-only word bank, three-distinct-option sampling, no-repeat tracking, exhaustion fallback, and sampling tests.
- [x] 7.7 Add development and production client serving configuration plus health and graceful-shutdown behavior for the single Bun process.

## 8. Client Connection and Lobby Experience

- [x] 8.1 Implement a typed WebSocket client with connection-state handling, validated server-message dispatch, and automatic snapshot resynchronization.
- [x] 8.2 Persist reconnect tokens locally, attempt token resume after reconnect, and fall back safely to spectator or join state when resume fails.
- [x] 8.3 Implement a central public game view store with separate drawer-private state that is cleared whenever the local actor is not entitled to it.
- [x] 8.4 Build the responsive lobby UI for names, slots, presence, host designation, settings, start validation, spectators, missing-slot claims, and errors.

## 9. Client Gameplay Experience

- [x] 9.1 Build shared gameplay framing for roster, scores, current drawer, round/turn progress, phase status, and server-deadline countdowns.
- [x] 9.2 Build the drawer word-choice screen and role-specific drawing/guessing waiting states without rendering secrets for guessers or spectators.
- [x] 9.3 Implement the resolution-independent canvas renderer and pointer controller with begin/append/end strokes and approximately 50 ms batching.
- [x] 9.4 Implement retained-drawing replay followed by ordered live chunks without echoing server strokes over the drawer's local rendering.
- [x] 9.5 Build guess submission UI with once-per-cycle locking, eligibility feedback, reconnect recovery, and server error handling.
- [x] 9.6 Build the drawer rating interface for submitted guesses, automatic-correct status, closeness selection, and semantic confirmation.
- [x] 9.7 Build partial-reveal, correct-slot indicators, typed and bonus-draw hints, public turn reveal, and score-award presentation.
- [x] 9.8 Build drawer-disconnected suspension, missing-slot/spectator states, final results, force-stop, and host play-again controls.

## 10. Verification

- [x] 10.1 Add table-driven reducer tests for every phase transition and representative rejected actor/phase/cycle command.
- [x] 10.2 Add secrecy tests proving that pre-reveal public snapshots and messages cannot contain the word, choices, exact-answer text, or word-containing unconfirmed guesses.
- [x] 10.3 Add fake-clock tests for early completion, rating timeout, stale deadline rejection, drawer suspension, resume, and grace-expiry abort.
- [x] 10.4 Add lifecycle tests for host reassignment, reconnect exclusivity, racing claims, score inheritance, absent slots, rotation, force stop, and play again.
- [x] 10.5 Add live-drawing tests for normalization, chunk ordering, authorization, bounds, point ceilings, relay exclusion, replay, and abort cleanup.
- [x] 10.6 Add server integration tests for schema rejection, actor binding, recipient-specific routing, spectator snapshots, and delivery failure isolation.
- [x] 10.7 Add client component tests for secret-safe role rendering, countdown behavior, canvas replay, guess locking, rating, reveals, reconnects, and results.
- [x] 10.8 Add an end-to-end browser test that completes a multi-cycle turn and a full game including reconnect, spectator join, slot claim, and play again.
- [x] 10.9 Run all type checks, unit/integration tests, production builds, and OpenSpec validation; resolve every failure before implementation handoff.

## 11. Host-Controlled Inter-Round Pause

- [x] 11.1 Add the untimed `ROUND_END` phase, per-round score projection, and host-only next-round command to the shared protocol and authoritative reducer.
- [x] 11.2 Show completed-round and cumulative score tables to every client, with an acknowledgement control for the host and a waiting state for everyone else.
- [x] 11.3 Add reducer and component regression coverage for paused timing, score carry-over, authorization, and next-round startup.

## 12. Challenge Selection Timing

- [x] 12.1 Set the default `CHOOSE` duration to two seconds and cover its authoritative deadline in the reducer suite.
