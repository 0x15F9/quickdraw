# turn-engine Specification

## Purpose

Define authoritative timed turn progression, guessing, ratings, reveals, scoring, round transitions, and drawer recovery.

## Requirements

### Requirement: Server-authoritative phases and deadlines
The system SHALL own all game phases, phase transitions, eligibility decisions, and expiry decisions on the server, while providing clients an absolute display deadline for timed phases.

#### Scenario: Client clock reaches zero
- **WHEN** a client's rendered countdown reaches zero before the authoritative deadline event is processed
- **THEN** the client waits for server state and does not advance the phase locally

#### Scenario: Stale deadline arrives
- **WHEN** a deadline event carries a turn ID or phase revision that does not match current state
- **THEN** the reducer ignores it without changing game state

### Requirement: Private word choice
The system SHALL sample three distinct server-side word options for each turn, deliver them only to the drawer, and give the drawer two seconds by default to select one option before drawing begins.

#### Scenario: Drawer chooses an offered word
- **WHEN** the drawer submits a valid option index during `CHOOSE`
- **THEN** the system selects that option as the canonical word and enters `DRAW`

#### Scenario: Choose time expires
- **WHEN** the `CHOOSE` deadline expires before a valid selection
- **THEN** the server selects one of the offered options and enters `DRAW`

#### Scenario: Sampling within a game
- **WHEN** options are sampled and unused words remain available
- **THEN** the system does not offer a normalized chosen word already used in the current game

### Requirement: Initial drawing phase
The system SHALL give the active drawer a configured timed `DRAW` phase before the first guess cycle while preventing every other actor from modifying the drawing.

#### Scenario: Draw deadline expires
- **WHEN** the authoritative `DRAW` deadline expires
- **THEN** the system preserves the drawing and enters the first `GUESS` cycle

### Requirement: One guess per eligible player per cycle
The system SHALL allow each present participant other than the drawer to submit at most one guess in a guess cycle until that participant has been confirmed correct for the turn.

#### Scenario: Eligible guesser submits
- **WHEN** an eligible present guesser submits their first valid text during `GUESS`
- **THEN** the system records it privately for the drawer and marks that slot as submitted for the cycle

#### Scenario: Guesser submits twice
- **WHEN** the same slot submits another guess in the same cycle
- **THEN** the system rejects the later guess without replacing the first

#### Scenario: Correct player attempts another cycle
- **WHEN** a slot already confirmed correct submits during a later guess cycle
- **THEN** the system rejects the guess because that slot is no longer eligible

#### Scenario: Guess phase completes early
- **WHEN** every currently eligible present guesser has submitted
- **THEN** the system enters `RATE` without waiting for the guess deadline

#### Scenario: Guess deadline expires
- **WHEN** the authoritative guess deadline expires with eligible players who did not submit
- **THEN** the system enters `RATE` using only guesses actually submitted

### Requirement: Exact and drawer-confirmed correctness
The system SHALL automatically confirm normalized exact matches and SHALL allow the drawer to confirm semantic equivalents or acceptable misspellings during `RATE`.

#### Scenario: Exact canonical answer
- **WHEN** a guess normalizes exactly to the canonical word
- **THEN** the system marks the guesser correct without requiring drawer confirmation

#### Scenario: Drawer accepts an equivalent
- **WHEN** the drawer marks a pending submitted guess correct during `RATE`
- **THEN** the system marks that slot correct for the remainder of the turn

### Requirement: Drawer rates submitted guesses
The system SHALL require the drawer to resolve every non-automatic submission as `cold`, `warm`, `hot`, or correct during `RATE` and SHALL prevent other actors from rating guesses.

#### Scenario: Drawer rates all submissions
- **WHEN** the drawer resolves every pending submission
- **THEN** the system enters `PARTIAL_REVEAL` without waiting for the rating deadline

#### Scenario: Rating deadline expires
- **WHEN** the deadline of 10 seconds per submitted guess expires
- **THEN** the system assigns `cold` to every unresolved non-correct submission and enters `PARTIAL_REVEAL`

#### Scenario: No guesses were submitted
- **WHEN** a guess cycle ends without a submission
- **THEN** the system skips `RATE` and proceeds to the cycle outcome without creating a positive rating duration

#### Scenario: Guesser rates an answer
- **WHEN** a guesser or spectator attempts to rate or confirm a submitted guess
- **THEN** the system rejects the action without changing its status

### Requirement: Partial reveal and repeated cycles
The system SHALL show rated wrong answers after each cycle, indicate correct slots without showing their answer text, and repeat through the configured number of guess cycles unless all currently present guessers are correct.

#### Scenario: Some players remain incorrect and cycles remain
- **WHEN** `PARTIAL_REVEAL` completes with an incorrect present guesser and another configured cycle remains
- **THEN** the system applies the configured hint behavior and starts the next guess cycle

