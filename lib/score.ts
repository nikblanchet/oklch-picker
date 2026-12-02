import { deltaE2000, sRGB } from 'colorjs.io/fn'

import { type Lch, toSrgb } from './color.ts'
import { groupsOf } from './tags.ts'

/**
 * How the textile industry weighs CIEDE2000, written as 2:1:1. A lighter or
 * darker shade of a color counts half as much as another hue. With equal
 * weights a light yellow was closer to aqua than a dark teal was.
 */
const TEXTILE = { kL: 2 }

/**
 * CIEDE2000, the industry standard perceptual color difference. Colors are
 * compared by their sRGB fallback: nobody wins with a color nobody can see.
 */
export function deltaE(a: Lch, b: Lch): number {
  return deltaE2000(
    { coords: toSrgb(a), space: sRGB },
    { coords: toSrgb(b), space: sRGB },
    TEXTILE
  )
}

export interface Ranked<Entry> {
  deltaE: number | undefined
  entry: Entry
  isLate: boolean
  isWinner: boolean
  /** The groups it is the closest in. None for a winner without tags. */
  wins: string[]
}

interface Contender {
  guess: Lch
  guessedAt: string
  /** Nobody to hand the prize to, if it is missing. */
  person: object | undefined
  /** Entries without tags compete with each other. */
  tags?: readonly string[]
}

/** No tag can be blank, so this cannot be the name of one. */
const UNTAGGED = ''

/**
 * Closest guess first. Every tag is a group with a winner of its own, and so
 * is every tag around it. Ties share the win, the earliest one is on top.
 * Colors which were chosen after the deadline go last and cannot win.
 */
export function rank<Entry extends Contender>(
  entries: readonly Entry[],
  answer: Lch | undefined,
  closesAt?: string
): Ranked<Entry>[] {
  const deadline = closesAt ? Date.parse(closesAt) : Infinity
  const scored = entries.map(entry => ({
    deltaE: answer && deltaE(entry.guess, answer),
    entry,
    isLate: Date.parse(entry.guessedAt) > deadline
  }))
  if (!answer) return scored.map(i => ({ ...i, isWinner: false, wins: [] }))
  scored.sort(
    (a, b) =>
      Number(a.isLate) - Number(b.isLate) ||
      a.deltaE! - b.deltaE! ||
      Date.parse(a.entry.guessedAt) - Date.parse(b.entry.guessedAt)
  )
  const canWin = (i: (typeof scored)[number]) => !!i.entry.person && !i.isLate
  const groups = (i: (typeof scored)[number]) => {
    const tagged = groupsOf(i.entry.tags ?? [])
    return tagged.length > 0 ? tagged : [UNTAGGED]
  }
  const best = new Map<string, number | undefined>()
  for (const i of scored.filter(canWin)) {
    for (const group of groups(i)) {
      if (!best.has(group)) best.set(group, i.deltaE)
    }
  }
  return scored.map(i => {
    const won = canWin(i)
      ? groups(i).filter(group => i.deltaE === best.get(group))
      : []
    return {
      ...i,
      isWinner: won.length > 0,
      wins: won.filter(group => group !== UNTAGGED)
    }
  })
}
