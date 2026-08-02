# role-aware-protocol Specification

## Purpose

Define runtime command validation, actor authorization, secret-safe projections, and resilient per-recipient delivery.

## Requirements

### Requirement: Runtime-validated client commands
The system SHALL validate every incoming WebSocket command against a discriminated runtime schema and configured size limits before domain handling.

#### Scenario: Malformed command arrives
- **WHEN** a WebSocket message does not match any allowed command schema or exceeds its schema bounds
- **THEN** the system rejects it before invoking the game reducer

#### Scenario: Validly shaped command arrives
- **WHEN** a message matches a command schema
- **THEN** the system resolves its connection actor and submits the typed event for domain authorization

### Requirement: Role and phase authorization
The system SHALL authorize every validly shaped command against the bound actor, current phase, active turn, and cycle before mutating state.

#### Scenario: Drawer command arrives from a guesser
- **WHEN** a guesser sends a command reserved for the drawer
- **THEN** the reducer rejects it, reports an error to that connection, and makes no state change

#### Scenario: Delayed command targets an old cycle
- **WHEN** a command's turn or cycle identifiers do not match current state
- **THEN** the reducer rejects it without applying it to the current cycle

#### Scenario: Spectator attempts gameplay
- **WHEN** a spectator submits a drawing, guessing, rating, settings, or start command
- **THEN** the reducer rejects the action and preserves game state

### Requirement: Structural secret-bearing message separation
The system SHALL represent public live messages, drawer-private messages, slot-targeted messages, and turn-reveal messages as distinct delivery types, and public live messages SHALL be incapable of containing the canonical word or private choices.

#### Scenario: Public phase update is delivered
- **WHEN** the reducer emits a public phase or roster update before `TURN_REVEAL`
- **THEN** the router sends only a public message type that contains no canonical word or private choice

#### Scenario: Drawer receives private choices
- **WHEN** a turn enters `CHOOSE`
- **THEN** the router directly sends the three options only to the active drawer connection

#### Scenario: Turn reaches reveal
- **WHEN** the authoritative state enters `TURN_REVEAL`
- **THEN** the router may deliver a turn-reveal message containing the canonical word to players and spectators

### Requirement: Recipient-specific snapshots
The system SHALL construct snapshots from explicit public and drawer projections and SHALL never serialize internal game state directly.

#### Scenario: Guesser reconnects during a turn
- **WHEN** a guesser reconnects before turn reveal
- **THEN** the system sends the public roster, phase, scores, deadline, guess status, and retained drawing without the canonical word, choices, or other private guess text

#### Scenario: Drawer reconnects during a turn
- **WHEN** the active drawer reconnects before turn reveal
- **THEN** the system sends a drawer snapshot containing the public state plus the private word and drawer-visible submissions appropriate to the current phase

#### Scenario: Spectator joins late
- **WHEN** a spectator joins during an active turn
- **THEN** the system sends the same secret-stripped game view available to a guesser plus the retained drawing

### Requirement: Safe partial reveal
The system SHALL deliver wrong guess text and ratings during partial reveal, SHALL represent correct guesses by slot only, and SHALL redact any non-correct guess text containing the normalized canonical word.

#### Scenario: Rated wrong guess is safe
- **WHEN** a wrong guess does not contain the normalized canonical word
- **THEN** the partial-reveal message includes its text, slot, and assigned rating

#### Scenario: Correct guess is revealed
- **WHEN** a guess has been confirmed correct
- **THEN** the partial-reveal message identifies the successful slot without including the submitted answer text

#### Scenario: Unconfirmed text contains canonical word
- **WHEN** an unconfirmed submitted guess contains the normalized canonical word
- **THEN** the public partial reveal substitutes a redacted marker and does not transmit that text

### Requirement: Authoritative deadline messages
The system SHALL send absolute server-derived `endsAt` values and phase identifiers for timed phases while retaining sole authority to process expiry.

#### Scenario: Timed phase begins
- **WHEN** the server enters a timed phase
- **THEN** clients receive its phase, phase revision, and absolute end timestamp for display

#### Scenario: Client sends an expiry command
- **WHEN** a client attempts to advance the phase because its local countdown ended
- **THEN** the system rejects or ignores the attempt and waits for the server deadline event

### Requirement: Connection-bound actor identity
The system SHALL bind each open connection to exactly one spectator or player-slot actor after join or claim and SHALL keep live socket objects outside domain state.

#### Scenario: Slot is resumed on a new connection
- **WHEN** a valid reconnect binds a new connection to a slot
- **THEN** the system removes any stale connection binding for that slot and routes future slot-targeted messages to the new connection

#### Scenario: Socket closes
- **WHEN** a bound socket closes
- **THEN** the shell submits a disconnect event using its opaque connection and actor identifiers rather than passing the socket into the reducer

### Requirement: Per-recipient delivery failure isolation
The system SHALL route messages through the connection registry and SHALL prevent a slow or closed recipient from changing authoritative game state or blocking delivery to other recipients.

#### Scenario: One socket is closed during broadcast
- **WHEN** a public message is delivered and one registered socket can no longer accept it
- **THEN** the router records or cleans up that connection while continuing delivery to other recipients

#### Scenario: Recipient applies backpressure
- **WHEN** a socket reports backpressure during stroke or state delivery
- **THEN** the router applies its bounded delivery policy without allowing the client to control the reducer transition
