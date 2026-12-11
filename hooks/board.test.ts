// Tests for the board's rules: a new prompt acks nothing but holds the pane
// back until Claude has had a step to clear what it dealt with, or the turn
// ends; the pane shows only for an item with more output below it than its
// own reply; closing the pane acks every item; decisions draw first.

import { expect, test } from 'claude-code/testing'

import { addPin, ageOf, closeByPerson, endTurn, labelOf, refOf, isPaneWanted, labelled, ordered, removePins, startStep, startTurn } from './board'
import type { PinKind, PinnedBoard } from '../types'

const EMPTY: PinnedBoard = { pins: [], step: 0, seq: 0 }
const pin = (topic: string, kind: PinKind = 'answer') => ({ kind, topic, question: `${topic}?`, answer: topic, at: 0 })

test('an item shows once later output in the same turn follows its reply', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('first'), [])
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s) // its reply: still the latest message
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s) // the reply ended in another tool call: more output below
  expect(isPaneWanted(s)).toBe(true)
})

test('a turn-ending item survives the next prompt and shows when that turn ends', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('skipped'), [])
  s = startStep(s) // its reply ends the turn
  s = endTurn(s)
  expect(isPaneWanted(s)).toBe(false)

  s = startTurn(s) // the person writes about something else
  expect(s.pins.map(p => p.topic)).toEqual(['skipped'])
  s = startStep(s) // a one-step reply
  expect(isPaneWanted(s)).toBe(false) // held while Claude could still clear it
  s = endTurn(s)
  expect(isPaneWanted(s)).toBe(true)
})

test('a prompt holds the pane for two steps, then shows what was not cleared', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('answered'), [])
  s = addPin(s, pin('skipped', 'decision'), [])
  s = endTurn(startStep(s))

  s = startTurn(s)
  s = startStep(s) // Claude clears what the prompt dealt with
  s = removePins(s, ['A1'])
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s)
  expect(isPaneWanted(s)).toBe(true)
  expect(s.pins.map(p => p.topic)).toEqual(['skipped'])
})

test('an item the prompt answered never shows once cleared', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('answered'), [])
  s = endTurn(startStep(s))
  s = startStep(startTurn(s))
  s = removePins(s, ['A1'])
  s = endTurn(startStep(s))
  expect(isPaneWanted(s)).toBe(false)
})

test('closing the pane acks its items; a later item shows alone', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('first'), [])
  s = startStep(startStep(s))
  expect(isPaneWanted(s)).toBe(true)

  s = closeByPerson(s)
  expect(isPaneWanted(s)).toBe(false)
  expect(s.pins.map(p => p.id)).toEqual([])

  s = addPin(s, pin('second'), [])
  s = startStep(s)
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s)
  expect(isPaneWanted(s)).toBe(true)
  expect(s.pins.map(p => p.topic)).toEqual(['second'])
})

test('decisions draw before answers; pins without a kind are answers', () => {
  let s = addPin(EMPTY, pin('old answer'), [])
  s = addPin(s, pin('a decision', 'decision'), [])
  s = { ...s, pins: [...s.pins, { id: 'a9', topic: 'stored before kinds', question: '', answer: 'x', at: 0, step: 0 }] }
  expect(ordered(s).map(p => p.topic)).toEqual(['a decision', 'old answer', 'stored before kinds'])
})

test('a prompt does not hide a pane that is already open', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('open decision', 'decision'), [])
  s = startStep(startStep(s))
  expect(isPaneWanted(s, false)).toBe(true) // shown

  s = startTurn(s) // the person writes while the pane is up
  expect(isPaneWanted(s, true)).toBe(true) // stays up
  expect(isPaneWanted(s, false)).toBe(false) // a closed pane still waits for the hold
})

test('decisions and answers are labelled D1, D2 and A1 apiece; refs match either case', () => {
  let s = addPin(EMPTY, pin('first answer'), [])
  s = addPin(s, pin('first decision', 'decision'), [])
  s = addPin(s, pin('second decision', 'decision'), [])
  expect(s.pins.map(p => p.label)).toEqual(['A1', 'D1', 'D2'])
  s = removePins(s, ['d1'])
  expect(s.pins.map(p => p.label)).toEqual(['A1', 'D2'])
  s = addPin(s, pin('third decision', 'decision'), ['D2'])
  expect(s.pins.map(p => p.label)).toEqual(['A1', 'D3']) // numbers are never reused
  // On screen a decision is a backtick and its number; any of its names finds it.
  expect(s.pins.map(labelOf)).toEqual(['A1', '`3'])
  expect(s.pins.map(refOf)).toEqual(['#A1', '`3'])
  for (const ref of ['`3', 'D3', '#d3']) expect(removePins(s, [ref]).pins.map(p => p.label)).toEqual(['A1'])
  expect(removePins(s, ['#A1']).pins.map(p => p.label)).toEqual(['D3'])
})

test('pins stored before labels get one, and keep answering to their old id', () => {
  const old: PinnedBoard = { pins: [{ id: 'a9', kind: 'decision', topic: 'old', question: '', answer: 'x', at: 0, step: 0 }], step: 0, seq: 9 }
  const s = labelled(old)
  expect(s.pins.map(p => p.label)).toEqual(['D1'])
  expect(removePins(s, ['a9']).pins).toEqual([])
  expect(addPin(s, pin('next', 'decision'), []).pins.map(p => p.label)).toEqual(['D1', 'D2'])
})

test('an open decision shows once the turn ends, even as the latest message', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('ends the turn', 'decision'), [])
  expect(isPaneWanted(s)).toBe(false) // mid-turn and latest: held
  s = endTurn(s)
  expect(isPaneWanted(s)).toBe(true) // the chat now waits on it
  s = startTurn(s) // he replies about something else
  expect(isPaneWanted(s)).toBe(false) // a closed pane waits out the hold
  s = endTurn(s)
  expect(isPaneWanted(s)).toBe(true)

  let a = endTurn(addPin(startStep(startTurn(EMPTY)), pin('an answer'), []))
  expect(isPaneWanted(a)).toBe(false) // a turn-ending answer still waits to be buried
})

test("an item's age counts the person's prompts since it was pinned", () => {
  let b: PinnedBoard = { pins: [], step: 0, seq: 0 }
  b = addPin(b, { kind: 'answer', topic: 't', question: 'q', answer: 'a', at: 0 }, [])
  const [first] = b.pins
  expect(ageOf(b, first!)).toBe(0)
  b = startTurn(b)
  b = startTurn(endTurn(b))
  expect(ageOf(b, b.pins[0]!)).toBe(2)
  // A pin stored before prompts were counted has no age.
  expect(ageOf(b, { ...b.pins[0]!, prompt: undefined })).toBe(null)
})
