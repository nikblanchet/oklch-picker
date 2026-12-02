import { readFile } from 'node:fs/promises'

import { CONTEST_YEAR } from '../lib/config.ts'
import { generateKeyPair } from '../lib/crypto.ts'
import {
  click,
  countSessions,
  entries,
  expect,
  expectReset,
  logIn,
  PASSWORD,
  pick,
  replayTyping,
  storage,
  submit,
  test
} from './fixtures.ts'

const XSS = '<img src=x onerror="document.title=1">'

test.beforeEach(async ({ page }) => {
  await page.goto('/?party')
  for (const [name, hex] of [
    ['Alice', '#d98a7a'],
    [XSS, '#46b5ab']
  ] as const) {
    await pick(page, hex)
    await page.getByLabel('Name your color').fill(name === XSS ? XSS : '')
    await submit(page, name, 'same@example.com')
    await expectReset(page, () => click(page, 'Hand this phone'))
  }
})

test('ranks entries @mobile', async ({ page }) => {
  await logIn(page)
  const rows = page.locator('.entry')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText(XSS)
  await expect(rows.first()).toContainText('2 entries have this contact')
  await expect(rows.first()).not.toContainText('this name')
  await expect(rows.first().locator('.entry_named')).toContainText(XSS)
  await expect(rows.last().locator('.entry_named')).toBeHidden()
  await expect(page.locator('dialog img')).toHaveCount(0)

  await page.getByLabel('Pantone’s color').fill('#d98a7a')
  page.once('dialog', dialog => dialog.accept())
  await page
    .getByRole('button', { name: `Set as Pantone ${CONTEST_YEAR}` })
    .click()
  await expect(rows.first()).toContainText('Alice')
  await expect(rows.first().getByText('WINNER')).toBeVisible()
  await expect(rows.last().getByText('WINNER')).toBeHidden()
  await expect(page.locator('#admin-answer')).toContainText('#d98a7a')
  await expect(page.getByText('Submissions are closed')).toBeVisible()
  await expect(page.locator('#admin-toggle')).toBeHidden()

  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.locator('#admin-answer')).toContainText('Not set')
})

test('picks a winner in every group @mobile', async ({ backend, page }) => {
  await logIn(page)
  await page.getByLabel('Pantone’s color').fill('#d98a7a')
  page.once('dialog', dialog => dialog.accept())
  await click(page, 'Set as Pantone')
  const rows = page.locator('.entry')
  const menus = page.getByLabel('Group')
  const winners = page.locator('.entry_winner:visible')
  const count = page.locator('#admin-count')
  const name = async (menu: 'first' | 'last', label: string) => {
    page.once('dialog', dialog => dialog.accept(label))
    await menus[menu]().selectOption('New group…')
  }
  await expect(rows.first()).toContainText('Alice')
  await expect(winners).toHaveText(['🏆 WINNER'])

  await menus.first().focus()
  await name('first', ' Work ')
  await expect(winners).toHaveText(['🏆 WINNER · Work', '🏆 WINNER'])
  await expect(count).toHaveText('2, 1 without a group')
  await expect(menus.first()).toBeFocused()

  // Another spelling of the same group
  await name('last', 'WORK')
  await expect(winners).toHaveText(['🏆 WINNER · Work'])
  await expect(count).toHaveText('2')
  expect((await entries(backend)).map(i => i['group_name'])).toEqual([
    'Work',
    'Work'
  ])

  await name('last', XSS)
  await expect(winners).toHaveText(['🏆 WINNER · Work', `🏆 WINNER · ${XSS}`])
  await expect(menus.first().locator('option')).toHaveText([
    'No group',
    XSS,
    'Work',
    'New group…'
  ])
  await expect(page.locator('dialog img')).toHaveCount(0)

  page.once('dialog', dialog => dialog.dismiss())
  await menus.last().selectOption('New group…')
  await expect(menus.last()).toHaveValue(XSS)
  await menus.first().selectOption('No group')
  await expect(count).toHaveText('2, 1 without a group')

  const requests = backend.log.length
  await backend.db.pg.exec('delete from auth.sessions')
  await menus.first().selectOption(XSS)
  await expect(page.locator('#admin [role=alert]')).toContainText('expired')
  await expect(menus.first()).toHaveValue('No group')
  expect(backend.log.slice(requests)).toEqual(['/rest/v1/rpc/admin_set_group'])
})

