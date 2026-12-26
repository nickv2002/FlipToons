import { expect, test } from 'bun:test'
import { endPoint, inView, labelShift, startPoint } from './geometry'

const view = { width: 390, height: 844, topInset: 60 }
const chip = { left: 300, width: 60, height: 24 }

test('a visible target is hit in its middle', () => {
  expect(endPoint({ ...chip, top: 400 }, view)).toEqual({ x: 330, y: 412, offScreen: false })
})

test('a target scrolled away becomes the edge in its direction', () => {
  expect(endPoint({ ...chip, top: 1500 }, view)).toEqual({ x: 330, y: 844, offScreen: true })
  expect(endPoint({ ...chip, top: -300 }, view)).toEqual({ x: 330, y: 60, offScreen: true })
})

test('a card scrolled away sets off from just inside the screen', () => {
  const card = { left: 10, width: 80, height: 120 }
  expect(startPoint({ ...card, top: 300 }, view)).toEqual({ x: 50, y: 360 })
  expect(startPoint({ ...card, top: -900 }, view)).toEqual({ x: 50, y: 128 })
  expect(startPoint({ ...card, top: 2000 }, view)).toEqual({ x: 50, y: 776 })
})

test('a card fades in place only if a fair part of it is on screen', () => {
  const card = { left: 10, width: 80, height: 120 }
  expect(inView({ ...card, top: 300 }, view)).toBe(true)
  expect(inView({ ...card, top: 10 }, view)).toBe(true)
  expect(inView({ ...card, top: -40 }, view)).toBe(false)
  expect(inView({ ...card, top: 830 }, view)).toBe(false)
  expect(inView({ ...card, top: 2000 }, view)).toBe(false)
})

test('labels are kept on screen', () => {
  expect(labelShift(200, 180, 390)).toBe(0)
  expect(labelShift(20, 180, 390)).toBe(78)
  expect(labelShift(380, 180, 390)).toBe(-88)
})
