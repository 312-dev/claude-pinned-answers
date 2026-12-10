// Tests for pinned-answers: the visibility rule (hidden while an item is
// still the latest message, shown once a later model request adds output
// below it), the person's prompt acking nothing and leaving an open pane up, clearing by supersede and by clear_items, and acking
// from the pane.

import { expect, test } from 'claude-code/testing'
import type { EngineInterface, TurnStepChunk, TurnStepInput, TurnStepResult } from 'claude-code'

const PIN = 'mcp__pinned-answers__pin_item'
const CLEAR = 'mcp__pinned-answers__clear_items'

// The engine's model request, answered with an empty response.
async function* stepStub(_: EngineInterface, e: TurnStepInput): AsyncGenerator<TurnStepChunk, TurnStepResult> {
  const r: TurnStepResult = { turnId: e.turnId, index: e.index, answer: '', toolUses: [], stopReason: 'end_turn', usage: null }
  return r
}

const PANE = {
  plugin: 'pinned-answers',
  component: 'Pane',
  requestId: 'pinned-answers',
  props: {
    title: 'Needs attention',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

test('the pane follows the visibility rule, supersede and ack', async ($, on) => {
  // Hooks here stand for the engine beneath the mod: a pane registry.
  const open = new Set<string>()
  let turns = 0
  on('tool.register', (_, e) => ({ value: { tool: `mcp__pinned-answers__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => {
    open.add(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    open.delete(e.id)
    return { value: undefined }
  })
  on('ui.panes', () => ({
    value: [...open].map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })),
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', () => ({ turnId: `t${++turns}` }))
  const seen: string[] = []
  const texts: string[] = []
  on('prompt.submit', (_, e) => (seen.push(e.origin.kind), texts.push(e.text), { value: undefined, text: e.text }))
  on('prompt.autocomplete', () => ({ suggestions: [] }))
  on('prompt.edit', (_, e) => ({ text: e.text + e.inputText, cursor: e.cursor + e.inputText.length }))
  on('prompt.change', () => ({ text: '' }))
  on('turn.step', stepStub)
  on('turn.complete', () => ({ text: '' }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const turn = () => $.turn.start({ text: 'q', turnId: `t${turns + 1}` })
  let steps = 0
  const step = async () => {
    for await (const _ of $.turn.step({ turnId: `t${turns}`, index: steps++, model: 'm', messageCount: 0 })) void _
  }

  await turn()
  await step()
  await $.tool.call({ tool: PIN, kind: 'answer', topic: 'first', question: 'q1?', body: 'one' })
  expect(open.has('pinned-answers')).toBe(false)
  await step()
  expect(open.has('pinned-answers')).toBe(false) // its reply is the latest message: hidden
  await step()
  expect(open.has('pinned-answers')).toBe(true) // more output below it: shown

  await $.tool.call({ tool: PIN, kind: 'answer', topic: 'second', question: 'q2?', body: 'two', supersedes: ['A1'] })
  expect(open.has('pinned-answers')).toBe(false) // A1 superseded, A2 is latest: hidden

  await step()
  await step()
  expect(open.has('pinned-answers')).toBe(true)

  // Another session's message starts a turn of its own: A2 stays open.
  await $.prompt.submit({ text: 'from a peer', origin: { kind: 'peer' } } as never)
  await turn()
  await step()
  expect(open.has('pinned-answers')).toBe(true)

  // The person's prompt acks nothing, and the pane that is up stays up.
  await $.prompt.submit({ text: 'q', origin: { kind: 'composer' } } as never)
  await turn()
  expect(open.has('pinned-answers')).toBe(true)
  expect(seen.slice(0, 2)).toEqual(['peer', 'composer'])
  await step()
  await $.tool.call({ tool: PIN, kind: 'decision', topic: 'third', question: 'q3?', body: 'three' })
  await $.turn.complete({ turnId: `t${turns}`, answer: '', durationMs: 0, isAborted: false, reason: 'answer' })
  expect(open.has('pinned-answers')).toBe(true) // A2 was left alone: still shown
  await step()
  await step()

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /NEEDS ATTENTION/ }))?.text).toBe('📌 NEEDS ATTENTION · 2 open')
  // `#` lists the open items, decisions first; a sent `#d1` gets a note naming it.
  const typed = await $.prompt.autocomplete({ text: '#', cursor: 1, token: '#', start: 0 })
  expect(typed.suggestions.map(r => r.text)).toEqual(['#D1', '#A2'])
  const narrowed = await $.prompt.autocomplete({ text: 'ok #thi', cursor: 7, token: '#thi', start: 3 })
  expect(narrowed.suggestions.map(r => r.text)).toEqual(['#D1'])
  // Typing a reference expands that card; the last reference wins.
  const body = async (t: string) => (await ui.find({ type: 'Markdown', text: t })) !== undefined
  await $.prompt.edit({ origin: { kind: 'composer' }, text: 'ok #D1 then #A', cursor: 14, start: 14, end: 14, inputText: '2' } as never)
  expect(await body('two')).toBe(true)
  expect(await body('three')).toBe(false)
  await $.prompt.edit({ origin: { kind: 'composer' }, text: 'ok #A2 and #d', cursor: 13, start: 13, end: 13, inputText: '1' } as never)
  expect(await body('three')).toBe(true)
  await $.prompt.submit({ text: '#d1 yes', origin: { kind: 'composer' } } as never)
  expect(texts.at(-1)).toContain('- #D1 (decision, "third"): q3?')
  await $.prompt.submit({ text: 'no refs here', origin: { kind: 'composer' } } as never)
  expect(texts.at(-1)).toBe('no refs here')
  await step()
  await step()

  await ui.press({ key: 'ack:D1' }) // the decision draws first and starts expanded
  expect(open.has('pinned-answers')).toBe(true) // A2 still open
  await ui.unmount()

  await $.tool.call({ tool: CLEAR, ids: ['A2'], reason: 'acked' })
  expect(open.size).toBe(0)
})

test('an answer with a PNG shows a thumbnail sized from its header', async ($, on) => {
  // A real 800x400 PNG (one flat colour): the thumbnail keeps that 2:1 aspect in cells.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAyAAAAGQCAIAAADZR5NjAAAF60lEQVR42u3WMQ0AAAgEsdeFWWZcooGEsUkV3HSpaQAAHkUCAACDBQBgsAAADBYAAAYLAMBgAQAYLAAADBYAgMECADBYAAAYLAAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAwWAAABgsAwGABABgsAAAMFgCAwQIAMFgAABgsAACDBQBgsAAAMFgAAAYLAMBgAQBgsAAADBYAgMECADBYAAAYLAAAgwUAYLAAADBYAAAGCwDAYAEAYLAAAAwWAIDBAgDAYAEAGCwAAIMFAGCwAAAwWAAABgsAwGABAGCwAAAMFgCAwQIAwGABABgsAACDBQBgsAAAMFgAAAYLAMBgAQBgsAAADBYAgMECAMBgAQAYLAAAgwUAgMECADBYAAAGCwDAYAEAYLAAAAwWAIDBAgDAYAEAGCwAAIMFAIDBAgAwWAAABgsAAIMFAGCwAAAMFgCAwQIAwGABABgsAACDBQCAwQIAMFgAAAYLAACDBQBgsAAADBYAAAYLAMBgAQAYLAAAgwUAgMECADBYAAAGCwAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAIMFAIDBAgAwWAAABgsAAIMFAGCwAAAMFgAABgsAwGABABgsAAAMFgCAwQIAMFgAAAYLAACDBQBgsAAADBYAAAYLAMBgAQAYLAAADBYAgMECADBYAAAYLAAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAwWAAABgsAwGABABgsAAAMFgCAwQIAMFgAABgsAACDBQBgsAAAMFgAAAYLAMBgAQAYLBUAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAwWAAABgsAwGABAGCwAAAMFgCAwQIAMFgAABgsAACDBQBgsAAAMFgAAAYLAMBgAQBgsAAADBYAgMECAMBgAQAYLAAAgwUAYLAAADBYAAAGCwDAYAEAYLAAAAwWAIDBAgDAYAEAGCwAAIMFAIDBAgAwWAAABgsAwGABAGCwAAAMFgCAwQIAwGABABgsAACDBQCAwQIAMFgAAAYLAMBgqQAAYLAAAAwWAIDBAgDAYAEAGCwAAIMFAIDBAgAwWAAABgsAAIMFAGCwAAAMFgCAwQIAwGABABgsAACDBQCAwQIAMFgAAAYLAACDBQBgsAAADBYAAAYLAMBgAQAYLAAAgwUAgMECADBYAAAGCwAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAAwWAIDBAgAwWAAABgsAAIMFAGCwAAAMFgAABgsAwGABABgsAAAMFgCAwQIAMFgAAAZLAgAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAMFgAABgsAwGABABgsAAAMFgCAwQIAMFgAABgsAACDBQBgsAAAMFgAAAYLAMBgAQAYLAAADBYAgMECADBYAAAYLAAAgwUAYLAAADBYAAAGCwDAYAEAYLAAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAwWAAABgsAwGABAGCwAAAMFgCAwQIAwGABABgsAACDBQBgsAAAMFgAAAYLAMBgAQBgsAAADBYAgMECAMBgAQAYLAAAgwUAYLAAADBYAAAGCwDAYAEAYLAAAAwWAIDBAgDAYAEAGCwAAIMFAIDBAgAwWAAABgsAwGABAGCwAAAMFgCAwQIAwGABABgsAACDBQCAwQIAMFgAAAYLAACDBQBgsAAADBYAgMECAMBgAQAYLAAAgwUAgMECADBYAAAGCwAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAIMFAIDBAgAwWAAABgsAAIMFAGCwAAAMFgAABgsAwGABABgsAACDBQCAwQIAMFgAAAYLAACDBQBgsAAADBYAAAYLAMBgAQAYLAAADBYAgMECADBYAAAGCwAAgwUAYLAAAAwWAAAGCwDAYAEAGCwAAAwWAIDBAgAwWAAAGCwAAIMFAGCwAAAMFgAABgsAwGABABgsAAAuFr5qMnQ5WYRAAAAAAElFTkSuQmCC'
  const bytes = atob(png)
  const open = new Set<string>()
  on('tool.register', (_, e) => ({ value: { tool: `mcp__pinned-answers__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => (open.add(e.id), { value: { isPlaced: true } }))
  on('ui.panes', () => ({ value: [...open].map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', () => ({ turnId: 't' }))
  on('turn.step', stepStub)
  on('fs.read', (_, e) => (e.path === '/tmp/chart.png' ? { value: { base64: e.length === 24 ? btoa(bytes.slice(0, 24)) : png } } : { value: { base64: btoa('not a png at all, nope....') } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: bytes.length, mtimeMs: 0, isLink: false } }))
  const ran: string[][] = []
  on('session.machine', () => ({ value: { sysname: 'Darwin', release: '24', machine: 'arm64', packageManagers: [], runtimes: [] } }))
  on('process.run', (_, e) => (ran.push([...e.argv]), { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'q', turnId: 't1' })
  const bad = await $.tool.call({ tool: PIN, kind: 'answer', topic: 't', question: 'q', body: 'a', image: '/tmp/notes.txt' })
  expect('deny' in bad && typeof bad.deny === 'string').toBe(true)
  await $.tool.call({ tool: PIN, kind: 'answer', topic: 'chart', question: 'q?', body: 'see chart', image: '/tmp/chart.png' })
  for (const index of [0, 1]) for await (const _ of $.turn.step({ turnId: 't1', index, model: 'm', messageCount: 0 })) void _

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const img = await ui.find({ type: 'Image' })
  // bodyColumns 50, less 5 for the card: 45 across, 45 * 400/800 * 0.5 = 11.25 -> 11 rows.
  expect(img?.props.columns).toBe(45)
  expect(img?.props.rows).toBe(11)

  // A press on the thumbnail opens the file with the system's opener.
  await ui.press({ key: 'img:/tmp/chart.png' })
  // The sidebar badge hears the decision count once (none open here), then the image opens.
  expect(ran.map(r => (r[0] === '/bin/sh' ? ['badge', r.at(-1)] : r))).toEqual([['badge', '0'], ['open', '/tmp/chart.png']])
  await ui.unmount()
})

test('a pane with no room to show leaves a status-line hint', async ($, on) => {
  // A terminal under 144 columns: the engine keeps an unasked pane undrawn.
  const open = new Set<string>()
  const statuses: (string | undefined)[] = []
  on('tool.register', (_, e) => ({ value: { tool: `mcp__pinned-answers__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => (open.add(e.id), { value: { isPlaced: false, reason: 'narrow' } }))
  on('ui.panes', () => ({ value: [...open].map(id => ({ id, title: id, isShown: false, isFocused: false, isPlaced: false })) }))
  on('ui.status', (_, e) => (statuses.push(e.text), { value: undefined }))
  on('ui.close', (_, e) => (open.delete(e.id), { value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', () => ({ turnId: 't1' }))
  on('turn.step', stepStub)

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'q', turnId: 't1' })
  await $.tool.call({ tool: PIN, kind: 'answer', topic: 'narrow', question: 'q?', body: 'a' })
  for (const index of [0, 1]) for await (const _ of $.turn.step({ turnId: 't1', index, model: 'm', messageCount: 0 })) void _
  expect(statuses.at(-1)).toBe('📌 1 need attention · /attention to show')

  await $.tool.call({ tool: CLEAR, ids: ['A1'], reason: 'acked' })
  expect(statuses.at(-1)).toBe(undefined)
})
