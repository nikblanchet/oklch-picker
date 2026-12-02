import { deepStrictEqual, equal, match, ok } from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { WINNERS } from '../lib/winners.ts'

interface Color {
  chip: string
  code: string
  confidence: string
  hex: string
  lab: null | number[]
  library: string
  name: string
  page: null | string
  source: string
  srgb: number[]
  updated: string
  year: number
}

interface Directory {
  colors: Color[]
  confidence: Record<string, string>
  fields: Record<string, string>
}

const FOLDER = new URL('../pantone/', import.meta.url)
const FILE = 'colors.json'
const { colors, confidence, fields } = JSON.parse(
  readFileSync(new URL(FILE, FOLDER), 'utf8')
) as Directory

test('lists every chip once', () => {
  const chips = readdirSync(FOLDER).filter(i => i !== FILE)
  equal(colors.length, chips.length)
  deepStrictEqual(new Set(colors.map(i => i.chip)), new Set(chips))
  for (const { chip, code, library, year } of colors) {
    ok(chip.startsWith(`${year}_${code}-${library}.`), chip)
  }
})

test('describes every color in full', () => {
  for (const color of colors) {
    const { chip, hex, lab, library, page, source, srgb, updated } = color
    deepStrictEqual(
      new Set(Object.keys(color)),
      new Set([...Object.keys(fields), 'name']),
      chip
    )
    match(hex, /^#[\da-f]{6}$/, chip)
    equal(
      `#${srgb.map(i => i.toString(16).padStart(2, '0')).join('')}`,
      hex,
      chip
    )
    match(library, /^[A-Z]{2,3}$/, chip)
    match(updated, /^\d{4}-\d{2}-\d{2}$/, chip)
    ok(Date.parse(updated) <= Date.now(), chip)
    ok(source.length > 0, chip)
    ok(lab === null || (lab.length === 3 && lab.every(Number.isFinite)), chip)
    ok(page === null || page.length > 0, chip)
  }
})

test('only trusts what was read from Pantone', () => {
  for (const { chip, confidence: level, lab, page, source } of colors) {
    ok(level in confidence, chip)
    if (level !== 'verified') continue
    ok(lab !== null && page !== null, chip)
    match(source, /Pantone Connect/, chip)
  }
  // The levels go from the best to the worst
  deepStrictEqual(Object.keys(confidence), [
    'verified',
    'official',
    'unverified'
  ])
})

test('agrees with the colors which the site shows', () => {
  const cotton = colors.filter(i => i.library === 'TCX')
  for (const { colors: shown, year } of WINNERS) {
    for (const [name, code, hex] of shown) {
      const found = cotton.filter(i => i.year === year && i.code === code)
      deepStrictEqual(
        found.map(i => [i.name, i.hex]),
        [[name, hex]],
        `${year} ${name}`
      )
    }
  }
})