#### Scenario: Everyone present is correct
- **WHEN** all currently present guessers have become correct
- **THEN** the system ends repeated guessing and enters `TURN_REVEAL`

#### Scenario: Final cycle completes
- **WHEN** `PARTIAL_REVEAL` completes for the configured final guess cycle
- **THEN** the system enters `TURN_REVEAL` even if some guessers remain incorrect

### Requirement: Configurable hint behavior
The system SHALL support `none`, `bonusDraw`, and `typedSteer` hint modes between unsuccessful guess cycles.

#### Scenario: No hint mode
- **WHEN** another guess cycle is required and hint mode is `none`
- **THEN** the system starts the next `GUESS` cycle immediately

#### Scenario: Bonus drawing mode
- **WHEN** another guess cycle is required and hint mode is `bonusDraw`
- **THEN** the system gives the drawer a timed phase in which accepted strokes extend the retained drawing before the next guess cycle

#### Scenario: Typed steering mode
- **WHEN** another guess cycle is required and hint mode is `typedSteer`
- **THEN** the system lets the drawer submit one bounded hint for guessers before the next guess cycle

#### Scenario: Typed hint contains the word
- **WHEN** a normalized typed hint contains the normalized canonical word
- **THEN** the system rejects that hint and does not deliver it to guessers

### Requirement: Cycle-weighted symmetric scoring
The system SHALL award both the newly correct guesser and the drawer `(G - n + 1) / G` points when correctness is first established in cycle `n` of `G`, and SHALL award no points for non-correct closeness ratings.

#### Scenario: Player is correct in the first of three cycles
- **WHEN** a player first becomes correct in cycle 1 with 3 configured cycles
- **THEN** the system adds 1.00 point to that slot and 1.00 point to the drawer

#### Scenario: Player is correct in the final of three cycles
- **WHEN** a player first becomes correct in cycle 3 with 3 configured cycles
- **THEN** the system adds 0.33 points to that slot and 0.33 points to the drawer after two-decimal rounding

#### Scenario: Drawer rates a guess hot
- **WHEN** the drawer assigns `hot` without confirming correctness
- **THEN** the system records the reveal rating but awards no score

### Requirement: Drawer rotation and round completion
The system SHALL choose the first drawer randomly, rotate through frozen participant slots by index with wraparound, count one drawing opportunity per frozen participant per round, and end after the configured number of rounds.

#### Scenario: Random starting slot
- **WHEN** a valid game starts
- **THEN** the system uses supplied random selection to choose one frozen participant as first drawer

#### Scenario: Turn completes
- **WHEN** `TURN_REVEAL` finishes
- **THEN** the system increments the drawing-opportunity count and rotates to the next frozen participant slot

#### Scenario: Scheduled drawer is absent
- **WHEN** the next drawing opportunity belongs to an absent slot
- **THEN** the system skips that opportunity, counts it for round completion, and continues rotation

#### Scenario: Non-final round completes
- **WHEN** every frozen participant has received an opportunity in a non-final round
- **THEN** the system enters untimed `ROUND_END`, clears the active drawer, and presents each slot's completed-round score alongside its cumulative score

#### Scenario: Host starts the next round
- **WHEN** the host acknowledges `ROUND_END`
- **THEN** the system increments the round, resets per-round scores, rotates to the next present scheduled drawer, and starts a timed `CHOOSE` phase

#### Scenario: Non-host attempts to start the next round
- **WHEN** a non-host submits the next-round command during `ROUND_END`
- **THEN** the system rejects the command and remains paused with the completed-round scores unchanged

#### Scenario: Final round completes
- **WHEN** every frozen participant has received an opportunity in the configured final round
- **THEN** the system enters `GAME_END` and presents final scores

### Requirement: Active drawer disconnect suspension
The system SHALL suspend a drawer-operated phase for up to 20 seconds after an unexpected active-drawer disconnect, preserving the prior phase and remaining duration.

#### Scenario: Drawer reconnects during grace
- **WHEN** the active drawer restores their slot before suspension grace expires
- **THEN** the system resumes the suspended phase with its saved remaining duration and a new phase revision

#### Scenario: Drawer grace expires
- **WHEN** the active drawer does not reconnect before suspension grace expires
- **THEN** the system aborts the turn without awarding points, discards its partial drawing, counts the drawing opportunity, and rotates

#### Scenario: Active drawer intentionally leaves
- **WHEN** the active drawer intentionally releases their slot
- **THEN** the system aborts and rotates immediately without waiting for reconnect grace

#### Scenario: Non-drawer disconnects
- **WHEN** a guesser disconnects during an active turn
- **THEN** the system continues the phase and no longer counts that absent slot when deciding whether all present guessers are done or correct
