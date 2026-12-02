/**
 * Tags sort entries into groups, and each group gets a winner. A tag can be
 * inside another one: whoever is tagged `Friends/Choir` is in `Friends`
 * too. The path says it all, so there is nothing else to store.
 */
import { TAG_MAX_DEPTH, TAG_MAX_LENGTH } from './config.ts'
import { cleanText, isBlank } from './contest.ts'

const SEPARATOR = '/'

function split(tag: string): string[] {
  return tag.split(SEPARATOR)
}

/** `Friends / Choir ` becomes `Friends/Choir`. Blank names are dropped. */
export function cleanTag(label: string): string | undefined {
  const names = split(label)
    .map(i => cleanText(i, TAG_MAX_LENGTH))
    .filter(i => !isBlank(i))
    .slice(0, TAG_MAX_DEPTH)
  return names.length > 0 ? names.join(SEPARATOR) : undefined
}

/** The last name of the path, which is how people call it. */
export function tagName(tag: string): string {
  return split(tag).at(-1)!
}

/** How many tags it is inside. */
export function tagDepth(tag: string): number {
  return split(tag).length - 1
}

/** The tags around it and the tag itself, outermost first. */
function path(tag: string): string[] {
  const names = split(tag)
  return names.map((_, i) => names.slice(0, i + 1).join(SEPARATOR))
}

function isInside(tag: string, outer: string): boolean {
  return tag.startsWith(outer + SEPARATOR)
}

/** A tag goes right before the tags inside it. */
export function compareTags(a: string, b: string): number {
  const [left, right] = [split(a), split(b)]
  for (const [i, name] of left.entries()) {
    const other = right[i]
    if (other === undefined) return 1
    if (name !== other)
      return name.localeCompare(other) || (name < other ? -1 : 1)
  }
  return left.length - right.length
}

/** Every group which the tags put an entry in. */
export function groupsOf(tags: readonly string[]): string[] {
  return [...new Set(tags.flatMap(path))].sort(compareTags)
}

/** Only the innermost tags, since they imply the ones around them. */
export function normalizeTags(tags: readonly string[]): string[] {
  const unique = [...new Set(tags.flatMap(i => cleanTag(i) ?? []))]
  return unique
    .filter(tag => !unique.some(other => isInside(other, tag)))
    .sort(compareTags)
}

export function addTag(tags: readonly string[], tag: string): string[] {
  return normalizeTags([...tags, tag])
}

/** Leaving a tag leaves the tags inside it as well, but not the one around it. */
export function removeTag(tags: readonly string[], tag: string): string[] {
  const outer = path(tag).at(-2)
  return normalizeTags(
    tags.flatMap(i => (i === tag || isInside(i, tag) ? (outer ?? []) : i))
  )
}

/**
 * Spell it like the tags which exist already. Another spelling would split a
 * group in two, each with a winner.
 */
export function adoptSpelling(tag: string, known: readonly string[]): string {
  const groups = groupsOf(known)
  let adopted: string[] = []
  for (const name of split(tag)) {
    const next = [...adopted, name].join(SEPARATOR)
    const match = groups.find(i => i.toLowerCase() === next.toLowerCase())
    adopted = split(match ?? next)
  }
  return adopted.join(SEPARATOR)
}
