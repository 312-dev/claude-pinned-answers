// Tests for the board's rules: closing the pane acks what it showed, so a
// later answer does not bring the closed ones back.

import { expect, test } from 'claude-code/testing'

import { addPin, closeByPerson, isPaneWanted, startTurn } from './board'
import type { PinnedBoard } from '../types'

const EMPTY: PinnedBoard = { pins: [], turn: 0, seq: 0 }
const pin = (topic: string) => ({ topic, question: `${topic}?`, answer: topic, at: 0 })

test('closing the pane acks its answers; a new answer shows alone, a turn later', () => {
  let s = startTurn(EMPTY)
  s = addPin(s, pin('first'), [])
  s = startTurn(s)
  s = addPin(s, pin('second'), [])
  s = startTurn(s)
  expect(isPaneWanted(s)).toBe(true)

  s = closeByPerson(s)
  expect(isPaneWanted(s)).toBe(false)
  expect(s.pins.map(p => p.id)).toEqual([])

  // The next question's answer is the latest reply: still hidden.
  s = addPin(s, pin('third'), [])
  expect(isPaneWanted(s)).toBe(false)

  // A turn later it shows, and only the new answer is on it.
  s = startTurn(s)
  expect(isPaneWanted(s)).toBe(true)
  expect(s.pins.map(p => p.topic)).toEqual(['third'])
})
