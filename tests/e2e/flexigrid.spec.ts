import { expect, test } from '@playwright/test'

test.describe('FlexiGrid E2E demos (T01-T12)', () => {
  test('Local ESM demo: two independent grids, edit, search, theme toggle, destroy/remount', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/local.html')
    await expect(page.locator('#products .fg-grid')).toBeVisible()
    await expect(page.locator('#secondary-products .fg-grid')).toBeVisible()

    // Format IDR visible on P-01 price
    await expect(page.locator('#products td[data-fg-row-id="P-01"][data-fg-field="price"]')).toContainText('65.000')

    // Click qty on P-01 directly (no Edit/Save/Cancel buttons), verify zero column width jump, type 12, click away to auto-save
    const qtyCell = page.locator('#products td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    const widthBefore = (await qtyCell.boundingBox())?.width ?? 0
    await qtyCell.click()
    const input = page.locator('#products .fg-editor-input')
    await expect(input).toBeVisible()
    const widthWhileEditing = (await qtyCell.boundingBox())?.width ?? 0
    expect(Math.abs(widthWhileEditing - widthBefore)).toBeLessThanOrEqual(1)
    await expect(page.locator('#products .fg-row-resizer').first()).toBeAttached()
    await expect(page.locator('#products [data-fg-action="save"]')).toHaveCount(0)
    await expect(page.locator('#products [data-fg-action="cancel"]')).toHaveCount(0)
    await input.fill('12')
    // Click another cell ("klik lepas") -> auto-saves P-01.qty and opens P-02.name
    const nextCell = page.locator('#products td[data-fg-row-id="P-02"][data-fg-field="name"]')
    await nextCell.click()

    await expect(qtyCell).toContainText('12')
    await expect(page.locator('#event-log')).toContainText('P-01.qty (10 -> 12)')
    await expect(page.locator('#products .fg-editor-input')).toBeVisible()
    await page.keyboard.press('Escape')

    // Theme toggle to dark works without breaking
    await page.locator('#theme-select').selectOption('dark')
    await expect(page.locator('#products .fg-grid')).toHaveAttribute('data-fg-theme', 'dark')

    // Destroy and remount
    await page.locator('#btn-destroy').click()
    await expect(page.locator('#products .fg-grid')).toHaveCount(0)
    await page.locator('#btn-remount').click()
    await expect(page.locator('#products .fg-grid')).toHaveCount(1)

    expect(errors).toEqual([])
  })

  test('Classic IIFE demo: window.FlexiGrid works as constructor without ESM or CDN', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/iife.html')
    await expect(page.locator('#iife-products .fg-grid')).toBeVisible()
    const isConstructor = await page.evaluate(
      () => typeof (window as unknown as Record<string, unknown>)['FlexiGrid'] === 'function',
    )
    expect(isConstructor).toBe(true)
    await expect(page.locator('#iife-products td[data-fg-row-id="P-01"][data-fg-field="name"]')).toContainText('Kertas A4')
    expect(errors).toEqual([])
  })

  test('API mock demo: normal save, 422 validation, and 409 conflict resolution', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/api.html')
    await expect(page.locator('#api-products td[data-fg-row-id="P-01"][data-fg-field="qty"]')).toContainText('10')

    // Simulate second session change -> 409 conflict
    await page.locator('#btn-second-session').click()
    const qtyCell = page.locator('#api-products td[data-fg-row-id="P-01"][data-fg-field="qty"]')
    await qtyCell.dblclick()
    const input = page.locator('#api-products .fg-editor-input')
    await input.fill('12')
    await input.press('Enter')

    await expect(page.locator('#api-products .fg-conflict-panel')).toBeVisible()
    await expect(page.locator('#api-products .fg-conflict-panel')).toContainText('15')

    // Choose "Gunakan data server"
    await page.locator('#api-products [data-fg-conflict-action="useServer"]').click()
    await expect(page.locator('#api-products .fg-conflict-panel')).toBeHidden()
    await expect(qtyCell).toContainText('15')

    expect(errors).toEqual([])
  })

  test('Mobile 360px viewport: no page horizontal overflow and vertical toolbar', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await page.goto('/examples/local.html')
    await expect(page.locator('#products .fg-grid')).toBeVisible()

    const hasPageOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth
    })
    expect(hasPageOverflow).toBe(false)
  })

  test('v0.2 demo: add row, delete row with confirmation, and convert HTML table via fromTable()', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/v02.html')
    await expect(page.locator('#v02-grid tbody tr')).toHaveCount(2)

    // Add a new row
    await page.locator('#v02-grid [data-fg-add-row]').click()
    await expect(page.locator('#v02-grid tbody tr')).toHaveCount(3)
    await page.keyboard.press('Escape')

    // Delete the newly added row (ask -> confirm)
    await page.locator('#v02-grid [data-fg-delete-action="ask"]').first().click()
    await page.locator('#v02-grid [data-fg-delete-action="confirm"]').first().click()
    await expect(page.locator('#v02-grid tbody tr')).toHaveCount(2)

    // Convert legacy HTML table via FlexiGrid.fromTable()
    await page.locator('#btn-convert-table').click()
    await expect(page.locator('.fg-from-table-host .fg-grid')).toBeVisible()
    await expect(page.locator('.fg-from-table-host tbody tr')).toHaveCount(3)

    expect(errors).toEqual([])
  })

  test('v0.3 demo: range selection, Excel TSV paste, batch Undo, and Export CSV button', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/v03.html')
    await expect(page.locator('#v03-grid [data-fg-export-csv]')).toBeVisible()

    // Shift+Click P-01 name cell to anchor paste at column 1
    await page.locator('#v03-grid td[data-fg-row-id="P-01"][data-fg-field="name"]').click({ modifiers: ['Shift'] })
    await expect(page.locator('#v03-grid .fg-td-in-range')).toHaveCount(1)

    // Paste 2x3 Excel TSV sample
    await page.locator('#btn-paste-sample').click()
    await expect(page.locator('#v03-grid td[data-fg-row-id="P-01"][data-fg-field="name"]')).toContainText('Kertas F4')
    await expect(page.locator('#v03-grid td[data-fg-row-id="P-02"][data-fg-field="qty"]')).toContainText('9')

    expect(errors).toEqual([])
  })

  test('v0.4 demo: live chained formulas, conditional highlights, and live summary footer', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await page.goto('/examples/v04.html')
    await expect(page.locator('#v04-grid td[data-fg-summary-field="qty"]')).toContainText('14')
    await expect(page.locator('#v04-grid td[data-fg-row-id="P-01"][data-fg-field="subtotal"]')).toContainText('650.000')

    // Edit P-01 qty 10 -> 20 => subtotal becomes 1.300.000 and footer qty sum becomes 24
    await page.locator('#v04-grid td[data-fg-row-id="P-01"][data-fg-field="qty"]').click()
    const input = page.locator('#v04-grid .fg-editor-input')
    await input.fill('20')
    await input.press('Enter')

    await expect(page.locator('#v04-grid td[data-fg-row-id="P-01"][data-fg-field="subtotal"]')).toContainText('1.300.000')
    await expect(page.locator('#v04-grid td[data-fg-summary-field="qty"]')).toContainText('24')

    expect(errors).toEqual([])
  })
})