test.describe(() => {
  test.use({ timezoneId: 'America/Los_Angeles' })

  test('closes retroactively @mobile', async ({ backend, page }) => {
    await backend.db.pg.exec(`
      update contest.entries set guessed_at = '2026-01-01 16:59Z';
      update contest.entries set guessed_at = '2026-01-01 17:01Z'
        where guess_h < 100`)
    await logIn(page)
    await page.getByLabel('Pantone’s color').fill('#d98a7a')
    page.once('dialog', dialog => dialog.accept())
    await click(page, 'Set as Pantone')
    const rows = page.locator('.entry')
    await expect(rows.first()).toContainText('Alice')

    const field = page.getByLabel('Closing time')
    await field.fill('2026-01-01T09:00')
    await click(page, 'Set closing time')
    await expect(page.locator('#admin-count')).toHaveText('2, 1 late')
    await expect(page.locator('#admin-status')).toContainText('9:00:00 AM')
    await expect(field).toHaveValue('2026-01-01T09:00')
    await expect(rows.first().getByText('WINNER')).toBeVisible()
    await expect(rows.last()).toContainText('Alice')
    await expect(rows.last().getByText('LATE')).toBeVisible()
    await expect(rows.first().getByText('changed after closing')).toBeVisible()

    await field.fill('2026-01-01T09:02')
    await click(page, 'Set closing time')
    await expect(rows.first()).toContainText('Alice')
    await expect(page.getByText('LATE', { exact: true }).first()).toBeHidden()
  })
})

