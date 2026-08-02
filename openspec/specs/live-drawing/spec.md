# live-drawing Specification

## Purpose

Define the authoritative representation, validation, relay, and recovery behavior for live drawings.

## Requirements

### Requirement: Normalized vector strokes
The system SHALL represent a drawing as an ordered collection of vector strokes containing an ID, bounded color and width, normalized points, and completion state.

#### Scenario: Drawer starts and completes a stroke
- **WHEN** the active drawer sends valid begin, append, and end commands
- **THEN** the system stores one stroke whose points retain command order and whose coordinates render proportionally across canvas sizes

#### Scenario: Pointer points are batched
- **WHEN** the drawer sends multiple append batches for one stroke ID
- **THEN** the system appends those points to the existing stroke rather than creating a separate stroke per batch

### Requirement: Drawing role and phase authorization
The system SHALL accept drawing commands only from the active drawer during `DRAW` or a `bonusDraw` hint phase.

#### Scenario: Guesser sends a stroke
- **WHEN** a guesser submits a validly shaped stroke command
- **THEN** the system rejects it and leaves the retained drawing unchanged

#### Scenario: Drawer draws during guessing
- **WHEN** the drawer submits a stroke during `GUESS`, `RATE`, or `PARTIAL_REVEAL`
- **THEN** the system rejects it and leaves the retained drawing unchanged

#### Scenario: Drawer draws during bonus hint
- **WHEN** the active drawer submits a valid stroke during a `bonusDraw` hint phase
- **THEN** the system appends and relays it as a continuation of the turn drawing

### Requirement: Bounded stroke ingestion
The system SHALL reject non-finite or out-of-range coordinates, invalid styles, oversized chunks, excessive message rates, and drawing data beyond the configured per-turn point ceiling.

#### Scenario: Coordinate is outside the canvas range
- **WHEN** a stroke chunk contains a coordinate outside `[0, 1]` or a non-finite number
- **THEN** the system rejects the command without appending any point from that invalid chunk

#### Scenario: Chunk exceeds its point limit
- **WHEN** an append command contains more points than the protocol limit
- **THEN** the system rejects the command before reducer mutation

#### Scenario: Turn reaches its point ceiling
- **WHEN** accepting another chunk would exceed the per-turn point ceiling
- **THEN** the system rejects that chunk and reports a bounded error to the drawer

### Requirement: Ordered live relay
The system SHALL relay each accepted stroke update in authoritative order to connected non-drawers without echoing it back to the drawer.

#### Scenario: Stroke chunk is accepted
- **WHEN** the reducer accepts a drawer's stroke update
- **THEN** every connected guesser and spectator receives the corresponding public stroke update in reducer order

#### Scenario: Drawer receives local echo
- **WHEN** the server relays an accepted stroke update
- **THEN** the router excludes the active drawer because that client already rendered its local input

### Requirement: Drawing retention and replay
The system SHALL retain the current turn's accepted drawing on the server and include it in public snapshots until the turn is completed or aborted.

#### Scenario: Guesser reconnects
- **WHEN** a guesser reconnects during an active turn
- **THEN** the public snapshot contains all retained strokes needed to reconstruct the current picture

#### Scenario: Spectator joins late
- **WHEN** a spectator connects during an active turn
- **THEN** the spectator can reconstruct the full current picture before processing subsequent live chunks

#### Scenario: Drawer reconnects after suspension
- **WHEN** the active drawer reconnects within grace
- **THEN** the drawer snapshot restores the retained drawing before the suspended phase resumes

#### Scenario: Turn is aborted
- **WHEN** active-drawer grace expires or the active drawer intentionally leaves
- **THEN** the system discards that turn's partial drawing before rotating
