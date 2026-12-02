# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A contest site: people guess the next Pantone Color of the Year, and the closest guess wins. It is a static Vite site without a framework, backed by one Supabase project. The README covers setup, running a contest and the security model. Read it before changing the database or anything that touches personal data.

## Commands

| Command                | What it does                                              |
| ---------------------- | --------------------------------------------------------- |
| `pnpm start`           | Dev server                                                |
| `pnpm build`           | Production build in `dist/`                               |
| `pnpm test`            | Everything below, in this order                           |
| `pnpm run test:types`  | `tsc --build`                                             |
| `pnpm run test:js`     | oxlint with type information; warnings fail               |
| `pnpm run test:css`    | stylelint                                                 |
| `pnpm run test:format` | Prettier check; `pnpm format` fixes                       |
| `pnpm run test:unit`   | Unit and database tests with `node --test`                |
| `pnpm run test:e2e`    | Playwright on the production build, then the size budgets |

- One unit test file: `node --test test/score.test.ts`. One test in it: add `--test-name-pattern="ranks"`.
- One browser test: `pnpm exec playwright test e2e/admin.spec.ts -g "every tag" --project=chrome`.
- `pnpm build` fails on purpose without the three `VITE_` variables of `.env.example`. Playwright sets test values and builds the site itself.
- Browser tests have five projects: chrome, android, safari, iphone, firefox. Without WebKit and Firefox installed, set `CHROMIUM_PATH` to a Chromium binary, run `--project=chrome --project=android`, and leave the others to CI.
- Node runs the TypeScript directly, so imports end in `.ts` and only erasable syntax is allowed. The project asks for Node 24.

## Architecture

- **No components.** `index.html` holds all markup, including the `<template>`s. `lib/` is logic without state, `stores/` holds signals (`@preact/signals-core`), and each `view/<name>/` connects them to the markup and owns its CSS.
- **Two chunks.** `view/login` imports `view/admin` on demand, and only the admin panel may pull in `colorjs.io`, `lib/score.ts`, `lib/tags.ts`, `lib/parse.ts` and `lib/overview.ts`. `scripts/check-size.ts` fails the tests when the main code passes 24 KB or the admin panel 15 KB, compressed. Both are close to their limits.
- **The database is only reached through functions.** Tables live in the `contest` schema, which browsers cannot use. Visitors call `submit_entry`; admins call the `admin_*` functions, which check an allowlist and a fresh session. `lib/supabase.ts` is a small REST client in place of the SDK.
- **Migrations are run by hand.** The files in `supabase/migrations/` go into the Supabase SQL editor in order, before deploying the code which needs them. Each one is safe to run more than once. The project keeps no migration history, so never edit one which has been run: add a new file.
- **Tests use the real migrations.** `test/database.ts` runs them on an in-memory Postgres (PGlite) set up like Supabase. Browser tests reach that database through a fake Supabase in `e2e/fixtures.ts`.
- **Personal data is sealed in the browser.** Names, contacts and the names people give their colors are encrypted to the admin’s public key (`lib/crypto.ts`) and only opened in the admin panel, in memory. Colors, timestamps and tags are stored as they are. Anything new which describes a person has to be sealed as well.
- **Ranking** is in `lib/score.ts`: CIEDE2000 between the sRGB fallbacks of two colors, with the textile weights 2:1:1, so that lightness counts half. Guesses changed after the closing time are late and cannot win.
- **Tags** (`lib/tags.ts`) put entries in groups, and every group has its own winner. A tag is a path such as `Friends/Choir`: whoever has it is in `Friends` too, so only the innermost tags are stored. The database cleans them the same way in `contest.clean_tags`. Entries without tags compete with each other.
- **Colors** are OKLCH everywhere (`Lch` in `lib/color.ts`). The picker only offers colors which a screen can show and a real surface can have (`lib/real.ts`).

## Things which trip people up

- Every class in a stylesheet has to appear in the markup or a view, and every custom property has to be defined and used (`test/css.test.ts`). Colors are written as `oklch()`: hex codes and color names fail the linter.
- Text goes in with `textContent` or a `<template>`. `innerHTML` fails the linter, and Trusted Types would block it in the browser.
- The fonts are subsets. Check that a new character is in Bodoni Moda or Jost before it goes into the interface.
- In browser tests, wait for the new screen after an action which switches screens. Some links have the same name on two screens, and Playwright can take the one which is about to be hidden. An open tab also reloads itself when another tab changes the stored entry, which aborts a reload started at the same moment.
- Comments say why, in plain sentences. Commit subjects are plain imperative sentences without prefixes.
- The repository is public. Tests and examples use made-up names: never commit the names of real entrants or their groups, or an export of entries.

## Pantone’s data

`pantone/` keeps the chip of every Color of the Year, and `pantone/colors.json` lists what Pantone says about each: hex, sRGB, LAB, where the numbers were read, when, and how far to trust them. The site neither shows nor ships the folder, but `test/pantone.test.ts` holds `lib/winners.ts` to the cotton (TCX) hex of every color.

- An entry is `verified` only when a person read the numbers from Pantone Connect and the chip downloaded from Pantone shows exactly that hex. Never fill in Pantone values from memory or from other color sites and call them more than `unverified`.
- The Color of the Year is named from the cotton library, TCX. The paper version, TPG, is a slightly different color.
- The answer of a contest is stored in the database as the OKLCH of Pantone’s TCX hex, set in the admin panel.
