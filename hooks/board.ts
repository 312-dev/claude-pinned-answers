// The board's rules, apart from the engine: what a pin, a new prompt, a new
// model request and the user's closing the pane do to the pinned answers,
// and when the pane shows. register.tsx keeps the board in $.state and calls
// these.
//
// Steps count main-loop model requests. pin_answer is a tool call in step S;
// the reply text after it arrives in step S+1, which is the latest message.
// Step S+2 starts only when S+1 ended in another tool call, so by then more
// output sits below the answer and the pane is worth showing.

import type { PinnedAnswer, PinnedBoard } from '../types'

/** Adds an answer in the current step, dropping the ids it supersedes. */
export function addPin(b: PinnedBoard, pin: Omit<PinnedAnswer, 'id' | 'step'>, supersedes: readonly string[]): PinnedBoard {
  const added: PinnedAnswer = { ...pin, id: `a${b.seq + 1}`, step: b.step }
  return { ...b, seq: b.seq + 1, pins: [...b.pins.filter(p => !supersedes.includes(p.id)), added] }
}

/** Drops answers by id (acked or superseded). */
export function removePins(b: PinnedBoard, ids: readonly string[]): PinnedBoard {
  return { ...b, pins: b.pins.filter(p => !ids.includes(p.id)) }
}

/** The user sent a new prompt: they have seen every answer pinned before it, which acks them all. */
export function startTurn(b: PinnedBoard): PinnedBoard {
  return { ...b, pins: [] }
}

/** A new main-loop model request within the turn. */
export function startStep(b: PinnedBoard): PinnedBoard {
  return { ...b, step: b.step + 1 }
}

/** The user closed the pane by hand: that acks every answer it held. */
export function closeByPerson(b: PinnedBoard): PinnedBoard {
  return { ...b, pins: [] }
}

/** True once more output follows the answer than the reply it was pinned with. */
export function isBehind(b: PinnedBoard, p: PinnedAnswer): boolean {
  return b.step - p.step >= 2
}

/** The pane shows while some open answer is behind later output. */
export function isPaneWanted(b: PinnedBoard): boolean {
  return b.pins.some(p => isBehind(b, p))
}
