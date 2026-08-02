## Context

Quickdraw starts from an empty repository and targets one private party-game session hosted by one Bun process. At most eight player slots participate, with overflow connections acting as spectators. State is intentionally ephemeral: a process restart ends the current game.

The hardest constraint is temporal secrecy. The chosen word may be delivered to the drawer while a turn is active, but it must not reach a guesser or spectator until the turn reveal. The server must also own phases, deadlines, eligibility, ratings, scores, roster identity, and rotation; clients only render server views and submit requested actions.

The implementation spans a browser client, WebSocket server, shared runtime schemas, reducer, scheduler, and connection router. That makes the boundaries between private state, public projections, and I/O effects more important than raw throughput.

## Goals / Non-Goals

**Goals:**

- Deliver the complete lobby-to-results experience for one in-memory session.
- Make secret-word isolation a type-level and routing-level invariant rather than a serializer convention.
- Express gameplay as a deterministic reducer that is straightforward to test without sockets or real clocks.
- Support reconnects, spectator joins, active-drawer grace, and full drawing replay.
- Keep every transition authoritative and deterministic even when timers or client messages arrive late.
- Share validated protocol schemas and inferred TypeScript types between the server and client.

**Non-Goals:**

- Multiple rooms, matchmaking, horizontal scaling, Redis, persistence, or database recovery.
- Strong authentication or protection against a determined participant with server access.
- Custom word lists, spectator chat, reactions, social accounts, or game history.
- Server-side rendering or a full Nuxt application.
- Bitmap storage, collaborative drawing, undo, or drawing-edit history.

## Decisions

### 1. Use a Bun workspace with three packages

The repository will contain a Bun workspace with `server`, `client`, and `shared` packages. The server uses Elysia and Bun; the client uses Vue 3, Vite, and Nuxt UI in standalone Vue mode; `shared` owns TypeBox command schemas plus only the public protocol and domain types safe for both packages.

Server-private state and secret-bearing projections remain in the server package. This deliberately prevents the shared package from making the internal game state, reconnect tokens, complete word bank, or chosen word generally available to client code.

Alternatives considered:

- Full Nuxt adds SSR and routing machinery without helping a WebSocket-driven single screen.
- Separate handwritten client/server message types can drift from runtime validation.
- Sharing the full internal `GameState` makes accidental secret serialization too easy.

### 2. Separate the deterministic reducer from environmental effects

The game core exposes a transition shaped like `reduce(state, event) -> { state, effects }`. Reducer events already contain environmental values such as timestamps, generated tokens, shuffled drawer order, and sampled word choices. The reducer never reads the clock, generates randomness, schedules timers, or accesses sockets.

Effects form a closed union for public delivery, drawer-private delivery, slot-targeted delivery, reveal delivery, and deadline scheduling/cancellation. The application shell interprets effects and owns a `Map<connectionId, socket>`; no live connection objects enter game state.

This preserves deterministic tests while avoiding the fiction that random selection and timer creation are pure operations.

### 3. Model secrets and recipient views as separate types

The server stores an `InternalGameState` containing the chosen word, private choices, reconnect-token hashes or opaque token records, and connection identifiers. It projects that state into distinct types:

- `PublicSnapshot` contains roster, public turn state, drawing, scores, and deadlines but cannot contain the word or private choices.
- `DrawerSnapshot` adds the current word and any private choices or submitted guesses the drawer is entitled to see.
- `PublicLiveMessage` cannot contain the chosen word.
- `DrawerPrivateMessage` may contain the word, choices, and private guess text.
- `TurnRevealMessage` is the only message family that may make the word public.

The router accepts these families through separate effect variants rather than a generic `{ scope, message }` pair. Internal state is never serialized directly.

Before partial reveal, the server also treats guess text as potentially secret-bearing. A normalized exact match is automatically correct, and any other unconfirmed guess containing the normalized canonical word is redacted rather than broadcast. The drawer can still confirm semantic equivalents and acceptable misspellings.

