// The board's rules, apart from the engine: what a pin, a new prompt, a new
// model request, the end of a turn and the user's closing the pane do to the
// pinned items, and when the pane shows. register.tsx keeps the board in
// $.state and calls these.
//
// Steps count main-loop model requests. pin_item is a tool call in step S;
// the reply text after it arrives in step S+1, which is the latest message.
// Step S+2 starts only when S+1 ended in another tool call, so by then more
// output sits below the item and the pane is worth showing. Once the turn
// ends, an open decision shows whether or not it is buried: the chat is now
// waiting on it, and its sidebar badge already says so.
//
// A prompt from the person acks nothing by itself: an item stays open until
// Claude clears it (the prompt dealt with it) or the person acks it in the
// pane. So that an item the prompt answered does not flash into the pane
// before Claude has cleared it, the prompt keeps a closed pane from opening
// for two steps, or until the turn ends, whichever comes first. A pane that is
// already open stays open.
//
// Claude can also highlight the chat itself in the cmux sidebar, with a few
// words saying why; the highlight lasts until the person's next prompt here.

import type { PinKind, PinnedAnswer, PinnedBoard } from '../types'

/** The kind a pin was made with; pins stored before kinds existed are answers. */
export function kindOf(p: PinnedAnswer): PinKind {
  return p.kind ?? 'answer'
}

/**
 * The name an item goes by on screen: a decision is a backtick and its
 * number (`` `3 ``), an answer its label (`A1`); a pin stored before labels
 * goes by its id.
 */
export function labelOf(p: PinnedAnswer): string {
  const label = p.label ?? p.id
  const n = /^D(\d+)$/.exec(label)?.[1]
  return n === undefined ? label : `\`${n}`
}

/** How a prompt names the item: `` `3 `` for a decision, `#A1` for an answer. */
export function refOf(p: PinnedAnswer): string {
  const label = labelOf(p)
  return label.startsWith('`') ? label : `#${label}`
}

/** True when `ref` names this item: its id, stored label (`D3`) or shown one (`` `3 ``), with or without `#`, case ignored. */
export function isNamed(p: PinnedAnswer, ref: string): boolean {
  const r = ref.trim().replace(/^#/, '').toUpperCase()
  return p.id === ref || [p.id, p.label ?? '', labelOf(p)].some(name => name !== '' && name.toUpperCase() === r)
}

/** Gives every unlabelled pin the next D or A label, oldest first; a no-op once all have one. */
export function labelled(b: PinnedBoard): PinnedBoard {
  if (b.pins.every(p => p.label !== undefined)) return b
  let dseq = b.dseq ?? 0
  let aseq = b.aseq ?? 0
  const pins = b.pins.map(p => {
    if (p.label !== undefined) return p
    return { ...p, label: kindOf(p) === 'decision' ? `D${++dseq}` : `A${++aseq}` }
  })
  return { ...b, pins, dseq, aseq }
}

/** Adds an item in the current step under the next D or A label, dropping the items it supersedes. */
export function addPin(b: PinnedBoard, pin: Omit<PinnedAnswer, 'id' | 'step' | 'label' | 'prompt'>, supersedes: readonly string[]): PinnedBoard {
  const base = labelled(b)
  const isDecision = (pin.kind ?? 'answer') === 'decision'
  const dseq = (base.dseq ?? 0) + (isDecision ? 1 : 0)
  const aseq = (base.aseq ?? 0) + (isDecision ? 0 : 1)
  const label = isDecision ? `D${dseq}` : `A${aseq}`
  const added: PinnedAnswer = { ...pin, id: label, label, step: base.step, prompt: base.prompts ?? 0 }
  const kept = base.pins.filter(p => !supersedes.some(ref => isNamed(p, ref)))
  return { ...base, dseq, aseq, pins: [...kept, added] }
}

/** Drops items by id or label (acked, resolved or superseded). */
export function removePins(b: PinnedBoard, refs: readonly string[]): PinnedBoard {
  return { ...b, pins: b.pins.filter(p => !refs.some(ref => isNamed(p, ref))) }
}

/**
 * The person sent a prompt: hold the pane back while Claude clears what it
 * dealt with. The chat's sidebar highlight goes too: they are here.
 */
export function startTurn(b: PinnedBoard): PinnedBoard {
  const { highlight: _, ...rest } = b
  return { ...rest, hold: b.step + 2, isIdle: false, prompts: (b.prompts ?? 0) + 1 }
}

/** How many of the person's prompts have come since the item was pinned; null for a pin stored before prompts were counted. */
export function ageOf(b: PinnedBoard, p: PinnedAnswer): number | null {
  return p.prompt === undefined ? null : (b.prompts ?? 0) - p.prompt
}

/** Highlights the chat's sidebar row with a short reason; an empty reason removes it. */
export function setHighlight(b: PinnedBoard, reason: string): PinnedBoard {
  const { highlight: _, ...rest } = b
  return reason === '' ? rest : { ...rest, highlight: reason }
}

/**
 * The turn ended: whatever is still open and behind later output may show, and
 * so may an open decision, buried or not, since the chat now waits on it.
 */
export function endTurn(b: PinnedBoard): PinnedBoard {
  return { ...b, hold: Math.min(b.hold ?? 0, b.step), isIdle: true }
}

/** A new main-loop model request within the turn. */
export function startStep(b: PinnedBoard): PinnedBoard {
  return { ...b, step: b.step + 1 }
}

/** The user closed the pane by hand: that acks every item it held. */
export function closeByPerson(b: PinnedBoard): PinnedBoard {
  return { ...b, pins: [] }
}

/** True once more output follows the item than the reply it was pinned with. */
export function isBehind(b: PinnedBoard, p: PinnedAnswer): boolean {
  return b.step - p.step >= 2
}

/**
 * The pane shows while some open item is behind later output, or while the
 * chat is idle with a decision open. A prompt's hold only keeps a closed pane
 * from opening; a pane already up stays up.
 */
export function isPaneWanted(b: PinnedBoard, isOpen = false): boolean {
  const isWaiting = b.isIdle !== false && b.pins.some(p => kindOf(p) === 'decision')
  return (isOpen || b.step >= (b.hold ?? 0)) && (isWaiting || b.pins.some(p => isBehind(b, p)))
}

/** Pins in the order the pane draws them: decisions first, then answers, each oldest first. */
export function ordered(b: PinnedBoard): PinnedAnswer[] {
  return [...b.pins.filter(p => kindOf(p) === 'decision'), ...b.pins.filter(p => kindOf(p) === 'answer')]
}
