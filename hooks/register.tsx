// pinned-answers: a "Needs attention" side pane of items Claude pinned for the
// user: answers to their questions, and decisions Claude is waiting on.
//
// Claude pins an item with the pin_item tool (kind, topic, question, full
// markdown body, optional PNG shown as a thumbnail that opens on click) and
// clears one with clear_items, or by naming it in a later pin's `supersedes`.
// Each pin is labelled per chat, `1, `2... for decisions and A1, A2... for
// answers. Typing ` or # in the prompt box lists the open items, and a `2 or #A1 in a
// sent prompt gets a note for the model naming the item, so the reply targets it;
// every prompt also carries one listing the open items and their ages, and one
// naming no item carries the card open in the pane on screen. The card
// the draft's last `#` reference names expands as it is typed, and stays
// expanded once the prompt is sent.
// The user acks a card in the pane (click, or ctrl+x tab then `x`) or with
// /ack, and closing the pane acks every card. A new prompt acks nothing by
// itself: Claude clears the items that prompt dealt with, and the rest stay
// open. The pane draws decisions first, and shows while some open item has
// more output below it than its own reply, or once the turn has ended with a
// decision open (where the terminal is too narrow to place it, the status line
// points to /attention instead): an answer that is still the latest message is
// already readable in the chat. Claude can also highlight the chat's cmux
// sidebar row with a few words saying why, through highlight_chat or a pin's
// `highlight`; the person's next prompt here removes it. The board is
// kept with the conversation (`lasts: "transcript"`), so it comes back on
// --resume and starts empty after /clear.

import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { PinKind, PinnedBoard, PinnedImage } from '../types'
import { addPin, ageOf, closeByPerson, endTurn, isBehind, isNamed, isPaneWanted, kindOf, labelOf, labelled, ordered, refOf, removePins, setHighlight, startStep, startTurn } from './board'

const PANE = 'pinned-answers'
// Transparent: no fill under the cards, which carry their own borders.
const PANE_OPEN = { id: PANE, title: 'Needs attention', backgroundColor: 'transparent' } as const
const PIN_TOOL = 'mcp__pinned-answers__pin_item'
// Prompt origins that are the person's own: typed at the terminal, or sent
// through the Remote Control bridge from a phone or the web.
const PERSON_ORIGINS: ReadonlySet<string> = new Set(['composer', 'bridge'])
const CLEAR_TOOL = 'mcp__pinned-answers__clear_items'
const HIGHLIGHT_TOOL = 'mcp__pinned-answers__highlight_chat'
const OWN_TOOL = /^mcp__pinned-answers__/
const TEAL = '#3AA99F'
const ORANGE = '#DA702C'
const BLUE = '#4385BE'
const EDGE = '#343331'

const EMPTY: PinnedBoard = { pins: [], step: 0, seq: 0 }
// Change the tag when PinnedBoard's fields change: values an earlier version
// stored then read as EMPTY instead of as the wrong shape.
const board = atom({ plugin: 'pinned-answers', key: 'board' } as const, EMPTY, {
  shape: 'board-2',
})
const expanded = atom({ plugin: 'pinned-answers', key: 'expanded' } as const, null)

const PIN_DESCRIPTION = [
  "Pin an item in the user's \"Needs attention\" side pane, where it stays until it is resolved.",
  "Call it in the same reply for every answer to a question the user asked (kind 'answer'),",
  "and for every decision you are waiting on from them (kind 'decision': a yes/no, a choice, a go-ahead),",
  'including when that reply is the last message of your turn: the pane holds an answer back while it is',
  'still the latest message, and shows a decision once your turn ends.',
  'Pass it restated in full: a few sentences of markdown, self-contained, readable without the chat around it',
  '(for a decision: the options and your recommendation).',
  'Skip it for chit-chat, confirmations and progress reports on a task.',
  'Each pin gets a label, `1, `2... (a backtick and a number) for decisions and A1, A2... for answers, which the user may',
  'reply by ("`2 yes", "#A1 thanks"); a prompt that names one carries a note saying which item it is.',
  'When this replaces an earlier pin (a correction, or the same question answered again),',
  'list the earlier labels in `supersedes` and they clear.',
  'To also highlight this chat in the sidebar, pass `highlight` with a few words saying why (see highlight_chat).',
  'Returns the labels of the items still open.',
].join(' ')

