// The pinned-answers mod's $.state contract: the board of pinned answers kept
// with each conversation, and the pane's own view state.

/** One answer Claude pinned to a question of the user's. */
export type PinnedAnswer = {
  /** Short id Claude names it by when it supersedes or clears it (`a3`). */
  id: string
  /** A few words naming what the question was about, drawn on the card header. */
  topic: string
  /** The user's question, as Claude restated it. */
  question: string
  /** The full answer, markdown, self-contained. */
  answer: string
  /** A PNG that goes with the answer, shown as a thumbnail under it. */
  image?: PinnedImage
  /** When it was pinned, epoch milliseconds. */
  at: number
  /** The main-loop turn it was pinned in (see PinnedBoard.turn). */
  turn: number
}

/** A PNG on this machine, with its pixel size read from its header. */
export type PinnedImage = { path: string; width: number; height: number }

/** Everything kept with the conversation (`lasts: "transcript"`). */
export type PinnedBoard = {
  /** Unacked answers, oldest first. */
  pins: PinnedAnswer[]
  /** Main-loop turns started so far; a pin from an earlier turn is no longer on screen. */
  turn: number
  /** The last id number handed out. */
  seq: number
}

declare module 'claude-code' {
  interface PluginState {
    'pinned-answers': {
      board: Shaped<PinnedBoard>
      /** The card the user expanded; null means the default card. */
      expanded: string | null
      /** True once the user closed the pane by hand; a new pin clears it. */
      snoozed: boolean
    }
  }
}
