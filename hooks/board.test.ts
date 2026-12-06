// Tests for the board's rules: a new prompt or closing the pane acks every
// answer so far, and the pane shows only for an answer of the current turn
// that has more output below it than its own reply.

import { expect, test } from 'claude-code/testing'

import { addPin, closeByPerson, isPaneWanted, startStep, startTurn } from './board'
import type { PinnedBoard } from '../types'

const EMPTY: PinnedBoard = { pins: [], step: 0, seq: 0 }
const pin = (topic: string) => ({ topic, question: `${topic}?`, answer: topic, at: 0 })

test('a new prompt acks every answer pinned before it', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('first'), [])
  s = startStep(s) // the reply text after the pin
  s = startTurn(s)
  expect(s.pins.map(p => p.id)).toEqual([])
  s = startStep(s)
  expect(isPaneWanted(s)).toBe(false)
})

test('an answer shows once later output in the same turn follows its reply', () => {
  let s = startStep(startTurn(EMPTY))
  s = addPin(s, pin('first'), [])
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s) // its reply: still the latest message
  expect(isPaneWanted(s)).toBe(false)
  s = startStep(s) // the reply ended in another tool call: more output below
  expect(isPaneWanted(s)).toBe(true)
})

test('closing the pane acks its answers; a later answer shows alone', () => {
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