test('forgets everything when closed', async ({ backend, page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  expect(await storage(page)).not.toMatch(/Alice|refresh|0000/)

  await expectReset(page, () => page.keyboard.press('Escape'))
  expect(await countSessions(backend)).toBe(0)
  expect(await page.content()).not.toContain('Alice')

  await page.keyboard.press('Control+Shift+A')
  await expect(page.getByText('Admin Login')).toBeVisible()
  expect(await replayTyping(page, page.getByLabel('Password'))).not.toMatch(
    /admin|horse/
  )
})

test('keeps the own entry of the host', async ({ page }) => {
  await click(page, 'Exit')
  await pick(page)
  await submit(page, 'Host', 'host@example.com')
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(3)
  await Promise.all([page.waitForEvent('load'), page.keyboard.press('Escape')])
  await expect(page.getByText('By Host')).toBeVisible()
})

test('forgets credentials when cancelled', async ({ page }) => {
  await page.goto('/?admin')
  await page.getByLabel('Password').pressSequentially(PASSWORD)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.keyboard.press('Control+Shift+A')
  expect(await replayTyping(page, page.getByLabel('Password'))).not.toContain(
    'horse'
  )
})

test('logs out after the device was asleep', async ({ backend, page }) => {
  await page.clock.install()
  await page.reload()
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await page.getByRole('button', { name: 'Close submissions' }).focus()
  // The clock moves on, but timers do not fire
  await page.clock.setSystemTime(Date.now() + 11 * 60 * 1000)
  await expectReset(page, () => page.keyboard.press('Enter'))
  expect(await countSessions(backend)).toBe(0)
  expect(backend.log.join()).not.toContain('admin_set_open')
})

test('ignores late confirmations', async ({ backend, page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await page.evaluate(() => {
    window.confirm = () => {
      const late = Date.now() + 11 * 60 * 1000
      Date.now = () => late
      return true
    }
  })
  await expectReset(page, () => page.locator('.entry_delete').first().click())
  expect(await entries(backend)).toHaveLength(2)
})

test('logs out when abandoned', async ({ backend, page }) => {
  await page.clock.install()
  await page.reload()
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await expectReset(page, () => page.clock.fastForward('11:00'))
  expect(await countSessions(backend)).toBe(0)
})

test('logs out when the page is left', async ({ page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  const logout = page.waitForRequest(/logout/)
  await page.evaluate(() => {
    dispatchEvent(new PageTransitionEvent('pagehide'))
  })
  await logout
  await expect(page.locator('.entry')).toHaveCount(0)
})

test('refuses wrong credentials', async ({ backend, page }) => {
  const error = page.locator('#login [role=alert]')
  await logIn(page, 'admin@example.com', 'wrong')
  await expect(error).toContainText('Wrong email or password')
  await expect(page.getByLabel('Password')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(error).toBeEmpty()

  await logIn(page, 'stranger@example.com')
  await expect(error).toContainText('not a contest admin')
  await expect.poll(() => countSessions(backend)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(error).toBeEmpty()

  await logIn(page, 'admin@example.com', PASSWORD, 'nope')
  await expect(error).toContainText('not a valid private key')
})

test('still lists entries sealed to another key', async ({ page }) => {
  const { privateKey } = await generateKeyPair()
  await logIn(page, 'admin@example.com', PASSWORD, privateKey)
  await page.getByRole('button', { name: 'Refresh' }).click()
  await expect(page.getByText('does not match')).toBeVisible()
  await expect(page.getByText('No readable details')).toHaveCount(2)
})

test('reads 2026 entries', async ({ page }) => {
  await logIn(page)
  await page.getByLabel('Contest year').selectOption('2026')
  await expect(page.locator('.entry')).toHaveText([/zoe@example.com/])
  await expect(page.locator('#admin-count')).toHaveText(
    '1, 1 malformed skipped'
  )
  await expect(page.getByLabel('Closing time')).toBeHidden()
  await expect(page.getByLabel('Group')).toBeHidden()
})

test('survives clicks while loading', async ({ context, page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await context.route(/admin_overview/, async route => {
    await new Promise(resolve => setTimeout(resolve, 300))
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Refresh' }).dblclick()
  await expect(page.locator('#admin [inert]')).toHaveCount(0)
  await expect(page.locator('.entry')).toHaveCount(2)

  await expectReset(page, () => page.mouse.click(5, 5))
})

test('reports an expired session', async ({ backend, page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await backend.db.pg.exec('delete from auth.sessions')
  await page.setViewportSize({ height: 400, width: 400 })
  page.once('dialog', dialog => dialog.accept())
  await page.locator('.entry_delete').last().click()
  await expect(page.locator('#admin [role=alert]')).toContainText('expired')
  await expect(page.locator('#admin [role=alert]')).toBeInViewport()
  await expect(page.locator('.entry')).toHaveCount(2)
})

test('reports a change it could not show', async ({ context, page }) => {
  await logIn(page)
  await expect(page.locator('.entry')).toHaveCount(2)
  await context.route(/admin_overview/, route => route.abort())
  await page.getByRole('button', { name: 'Close submissions' }).click()
  await expect(page.locator('#admin [role=alert]')).toContainText('Saved')
})

test('closes, exports and deletes', async ({ backend, page }) => {
  await logIn(page)
  await page.getByRole('button', { name: 'Close submissions' }).click()
  await expect(page.getByText('Submissions are closed')).toBeVisible()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  const exported = await readFile(await (await download).path(), 'utf8')
  expect(JSON.parse(exported)).toMatchObject([
    { person: { colorName: XSS, name: XSS } },
    { person: { name: 'Alice' } }
  ])

  page.once('dialog', dialog => dialog.accept())
  await page.locator('.entry_delete').first().click()
  await expect(page.locator('.entry')).toHaveCount(1)

  page.once('dialog', dialog => dialog.accept('nope'))
  await page.getByRole('button', { name: 'Delete All' }).click()
  expect(await entries(backend)).toHaveLength(1)

  page.once('dialog', dialog => dialog.accept(String(CONTEST_YEAR)))
  await page.getByRole('button', { name: 'Delete All' }).click()
  await expect(page.getByText('No entries yet')).toBeVisible()
  expect(await entries(backend)).toHaveLength(0)
})

test('wipes data left by the 2026 site', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('contest:entries', 'secret')
    localStorage.setItem('sb-abc-auth-token', 'secret')
    sessionStorage.setItem('savedFormState', 'secret')
  })
  await page.reload()
  expect(await storage(page)).not.toContain('secret')
})