### 4. Use an explicit repeated-guess state machine

The normal turn flow is:

```text
CHOOSE -> DRAW -> GUESS(1) -> RATE(1) -> PARTIAL_REVEAL(1)
                         |                         |
                         | all present correct     | cycles remain
                         v                         v
                    TURN_REVEAL              HINT -> GUESS(n+1)
                                                     |
                                         final cycle or all correct
                                                     v
                                                TURN_REVEAL
```

Each present participant other than the drawer may submit at most once per guess cycle until confirmed correct. `GUESS` ends when all eligible present guessers submit or its deadline expires. The drawer then assigns `cold`, `warm`, `hot`, or correct to every submission. Exact canonical matches are already correct. `RATE` ends when all submissions are handled or after `10 seconds * submission count`; on expiry, remaining submissions default to `cold`. With no submissions, rating is skipped.

Partial reveal exposes wrong guesses and their rating. A correct guess exposes only the successful slot. Correct slots remain ineligible for subsequent cycles. The turn reveals when all currently present guessers are correct or the configured number of cycles is exhausted.

Between unsuccessful cycles, hint behavior is selected by settings: `none` transitions immediately, `bonusDraw` accepts strokes for a short extension, and `typedSteer` accepts one short drawer hint that is rejected if it contains the normalized word.

Server-controlled phase completion removes the former need for a drawer `nextOrReveal` command.

### 5. Freeze participants and rotate by opportunity count

Starting a game freezes the ordered participant slot indexes from the currently present occupied slots. A game requires at least two and supports at most eight participants. New connections during play become spectators; they cannot enlarge the participant set.

The first drawer is random. Later drawers advance through the frozen slot order with wraparound. A round completes after each frozen participant has received one drawing opportunity, tracked by `turnsThisRound`, rather than by comparing slot indexes. An absent scheduled drawer is skipped and still consumes an opportunity so rounds cannot stall.

After every non-final round, the server enters an untimed `ROUND_END` phase instead of immediately starting another turn. Public snapshots expose each slot's points earned in the completed round alongside its cumulative score. Only the current host can acknowledge this screen; that command increments the round, clears the per-round counters, rotates to the next scheduled drawer, and starts the next timed `CHOOSE` phase. The final configured round still transitions directly to `GAME_END`.

Player identity belongs to the slot, so a replacement inherits its score and future drawing opportunity.

### 6. Make reconnect grace and slot claiming non-overlapping

An unexpected disconnect marks a slot absent and starts a 20-second reconnect grace. Its existing token can reclaim it during that period. Only after grace expires does the slot become claimable by a spectator; the first reducer-processed claim wins atomically, rotates the token, and invalidates the previous token. An intentional leave makes the slot claimable immediately.

If the active drawer disconnects during `CHOOSE`, `DRAW`, `RATE`, or a drawer-operated hint, the game suspends that turn, stores the prior phase and remaining duration, and starts the same 20-second grace. Reconnect resumes the prior phase with its remaining time. Grace expiry or intentional leave aborts the turn without points and rotates. Other disconnects do not pause the game and absent guessers do not block phase completion.

The host role immediately transfers to the next present participant slot by index and does not automatically transfer back after reconnect. The host can force-stop an active game only when they are the sole present participant.

### 7. Use one guarded next-deadline scheduler

The shell maintains at most one operating-system timer for the nearest game deadline. Every turn has a `turnId`; every phase entry has a monotonic `phaseRevision`. A scheduled deadline event includes both values and its deadline kind. The reducer ignores an event whose identifiers no longer match current state.

Clients receive absolute `endsAt` values and derive visual countdowns from them, but they never emit expiry decisions. Suspending a drawer cancels the phase deadline and stores the remaining duration; resumption creates a new phase revision.

This guards against timer cancellation races, delayed messages, and callbacks from an earlier turn.

### 8. Route directly across the small connection registry

