// The board's rules, apart from the engine: what a pin, a new turn and the
// user's closing the pane do to the pinned answers, and when the pane shows.
// register.tsx keeps the board in $.state and calls these.

import type { PinnedAnswer, PinnedBoard } from '../types'

/** Adds an answer in the current turn, dropping the ids it supersedes. */
export function addPin(b: PinnedBoard, pin: Omit<PinnedAnswer, 'id' | 'turn'>, supersedes: readonly string[]): PinnedBoard {
  const added: PinnedAnswer = { ...pin, id: `a${b.seq + 1}`, turn: b.turn }
  return { ...b, seq: b.seq + 1, pins: [...b.pins.filter(p => !supersedes.includes(p.id)), added] }
}

/** Drops answers by id (acked or superseded). */
export function removePins(b: PinnedBoard, ids: readonly string[]): PinnedBoard {
  return { ...b, pins: b.pins.filter(p => !ids.includes(p.id)) }
}

/** A new main-loop turn: the answers pinned so far are now older than the latest reply. */
export function startTurn(b: PinnedBoard): PinnedBoard {
  return { ...b, turn: b.turn + 1 }
}

/** The user closed the pane by hand: that acks every answer it held. */
export function closeByPerson(b: PinnedBoard): PinnedBoard {
  return { ...b, pins: [] }
}

/** The pane shows while some open answer is older than the current turn. */
export function isPaneWanted(b: PinnedBoard): boolean {
  return b.pins.some(p => p.turn < b.turn)
}