const HIGHLIGHT_DESCRIPTION = [
  "Highlight this chat in the user's cmux sidebar: its row gets an orange wash and a line with your reason,",
  'so it stands out among their other chats. Use it when this chat needs them more than an ordinary pin says:',
  'something is blocked on them, broke, or is ready for them to try. `reason` is a few words ("build is ready to test").',
  "It lasts until the user's next message in this chat; an empty reason removes it sooner.",
  'pin_item takes the same `highlight` when the highlight goes with a pin.',
].join(' ')

const CLEAR_DESCRIPTION = [
  'Clear pinned items by label (`2, A1) or id. When the user sends a message, first clear every open item that message dealt with',
  "(answered the decision, followed up on the answer, said it is done): reason 'acked'.",
  "Clear one that later work makes wrong or moot with reason 'superseded', and so too each answer gone stale:",
  "its subject finished, or several of the user's messages old with nothing since needing it.",
  'Each user message comes with a note listing the open items and their ages.',
  'A message of theirs about something else clears nothing: leave those items open, so the pane shows them.',
  'Returns the labels of the items still open.',
].join(' ')


type PinInput = { kind?: unknown; topic?: unknown; question?: unknown; body?: unknown; image?: unknown; supersedes?: unknown; highlight?: unknown }

// A cell is about twice as tall as it is wide, so a picture W px wide and H px
// tall fills `columns` cells across and columns * H / W * CELL_ASPECT rows down.
const CELL_ASPECT = 0.5
const MAX_IMAGE_ROWS = 20
// Bytes up to this size travel with the drawing, which works inside tmux too;
// a larger file is named instead, for the terminal to read itself.
const MAX_INLINE_BYTES = 2 * 1024 * 1024
// The engine refuses an inline PNG with a side past this many pixels, and with
// it the whole pane's tree; a larger picture is named for the terminal too.
const MAX_INLINE_SIDE = 4096

// Reads a PNG's pixel size from its IHDR chunk; null for anything else.
async function readPng($: EngineInterface, path: string): Promise<PinnedImage | null> {
  if (!path.startsWith('/')) return null
  const head = await $.fs.read(path, { as: 'bytes', length: 24 }).catch(() => null)
  if (head === null) return null
  const b = Uint8Array.from(atob(head.base64), c => c.charCodeAt(0))
  const isPng = b.length === 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47
  if (!isPng) return null
  const at = (i: number) => b[i] ?? 0
  const u32 = (i: number) => ((at(i) << 24) | (at(i + 1) << 16) | (at(i + 2) << 8) | at(i + 3)) >>> 0
  return { path, width: u32(16), height: u32(20) }
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}
type ClearInput = { ids?: unknown; reason?: unknown }
type HighlightInput = { reason?: unknown }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function ids(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []
}