With at most eight players plus a small number of spectators, v1 will iterate the server's connection registry for public delivery and use direct sends for drawer/slot delivery. This makes per-recipient projection and backpressure handling visible in one place. Bun topic broadcasting is unnecessary at this scale and would require an additional invariant around identical payloads.

If topic publish is introduced later, its API will accept only `PublicLiveMessage`; secret-bearing families will remain direct-send only.

### 9. Store drawings as bounded vector strokes

The client emits `beginStroke`, `appendStroke`, and `endStroke` commands. A stroke contains an ID, normalized width, color, ordered normalized points, and completion state. Pointer moves are batched at approximately 50 ms, but a batch appends to an existing stroke rather than becoming a new stroke.

The reducer accepts strokes only from the active drawer during normal draw or bonus-draw hint phases. It validates finite coordinates in `[0, 1]`, style bounds, batch size, message rate, and a per-turn point ceiling. Accepted chunks are appended in reducer order, relayed to non-drawers, and retained for public snapshots so reconnecting clients and late spectators can replay the picture.

### 10. Use symmetric, cycle-weighted scoring

When a guesser first becomes correct in cycle `n` of `G` configured cycles, the award is:

```text
award = (G - n + 1) / G
```

The guesser and drawer each receive the same award. Subjective non-correct ratings award no points. Scores are stored/displayed to two decimal places. Across a full round, this gives drawing and guessing comparable maximum earning potential without letting the drawer create points through subjective ratings.

### 11. Keep word selection private and non-repeating within a game

The word bank is a server-only module. On `CHOOSE`, the shell samples three distinct drawable words and provides them as reducer event data; only the drawer receives them. A normalized chosen word is not offered again in the same game until the bank is exhausted, after which the used-word set may reset. If the choose deadline expires, the server selects one of the offered options.

The initial curated contents and editorial process are replaceable content concerns; the engine depends only on the word-source interface.

### 12. Test invariants at the reducer and transport boundaries

Table-driven reducer tests will cover every valid transition and rejected role/phase combination. Property-style tests will assert that no `PublicSnapshot` or `PublicLiveMessage` before `TURN_REVEAL` contains the chosen word, even when guess text includes it. Fake-clock tests will cover stale deadlines, suspension, and resume. Browser/server tests will cover lobby start, a complete repeated-guess turn, reconnect replay, spectator behavior, slot claiming, rotation, and play again.

## Risks / Trade-offs

- [An in-memory process loses the game on restart] -> Treat restart loss as an explicit v1 behavior and keep all persistence abstractions out of the core.
- [A drawer can intentionally leak the word through drawing or a semantic hint] -> Enforce payload-level word filtering while accepting that the closed-circle trust model cannot police human behavior or pictures.
- [Typed hints can evade simple normalization] -> Block direct normalized containment and document that this protects accidents, not adversarial obfuscation.
- [Disconnect suspension complicates timers] -> Represent suspension explicitly, use stored remaining time, and guard all deadline events with turn and phase identifiers.
- [Accumulated vector points can consume memory] -> Bound chunks, rate, styles, and total points per turn; clear drawing data at turn completion.
- [Human correctness decisions are subjective] -> Auto-confirm exact matches and make subjective ratings score-neutral.
- [Direct delivery is less theoretically scalable than pub/sub] -> Prefer auditable routing for the fixed, tiny audience; scaling is a declared non-goal.

## Migration Plan

There is no existing application or persisted state to migrate. Implement the workspace and shared schemas first, then the reducer, server shell, client, and end-to-end tests. Deployment consists of starting the single Bun process and serving the built client. Rollback is replacement with the previous deployment; active game state is expected to be lost during either deployment or rollback.

## Open Questions

- Which curated words ship initially, and how large must the bank be for the expected maximum rounds without exhausting the no-repeat pool?
- Final visual styling, sound effects, and exact fixed durations for partial reveal, results, bonus drawing, and typed hint presentation can be selected during client implementation without changing the phase contract.
