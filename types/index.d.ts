// The pinned-answers mod's $.state contract: the board of items that need the
// user's attention, kept with each conversation, and the pane's own view state.

/** An answer to the user's question, or a decision Claude is waiting on from them. */
export type PinKind = 'answer' | 'decision'

/** One item Claude pinned for the user. */
export type PinnedAnswer = {
  /** Short id Claude names it by when it supersedes or clears it: its label, or `a3` on pins stored before labels. */
  id: string
  /** What the pane and the user call it: `D` and a number for a decision, `A` and a number for an answer, counted per chat. */
  label?: string
  /** Answer or decision; absent on pins stored before kinds existed, which are answers. */
  kind?: PinKind
  /** A few words naming what it is about, drawn on the card header. */
  topic: string
  /** The user's question as Claude restated it, or the decision asked of them. */
  question: string
  /** The full answer, or the options and Claude's recommendation; markdown, self-contained. */
  answer: string
  /** A PNG that goes with the answer, shown as a thumbnail under it. */
  image?: PinnedImage
  /** When it was pinned, epoch milliseconds. */
  at: number
  /** The main-loop model request it was pinned in (see PinnedBoard.step). */
  step: number
  /** PinnedBoard.prompts when it was pinned; absent on pins stored before prompts were counted. */
  prompt?: number
}

/** A PNG on this machine, with its pixel size read from its header. */
export type PinnedImage = { path: string; width: number; height: number }

/** Everything kept with the conversation (`lasts: "transcript"`). */
export type PinnedBoard = {
  /** Open items, oldest first. */
  pins: PinnedAnswer[]
  /** Main-loop model requests started so far; a pin two or more behind has later output below it. */
  step: number
  /** The pane stays hidden until `step` reaches this; set by the person's prompt, released when the turn ends. */
  hold?: number
  /** False from the person's prompt until the turn ends; an open decision shows while the chat is idle. Absent on boards stored before it, read as idle. */
  isIdle?: boolean
  /** The person's prompts sent so far in this chat; an item's age is counted in them. */
  prompts?: number
  /** Why Claude highlighted this chat in the cmux sidebar, a few words; absent when it is not highlighted. Cleared by the person's next prompt. */
  highlight?: string
  /** The last `a` id number handed out, before labels existed. */
  seq: number
  /** The last decision and answer label numbers handed out. */
  dseq?: number
  aseq?: number
}

declare module 'claude-code' {
  interface PluginState {
    'pinned-answers': {
      board: Shaped<PinnedBoard>
      /** The card the user expanded; null means the default card. */
      expanded: string | null
    }
  }
}