function hhmm(at: number): string {
  const d = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function summary(b: PinnedBoard): string {
  if (b.pins.length === 0) return 'Nothing is pinned.'
  return 'Open: ' + ordered(b).map(p => `${labelOf(p)} (${kindOf(p)}: ${p.topic})`).join(', ')
}

// `` `2 `` (a decision), `#A1` (an answer; `#D2` still names a decision): a
// reference to an open item in a prompt.
const REF = /(?:#([DA]\d+)|`(\d+))(?![\w`])/gi
const refsIn = (text: string) => [...text.matchAll(REF)].map(m => (m[1] !== undefined ? m[1] : `\`${m[2] ?? ''}`))

// The note added under a prompt that names open items, so the model reads
// exactly which items the person meant.
function refNote(b: PinnedBoard, text: string): string | null {
  const named = refsIn(text)
  const pins = b.pins.filter(p => named.some(ref => isNamed(p, ref)))
  if (pins.length === 0) return null
  const lines = pins.map(p => `- ${refOf(p)} (${kindOf(p)}, "${p.topic}"): ${p.question || p.answer.slice(0, 200)}`)
  return ['[pinned items this message names]', ...lines].join('\n')
}

// Beside each prompt of the person's, for the model only: every open item with
// its age in the person's prompts, and the standing order to clear what is
// done. Chats left to remember the board let answers pile up; this puts it in
// front of the model at the one moment it decides what a message dealt with.
export const STALE_PROMPTS = 3
function openNote(b: PinnedBoard): string | null {
  if (b.pins.length === 0) return null
  const lines = ordered(b).map(p => {
    const age = ageOf(b, p)
    const when = age === null ? 'pinned before ages were kept' : age === 0 ? 'pinned in your last reply' : `pinned ${age} of the user's messages ago`
    return `- ${labelOf(p)} (${kindOf(p)}, "${p.topic}"), ${when}`
  })
  return [
    "[pinned-answers: items open in the user's Needs attention pane]",
    ...lines,
    "Start this reply with clear_items (reason 'acked') on every item this message dealt with. Also clear (reason 'superseded')",
    `every answer that has gone stale: its subject is finished, a later item replaced it, or it is ${STALE_PROMPTS} or more of the user's messages old`,
    "and nothing since has needed it. Keep a decision open only while you are still waiting on the user for it.",
  ].join('\n')
}

// The card open in the pane on screen as the person sent a prompt that names
// no item: what they were reading, so a reply that would be unclear on its own
// ("yes", "go with B", "why?") is taken as being about it.
function viewedNote(p: (PinnedBoard['pins'])[number]): string {
  return [
    `[pinned-answers: the user had ${refOf(p)} (${kindOf(p)}, "${p.topic}") open in the Needs attention pane as they sent this]`,
    `Question: ${p.question}`,
    p.answer.length > 1500 ? `${p.answer.slice(0, 1500)}...` : p.answer,
    'If the message reads as a reply to this item, or would be ambiguous in the conversation otherwise, take it as being about this item.',
    'If it plainly concerns something else, ignore this note.',
  ].join('\n')
}

// The open item the last `#` reference in a draft names, if any.
function lastRef(b: PinnedBoard, text: string): string | null {
  const named = refsIn(text)
  for (const ref of named.reverse()) {
    const hit = b.pins.find(p => isNamed(p, ref))
    if (hit !== undefined) return hit.id
  }
  return null
}

// Expands the card the draft's last `#` reference names; a draft naming none
// leaves the pane as the person last set it.
async function followDraft($: EngineInterface, text: string): Promise<void> {
  const id = lastRef(await read($, board), text)
  if (id !== null && (await read($, expanded)) !== id) await update($, expanded, () => id)
}

function kind(value: unknown): PinKind | null {
  if (value === undefined || value === 'answer') return 'answer'
  return value === 'decision' ? 'decision' : null
}

// The card that starts expanded: the oldest decision with output below it,
// else the newest answer with output below it, else the newest item.
function defaultCard(b: PinnedBoard): string | null {
  const older = b.pins.filter(p => isBehind(b, p))
  const decision = older.find(p => kindOf(p) === 'decision')
  return (decision ?? older[older.length - 1] ?? b.pins[b.pins.length - 1])?.id ?? null
}

// The expanded card: the one the user chose, else the default.
async function openCard($: EngineInterface): Promise<string | null> {
  const b = await read($, board)
  const chosen = await read($, expanded)
  return b.pins.some(p => p.id === chosen) ? chosen : defaultCard(b)
}

// The decision count and highlight last handed to cmux-sidebar-decisions; a
// reload starts it over, so both are written again at the next sync.
let published: string | null = null

// Hands the chat's open-decision count and highlight reason to
// `cmux-sidebar-decisions` (Grayson's dotfiles), which badges the chat's cmux
// sidebar row orange and washes it while highlighted. Only on a change; a
// machine without the script, or a chat outside cmux, does nothing.
async function publishSidebar($: EngineInterface, b: PinnedBoard): Promise<void> {
  const n = String(b.pins.filter(p => kindOf(p) === 'decision').length)
  const highlight = b.highlight ?? ''
  if (`${n}\n${highlight}` === published) return
  published = `${n}\n${highlight}`
  const script = 'f="$HOME/.local/bin/cmux-sidebar-decisions"; [ -x "$f" ] && exec "$f" "$1" "$2"; exit 0'
  await $.process.run(['/bin/sh', '-c', script, 'sh', n, highlight], { timeoutMs: 15000 }).catch(() => undefined)
}

// Opens or closes the pane to match the board: shown while any open item has
// later output below it, or the turn has ended with a decision open; a
// prompt's hold delays only an opening (see board.ts).
async function sync($: EngineInterface): Promise<void> {
  const b = await read($, board)
  await publishSidebar($, b)
  const pane = (await $.ui.panes()).find(p => p.id === PANE)
  const isWanted = isPaneWanted(b, pane !== undefined)
  let isPlaced = pane?.isPlaced ?? false
  if (isWanted && pane === undefined) isPlaced = (await $.ui.open(PANE_OPEN)).isPlaced
  if (!isWanted && pane !== undefined) await $.ui.close({ id: PANE })
  // A pane opened unasked waits undrawn below 144 columns, so a narrow
  // terminal would hide the items without a sign. The status line says so.
  await $.ui.status(isWanted && !isPlaced ? `📌 ${b.pins.length} need attention · /attention to show` : undefined)
}

async function remove($: EngineInterface, gone: readonly string[]): Promise<PinnedBoard> {
  const b = await update($, board, b => removePins(b, gone), { lasts: 'transcript' })
  await sync($)
  return b
}

async function pin($: EngineInterface, input: PinInput) {
  const topic = text(input.topic)
  const answer = text(input.body)
  const k = kind(input.kind)
  if (topic === '' || answer === '') return { deny: 'pin_item needs a topic and a body.' }
  if (k === null) return { deny: "pin_item: kind is 'answer' or 'decision'." }
  const imagePath = text(input.image)
  const image = imagePath === '' ? null : await readPng($, imagePath)
  if (imagePath !== '' && image === null) return { deny: `pin_item: ${imagePath} is not a readable PNG (give an absolute path).` }
  const gone = ids(input.supersedes)
  const added = { kind: k, topic, question: text(input.question), answer, at: Date.now(), ...(image === null ? {} : { image }) }
  const reason = text(input.highlight)
  const b = await update($, board, b => {
    const pinned = addPin(b, added, gone)
    return reason === '' ? pinned : setHighlight(pinned, reason)
  }, { lasts: 'transcript' })
  const id = labelOf(b.pins.at(-1) ?? { id: '' } as never)
  await update($, expanded, () => null)
  await sync($)
  return { result: `Pinned as ${id}. ${summary(b)}` }
}

// The one line a call of this mod's tools draws in the transcript: what it
// pinned, cleared or highlighted. A pin's label comes from its result.
function toolLine(tool: string, input: unknown, output: unknown, isRunning: boolean): { head: string; tail: string; color: string } {
  const args = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const said = typeof output === 'string' ? output : JSON.stringify(output ?? '')
  if (tool === PIN_TOOL) {
    const isDecision = args.kind === 'decision'
    const label = /Pinned as (`\d+|[DA]\d+)/.exec(said)?.[1]
    const what = isDecision ? 'decision' : 'answer'
    return { head: isRunning || label === undefined ? `Pinning ${what}` : `Pinned ${label} ${what}`, tail: text(args.topic), color: isDecision ? ORANGE : TEAL }
  }
  if (tool === CLEAR_TOOL) return { head: `Cleared ${ids(args.ids).join(', ')}`, tail: text(args.reason), color: BLUE }
  const reason = text(args.reason)
  return { head: reason === '' ? 'Highlight removed' : 'Highlighted chat', tail: reason, color: ORANGE }
}

async function clear($: EngineInterface, input: ClearInput) {
  const b = await remove($, ids(input.ids))
  return { result: `Cleared. ${summary(b)}` }
}

async function highlight($: EngineInterface, input: HighlightInput) {
  const reason = text(input.reason)
  await update($, board, b => setHighlight(b, reason), { lasts: 'transcript' })
  await sync($)
  return { result: reason === '' ? 'Highlight removed.' : "Highlighted until the user's next message here." }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'pin_item',
      title: 'Pin item',
      description: PIN_DESCRIPTION,
      isDeferred: false,
      isConcurrencySafe: true,
      inputSchema: {
        type: 'object',
        properties: {
          kind: {
            type: 'string',
            enum: ['answer', 'decision'],
            description: "'answer' to a question the user asked; 'decision' you are waiting on from them.",
          },
          topic: { type: 'string', description: 'Two or three words naming the subject, e.g. "auth retries".' },
          question: { type: 'string', description: "The user's question, or the decision asked of them, in one line." },
          body: {
            type: 'string',
            description: 'The full answer, or the options and your recommendation; markdown, a few sentences, self-contained.',
          },
          image: { type: 'string', description: 'Optional absolute path to a PNG that goes with it (a chart, a screenshot); shown as a thumbnail.' },
          supersedes: { type: 'array', items: { type: 'string' }, description: 'Labels (or ids) of earlier pins this one replaces.' },
          highlight: { type: 'string', description: 'Optional: also highlight this chat in the sidebar; a few words saying why.' },
        },
        required: ['kind', 'topic', 'question', 'body'],
        additionalProperties: false,
      },
    })
    await $.tool.register({
      name: 'clear_items',
      title: 'Clear pinned items',
      description: CLEAR_DESCRIPTION,
      isDeferred: false,
      isConcurrencySafe: true,
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', items: { type: 'string' } },
          reason: { type: 'string', enum: ['acked', 'superseded'] },
        },
        required: ['ids'],
        additionalProperties: false,
      },
    })
    await $.tool.register({
      name: 'highlight_chat',
      title: 'Highlight chat',
      description: HIGHLIGHT_DESCRIPTION,
      isDeferred: false,
      isConcurrencySafe: true,
      inputSchema: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'A few words saying why the chat needs the user; empty removes the highlight.' },
        },
        required: ['reason'],
        additionalProperties: false,
      },
    })
    await $.command.register({ name: 'attention', description: 'Show the Needs attention pane' })
    await $.command.register({
      name: 'ack',
      description: 'Acknowledge the expanded pinned item (or: /ack all, /ack `2, /ack A1)',
      argumentHint: '[all | id]',
    })
    await update($, board, labelled, { lasts: 'transcript' })
    await sync($)
    return next(e)
  })

  // Served at tool.call, which answers the call ahead of the permission
  // prompt: pinning and highlighting write only this mod's own state and the
  // chat's sidebar note.
  on('tool.call', { tool: PIN_TOOL }, async ($, e) => pin($, e as unknown as PinInput))
  on('tool.call', { tool: CLEAR_TOOL }, async ($, e) => clear($, e as unknown as ClearInput))
  on('tool.call', { tool: HIGHLIGHT_TOOL }, async ($, e) => highlight($, e as unknown as HighlightInput))

  // A prompt the person sent (Enter at the prompt, or through Remote Control)
  // acks nothing itself; it keeps a closed pane from opening while Claude
  // clears the items that prompt dealt with (see board.ts). Turns that other senders start,
  // such as another session's message or a background task's notification,
  // hold nothing: no item can have been answered by them.
  // Beside the prompt, for the model only, go a note listing the open items
  // with their ages (openNote) and, when a `2 or #A1 names an open item, a note
  // spelling out which, so the reply cannot attach it to the wrong one.
  on('prompt.submit', async ($, e, next) => {
    if (!PERSON_ORIGINS.has(e.origin.kind)) return next(e)
    // What the person is looking at as they send: the card open in a pane on
    // screen, read before the prompt moves the expanded card.
    const pane = (await $.ui.panes()).find(p => p.id === PANE)
    const viewedId = pane?.isPlaced === true && pane.isShown ? await openCard($) : null
    await update($, board, startTurn, { lasts: 'transcript' })
    const ref = lastRef(await read($, board), e.text)
    await update($, expanded, () => ref)
    await sync($)
    if (e.command !== undefined) return next(e)
    const b = await read($, board)
    const viewed = refsIn(e.text).length > 0 ? undefined : b.pins.find(p => p.id === viewedId)
    const notes = [refNote(b, e.text), viewed === undefined ? null : viewedNote(viewed), openNote(b)].filter((n): n is string => n !== null)
    return next(notes.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...notes] })
  })

  // ` or # in the prompt box lists the open items, decisions first; taking one
  // writes `2 or #A1.
  on('prompt.autocomplete', { token: /^[#`]/ }, async ($, e, next) => {
    const mine = await next(e)
    const q = e.token.slice(1).toUpperCase()
    const rows = ordered(await read($, board))
      .filter(p => q === '' || refOf(p).slice(1).toUpperCase().startsWith(q) || p.topic.toUpperCase().includes(q))
      .map(p => ({ text: refOf(p), label: `${refOf(p)} ${p.topic}`, description: p.question }))
    return { suggestions: [...mine.suggestions, ...rows] }
  })

  // As the person types, the card their last `2 or #A1 names expands. Taking a
  // row from the `#` list fills the box without an edit, hence prompt.change.
  on('prompt.edit', async ($, e, next) => {
    const box = await next(e)
    await followDraft($, box.text)
    return box
  })
  on('prompt.change', async ($, e, next) => {
    await followDraft($, e.text)
    return next(e)
  })

  // Each main-loop model request adds output below the items pinned before
  // it, which is what makes one worth showing in the pane.
  on('turn.step', async function* ($, e, next) {
    if (e.agentId === undefined) {
      await update($, board, startStep, { lasts: 'transcript' })
      await sync($)
    }
    return yield* next(e)
  })

  // The end of a main-loop turn releases a prompt's hold, so an item the
  // prompt left alone shows even when the reply took a single step.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, board, endTurn, { lasts: 'transcript' })
      await sync($)
    }
    return next(e)
  })

  // `x` while the pane has the keyboard acks the expanded card. A key hook
  // rather than a Button hotkey, so the button can read "[x] ack".
  on('ui.key', { component: 'Pane', requestId: PANE, key: 'x' }, async $ => {
    const id = await openCard($)
    if (id !== null) {
      await remove($, [id])
      await update($, expanded, () => null)
    }
    return {}
  })

  // A pane outlasts /clear, but the board does not: the new chat starts empty.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') await $.ui.close({ id: PANE })
    return next(e)
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE && e.origin.kind === 'person') {
      await update($, board, closeByPerson, { lasts: 'transcript' })
      await update($, expanded, () => null)
    }
    return next(e)
  })

  on('command.run', { command: 'attention' }, async $ => {
    const b = await read($, board)
    await $.ui.open(PANE_OPEN)
    return { text: summary(b) }
  })

  on('command.run', { command: 'ack' }, async ($, e) => {
    const b = await read($, board)
    const arg = e.args.trim()
    const target = arg === 'all' ? b.pins.map(p => p.id) : arg !== '' ? [arg] : [(await read($, expanded)) ?? defaultCard(b)]
    const gone = b.pins.filter(p => target.some(ref => ref !== null && isNamed(p, ref))).map(p => p.id)
    if (gone.length === 0) return { text: 'Nothing to ack.' }
    const left = await remove($, gone)
    await update($, expanded, () => null)
    return { text: `Acked ${b.pins.filter(p => gone.includes(p.id)).map(labelOf).join(', ')}. ${summary(left)}` }
  })

  // This mod's tool calls draw as one quiet line in the transcript: the pane
  // already shows the item in full, so the call's input (the whole body) and
  // its result would only say it twice. The ctrl+o transcript and --verbose
  // (isExpanded) draw them as usual, and so does a call that errored.
  on('ui.render', { component: 'ToolUse', props: { tool: OWN_TOOL } }, async ($, e, next) => {
    const call = e.props
    if (call.isExpanded === true || call.isErrored || call.isInterrupted) return next(e)
    const { Text } = $.ui.resolve(e)
    const line = toolLine(call.tool, call.input, call.output, call.isRunning)
    return <Text>{[<Text color={line.color}>{`📌 ${line.head}`}</Text>, <Text dimColor>{line.tail === '' ? '' : ` · ${line.tail}`}</Text>]}</Text>
  })
  on('ui.render', { component: 'ToolResult', props: { tool: OWN_TOOL } }, async ($, e, next) => {
    if (e.props.isExpanded === true || e.props.isErrored) return next(e)
    const { Box } = $.ui.resolve(e)
    return <Box />
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Markdown, Image } = $.ui.resolve(e)
    const b = await read($, board)
    const openId = await openCard($)

    const ack = (id: string) => async () => {
      await remove($, [id])
      await update($, expanded, () => null)
    }
    const toggle = (id: string) => () => update($, expanded, () => (id === openId ? '' : id))

    // The picture fills the card's width at the PNG's own aspect, up to
    // MAX_IMAGE_ROWS; a click opens the full file. Five columns go to the
    // card's border and padding (four) and the column a Button card keeps at
    // its left for the focus bar (one).
    const thumbnail = async (img: PinnedImage) => {
      const room = Math.max(8, e.props.bodyColumns - 5)
      let columns = room
      let rows = Math.round((columns * img.height * CELL_ASPECT) / img.width)
      if (rows > MAX_IMAGE_ROWS) {
        rows = MAX_IMAGE_ROWS
        columns = Math.max(1, Math.round((rows * img.width) / (img.height * CELL_ASPECT)))
      }
      rows = Math.max(1, Math.min(255, rows))
      columns = Math.min(255, columns)
      const stat = await $.fs.stat(img.path).catch(() => null)
      if (stat === null) return <Text dimColor>{`🖼 ${basename(img.path)} (missing)`}</Text>
      const isInline = stat.size <= MAX_INLINE_BYTES && img.width <= MAX_INLINE_SIDE && img.height <= MAX_INLINE_SIDE
      const source =
        isInline
          ? { png: (await $.fs.read(img.path, { as: 'bytes' })).base64 }
          : { file: img.path, format: 'png' as const }
      const open = async () => {
        const { sysname } = await $.session.machine()
        await $.process.run([sysname === 'Darwin' ? 'open' : 'xdg-open', img.path])
      }
      return (
        <Button key={`img:${img.path}`} plain label={`Open ${basename(img.path)}`} onPress={open}>
          <Box flexDirection="column">
            <Image source={source} columns={columns} rows={rows} alt={`🖼 ${basename(img.path)}`} />
            <Text dimColor>{`🖼 ${basename(img.path)} · click to open`}</Text>
          </Box>
        </Button>
      )
    }

    const header = (p: (typeof b.pins)[number], key: string) => {
      const isDecision = kindOf(p) === 'decision'
      return (
        // One line: a long topic is cut with an ellipsis, and the time keeps
        // its width instead of wrapping a character per row.
        <Box key={key} flexDirection="row" justifyContent="space-between">
          <Box flexGrow={1} flexShrink={1}>
            <Button key={`hdr:${key}`} plain onPress={toggle(p.id)}>
              <Text wrap="truncate-end">
                <Text bold color={isDecision ? ORANGE : TEAL}>{labelOf(p)}</Text>
                <Text color={isDecision ? ORANGE : TEAL}>{` ${p.topic}`}</Text>
              </Text>
            </Button>
          </Box>
          <Box flexShrink={0} paddingLeft={1}>
            <Text dimColor>{isBehind(b, p) ? hhmm(p.at) : `${hhmm(p.at)} latest`}</Text>
          </Box>
        </Box>
      )
    }
    // With more than one item open, each kind gets a section header above its
    // cards; the card headers carry only the label and topic, in the kind's color.
    const list = ordered(b)
    const isSectioned = list.length > 1
    const cards = []
    // Rows of the list above the open card's header, for the sticky header.
    let openRow = -1
    let rows = 0
    for (const [i, p] of list.entries()) {
      const isOpen = p.id === openId
      if (isSectioned && kindOf(p) !== kindOf(list[i - 1] ?? ({} as never))) {
        const isDecision = kindOf(p) === 'decision'
        const n = list.filter(q => kindOf(q) === kindOf(p)).length
        cards.push(
          <Text key={`sec:${kindOf(p)}`} bold color={isDecision ? ORANGE : TEAL}>
            {`${isDecision ? 'DECISIONS' : 'ANSWERS'} · ${n}`}
          </Text>,
        )
        rows += 1
      }
      if (isOpen) openRow = rows + 1
      rows += 3
      const parts = [header(p, `h:${p.id}`)]
      if (isOpen) {
        if (p.question !== '') parts.push(<Text dimColor italic>{p.question}</Text>)
        parts.push(<Markdown text={p.answer} />)
        if (p.image !== undefined) parts.push(await thumbnail(p.image))
        parts.push(
          <Button key={`ack:${p.id}`} plain dimColor onPress={ack(p.id)}>
            [x] ack
          </Button>,
        )
      }
      cards.push(
        <Box key={`card:${p.id}`} flexDirection="column" borderStyle="round" borderColor={isOpen ? BLUE : EDGE} paddingX={1}>
          {parts}
        </Box>,
      )
    }

    // Sticky header: once the open card's own header has scrolled above the
    // window, a copy stays under the title. A collapsed card is three rows
    // (border, header, border), a section header one, and only the open card
    // is taller, so its header's row is counted while the list is built.
    const open = list.find(p => p.id === openId)
    const isStuck = open !== undefined && openRow >= 0 && e.props.scroll.offset > openRow
    return (
      <Box flexDirection="column">
        <Text dimColor>{`📌 NEEDS ATTENTION · ${b.pins.length} open`}</Text>
        {isStuck && open !== undefined ? (
          <Box key="sticky" flexDirection="column" borderStyle="round" borderColor={BLUE} paddingX={1}>
            {header(open, 'sticky-h')}
          </Box>
        ) : null}
        <Box flexDirection="column" overflowY="scroll" flexGrow={1}>
          {b.pins.length === 0 ? <Text dimColor>Nothing pinned.</Text> : cards}
        </Box>
      </Box>
    )
  })
}
