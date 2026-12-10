// Tests for the board's rules: a new prompt acks nothing but holds the pane
// back until Claude has had a step to clear what it dealt with, or the turn
// ends; the pane shows only for an item with more output below it than its
// own reply; closing the pane acks every item; decisions draw first.

import { expect, test } from 'claude-code/testing'

import { addPin, closeByPerson, endTurn, isPaneWanted, ordered, removePins, startStep, startTurn } from './board'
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
  s = removePins(s, ['a1'])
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
  s = removePins(s, ['a1'])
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
