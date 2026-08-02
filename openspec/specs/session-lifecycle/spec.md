# session-lifecycle Specification

## Purpose

Define the lifecycle, roster, reconnect, host-authority, and replay rules for the single ephemeral game session.

## Requirements

### Requirement: Single ephemeral session
The system SHALL host exactly one in-memory game session per server process and SHALL discard its roster, game state, and scores when that process restarts.

#### Scenario: All connections share the session
- **WHEN** multiple clients connect to the running server
- **THEN** each client is joined to or observes the same session rather than being assigned to separate rooms

#### Scenario: Server restarts
- **WHEN** the server process restarts during or after a game
- **THEN** the system starts with a new empty lobby and does not recover the previous session

### Requirement: Player slots and spectators
The system SHALL maintain at most eight stable, join-ordered player slots, and SHALL treat additional or ineligible connections as spectators.

#### Scenario: Client joins an available lobby slot
- **WHEN** an unbound client joins the lobby while a player slot is available
- **THEN** the system assigns the next stable slot index and issues a reconnect token for that slot

#### Scenario: Ninth client connects
- **WHEN** all eight player slots are occupied and another client connects
- **THEN** the system admits that client as a spectator without authority to perform player actions

#### Scenario: Client connects during a game
- **WHEN** an unbound client connects after participants have been frozen for an active game
- **THEN** the system admits that client as a spectator even if an unused lobby slot index exists

### Requirement: Frozen game participants
The system SHALL freeze the ordered set of currently present occupied player slots when a game starts and SHALL use that set for drawer rotation until the game ends.

#### Scenario: Host starts a valid game
- **WHEN** the host starts from the lobby with valid settings and at least two present occupied slots
- **THEN** the system freezes those slot indexes as participants and begins the game

#### Scenario: Host attempts an invalid start
- **WHEN** the host starts with fewer than two present occupied slots or invalid settings
- **THEN** the system rejects the command and remains in the lobby

#### Scenario: Spectator claims a participant slot
- **WHEN** a spectator validly claims a participant slot during a game
- **THEN** the claimant assumes that existing participant identity rather than adding a new participant

### Requirement: Reconnect grace and slot claims
The system SHALL give an unexpectedly disconnected player slot a 20-second exclusive reconnect grace before allowing a spectator to claim it.

#### Scenario: Token holder reconnects during grace
- **WHEN** a client presents the disconnected slot's valid token before grace expires
- **THEN** the system restores that client to the slot without changing its score or participant identity

#### Scenario: Spectator claims after grace
- **WHEN** reconnect grace has expired and a spectator is the first valid claimant for the missing slot
- **THEN** the system assigns the slot and inherited score to that spectator, rotates the reconnect token, and invalidates the prior token

#### Scenario: Spectator claims during grace
- **WHEN** a spectator without the existing token attempts to claim a disconnected slot before grace expires
- **THEN** the system rejects the claim and leaves the slot reserved

#### Scenario: Two spectators race to claim
- **WHEN** multiple valid claims target the same claimable slot
- **THEN** the first claim processed by the authoritative reducer succeeds and every later claim is rejected

#### Scenario: Player intentionally leaves
- **WHEN** a player intentionally releases their slot
- **THEN** the system makes the slot claimable immediately without reconnect grace

### Requirement: Slot identity retains score
The system SHALL associate cumulative game score and rotation identity with the slot rather than the person currently controlling it.

#### Scenario: Replacement takes a slot
- **WHEN** a spectator claims a missing participant slot
- **THEN** the replacement sees and continues with that slot's existing score and scheduled drawer position

### Requirement: Host authority and reassignment
The system SHALL assign one present player slot as host, restrict lobby settings and game start to the host, and immediately reassign the host when the current host disconnects.

#### Scenario: Non-host changes settings
- **WHEN** a non-host player attempts to change lobby settings or start the game
- **THEN** the system rejects the command without changing state

#### Scenario: Host disconnects
- **WHEN** the current host disconnects
- **THEN** the system assigns host authority to the next present participant slot by index with wraparound and announces the new host

#### Scenario: Former host reconnects
- **WHEN** a former host reconnects after authority was reassigned
- **THEN** the system restores their slot without automatically returning host authority

### Requirement: Controlled game stop and replay
The system SHALL allow the sole present host to stop an active, incomplete game and SHALL support returning the retained occupied roster to the lobby after results.

#### Scenario: Sole present host force-stops
- **WHEN** the host is the only present participant and requests a force stop during an active game
- **THEN** the system ends the incomplete game and returns the retained roster to the lobby

#### Scenario: Host cannot force-stop for a group
- **WHEN** the host requests a force stop while another participant is present
- **THEN** the system rejects the request and continues the active game

#### Scenario: Host chooses play again
- **WHEN** the game is showing final results and the host requests play again
- **THEN** the system returns occupied slots and settings to the lobby and resets scores and game progress on the next valid start
