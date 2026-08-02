## Why

Quickdraw needs a complete first version of its single-session party game, with live drawing and timed guessing while ensuring the secret word cannot reach guessers before the reveal. The project is currently an empty scaffold, so the game rules, protocol, lifecycle, and client/server boundaries need to be established together before implementation.

## What Changes

- Add an in-memory, server-authoritative game for one fixed session with a lobby, configurable rounds, rotating drawers, timed phases, scoring, results, and replay with the retained roster.
- Add player slots, lightweight reconnect tokens, spectators, host reassignment, disconnect grace, vacant-slot claiming, and deterministic participant rotation.
- Add the complete choose, draw, repeated guess/rate/partial-reveal/hint, turn-reveal flow, including automatic completion when all present guessers are correct.
- Add role-aware WebSocket commands and recipient-specific server messages that structurally prevent the chosen word from reaching guessers before turn reveal.
- Add normalized, replayable vector strokes for live drawing, reconnect recovery, and late spectators.
- Add a server-only word bank that supplies private choices to the drawer without distributing the bank to clients.
- Establish a Bun workspace using Elysia and TypeBox for the server, Vue 3/Vite with Nuxt UI for the client, and a shared TypeScript protocol package.
- Keep v1 ephemeral and single-process, with no database, multi-room support, Redis, full authentication, chat, or client-authoritative timers.

## Capabilities

### New Capabilities

- `session-lifecycle`: Lobby membership, participant slots, spectators, host authority, reconnect and slot-claim behavior, starting/stopping games, and returning to the lobby.
- `turn-engine`: Authoritative phase transitions, word selection, repeated guess cycles, drawer ratings, hints, reveal rules, scoring, drawer rotation, rounds, and game completion.
- `role-aware-protocol`: Validated client commands, actor and phase authorization, recipient-specific snapshots/messages, secret-word isolation, and authoritative deadline delivery.
- `live-drawing`: Normalized stroke capture, bounded stroke-chunk ingestion, ordered relay, server-side retention, and drawing replay after reconnect or spectator join.

### Modified Capabilities

None.

## Impact

- Introduces workspace packages for the Elysia/Bun server, Vue/Vite client, and shared schemas/types.
- Defines the WebSocket API and all public, drawer-private, slot-targeted, and reveal message contracts.
- Adds in-memory game state, a pure reducer/effect boundary, deadline scheduling, connection routing, and a server-private word source.
- Adds browser UI for the lobby, drawing canvas, guessing, drawer moderation, partial reveals, scores, reconnects, and results.
- Adds automated reducer, protocol, secrecy, timer, lifecycle, and end-to-end gameplay tests.
