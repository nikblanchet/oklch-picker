import { deepStrictEqual, equal } from 'node:assert/strict'
import { test } from 'node:test'

import { TAG_MAX_LENGTH } from '../lib/config.ts'
import {
  addTag,
  adoptSpelling,
  cleanTag,
  compareTags,
  groupsOf,
  normalizeTags,
  removeTag,
  tagDepth,
  tagName
} from '../lib/tags.ts'

test('cleans tags', () => {
  equal(cleanTag(' Work\u{202E} '), 'Work')
  equal(cleanTag(' Friends /  Choir '), 'Friends/Choir')
  equal(cleanTag('/Friends//Choir/'), 'Friends/Choir')
  equal(cleanTag(' \u{200B}\u{3164} / '), undefined)
  equal(cleanTag('a'.repeat(99))!.length, TAG_MAX_LENGTH)
  equal(cleanTag('a/b/c/d/e'), 'a/b/c')
})

test('names tags by their last part', () => {
  deepStrictEqual(
    ['Work', 'Friends/Choir'].map(i => [tagName(i), tagDepth(i)]),
    [
      ['Work', 0],
      ['Choir', 1]
    ]
  )
})

test('puts every tag before the tags inside it', () => {
  deepStrictEqual(
    [
      'Work',
      'Friends/Choir',
      'Friends abroad',
      'Friends',
      'Friends/Book club'
    ].sort(compareTags),
    ['Friends', 'Friends/Book club', 'Friends/Choir', 'Friends abroad', 'Work']
  )
})

test('counts a tag as the tags around it too', () => {
  deepStrictEqual(groupsOf(['Work', 'Friends/Choir']), [
    'Friends',
    'Friends/Choir',
    'Work'
  ])
  deepStrictEqual(groupsOf([]), [])
})

test('only keeps the innermost tags', () => {
  deepStrictEqual(
    normalizeTags(['Work', ' Friends', 'Friends / Choir', 'Work', ' ']),
    ['Friends/Choir', 'Work']
  )
  // The name of one tag can start with the name of another
  deepStrictEqual(normalizeTags(['Friends', 'Friends abroad']), [
    'Friends',
    'Friends abroad'
  ])
})

test('adds and removes tags', () => {
  deepStrictEqual(addTag(['Friends'], 'Work'), ['Friends', 'Work'])
  deepStrictEqual(addTag(['Friends', 'Work'], 'Friends/Choir'), [
    'Friends/Choir',
    'Work'
  ])
  // Whoever leaves the choir is still a friend
  deepStrictEqual(removeTag(['Friends/Choir', 'Work'], 'Friends/Choir'), [
    'Friends',
    'Work'
  ])
  // Somebody who is no friend any more cannot stay in the choir
  deepStrictEqual(removeTag(['Friends/Choir', 'Work'], 'Friends'), ['Work'])
  deepStrictEqual(removeTag(['Friends/Choir'], 'Work'), ['Friends/Choir'])
  deepStrictEqual(removeTag(['A/B/C'], 'A/B'), ['A'])
})

test('keeps the spelling of the tags which exist', () => {
  const known = ['Friends/Choir', 'Work']
  equal(adoptSpelling('WORK', known), 'Work')
  equal(adoptSpelling('friends/choir', known), 'Friends/Choir')
  equal(adoptSpelling('friends/Book club', known), 'Friends/Book club')
  equal(adoptSpelling('choir', known), 'choir')
})
