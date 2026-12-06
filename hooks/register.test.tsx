// Tests for pinned-answers: the visibility rule (hidden while the only open
// answer is the current turn's, shown once one is older), clearing by
// supersede, and acking from the pane.

import { expect, test } from 'claude-code/testing'

const PIN = 'mcp__pinned-answers__pin_answer'
const CLEAR = 'mcp__pinned-answers__clear_answers'

const PANE = {
  plugin: 'pinned-answers',
  component: 'Pane',
  requestId: 'pinned-answers',
  props: {
    title: 'Answers',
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

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const turn = () => $.turn.start({ text: 'q', turnId: `t${turns + 1}` })

  await turn()
  await $.tool.call({ tool: PIN, topic: 'first', question: 'q1?', answer: 'one' })
  expect(open.has('pinned-answers')).toBe(false) // only the latest answer: hidden

  await turn()
  expect(open.has('pinned-answers')).toBe(true) // a1 is now older: shown

  await $.tool.call({ tool: PIN, topic: 'second', question: 'q2?', answer: 'two', supersedes: ['a1'] })
  expect(open.has('pinned-answers')).toBe(false) // a1 superseded, a2 is latest: hidden

  await turn()
  expect(open.has('pinned-answers')).toBe(true)

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /ANSWERS/ }))?.text).toBe('📌 ANSWERS · 1 open')
  await ui.press({ key: 'ack:a2' })
  expect(open.has('pinned-answers')).toBe(false) // acked: nothing open
  await ui.unmount()

  await $.tool.call({ tool: CLEAR, ids: ['a2'], reason: 'acked' })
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
  on('fs.read', (_, e) => (e.path === '/tmp/chart.png' ? { value: { base64: e.length === 24 ? btoa(bytes.slice(0, 24)) : png } } : { value: { base64: btoa('not a png at all, nope....') } }))
  on('fs.stat', () => ({ value: { kind: 'file', size: bytes.length, mtimeMs: 0, isLink: false } }))
  const ran: string[][] = []
  on('session.machine', () => ({ value: { sysname: 'Darwin', release: '24', machine: 'arm64', packageManagers: [], runtimes: [] } }))
  on('process.run', (_, e) => (ran.push([...e.argv]), { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.turn.start({ text: 'q', turnId: 't1' })
  const bad = await $.tool.call({ tool: PIN, topic: 't', question: 'q', answer: 'a', image: '/tmp/notes.txt' })
  expect('deny' in bad && typeof bad.deny === 'string').toBe(true)
  await $.tool.call({ tool: PIN, topic: 'chart', question: 'q?', answer: 'see chart', image: '/tmp/chart.png' })
  await $.turn.start({ text: 'q', turnId: 't2' })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const img = await ui.find({ type: 'Image' })
  // bodyColumns 50, less 5 for the card: 45 across, 45 * 400/800 * 0.5 = 11.25 -> 11 rows.
  expect(img?.props.columns).toBe(45)
  expect(img?.props.rows).toBe(11)

  // A press on the thumbnail opens the file with the system's opener.
  await ui.press({ key: 'img:/tmp/chart.png' })
  expect(ran).toEqual([['open', '/tmp/chart.png']])
  await ui.unmount()
})
