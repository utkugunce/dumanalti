const { test, expect } = require('./synthetic');

test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(info.project.name.includes('13') ?
    { width: 375, height: 667 } : { width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-24T17:20:00'));
  await page.evaluate(async () => {
    mock.rows = [{ id: 'sample', who: 'utku', ts: Date.now() - 76543, tag: 'sample' }];
    await api.syncFromRemote();
  });
});

test('date filters reject reversed intervals and recover', async ({ page }) => {
  for (const prefix of ['history', 'period']) {
    const history = prefix === 'history';
    await page.locator(history ? '[data-tab=history]' : '[data-tab=stats]').tap();
    await page.locator(history ? '#historyDateToggle' : '[data-period=custom]').tap();
    await page.locator('#' + prefix + 'From').fill('2026-12-24');
    const end = page.locator('#' + prefix + 'To');
    await end.fill('2026-12-21');
    if (!history) await page.locator('#periodApplyBtn').tap();
    await expect(page.locator('#' + prefix + 'Error')).toBeVisible();
    await expect(end).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator(history ? '#historyEmpty' : '#periodCompareCard')).toBeHidden();
    await end.fill('2026-12-24');
    if (!history) await page.locator('#periodApplyBtn').tap();
    await expect(end).toHaveAttribute('aria-invalid', 'false');
    await expect(page.locator(history ? '.history-item' : '#periodCompareCard')).toBeVisible();
  }
});

test('editing a person preserves exact time, tag and focus', async ({ page }) => {
  await page.locator('[data-tab=history]').tap();
  const row = page.locator('.history-item');
  const original = await page.evaluate(() => mock.rows[0].ts);
  await row.tap();
  await page.locator('.hist-edit-who button').nth(1).tap();
  await page.getByRole('button', { name: /Kaydet/ }).tap();
  await expect.poll(() => page.evaluate(() => {
    const { who, ts, tag } = mock.rows[0];
    return [who, ts, tag];
  })).toEqual(['gozde', original, 'sample']);
  await expect(row).toBeFocused();
});

test('chart keyboard navigation, calendar targets and sticky section switching', async ({ page }) => {
  await page.locator('[data-tab=stats]').tap();
  await page.locator('[data-analysis=summary]').press('ArrowRight');
  await expect(page.locator('[data-analysis=charts]')).toBeFocused();
  const day = page.locator('#calGrid [data-day="23"]');
  await day.press('Enter');
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#calDetail')).toContainText('23 Aralık');
  const size = await day.boundingBox();
  expect(Math.floor(size.width)).toBeGreaterThanOrEqual(44);
  expect(size.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.locator('[data-analysis=fun]').tap();
  await expect(page.locator('#analysis-fun')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  for (const name of ['fun', 'charts', 'summary']) {
    await page.locator('[data-analysis=' + name + ']').tap();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('sync center and trash disclose their state, manual sync cannot run twice', async ({ page }) => {
  await page.locator('[data-tab=history]').tap();
  await page.locator('#trashToggleBtn').tap();
  await expect(page.locator('#trashToggleBtn')).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => api.addEntry('gozde', 10, 10));
  await page.locator('[data-tab=settings]').tap();
  await page.locator('#syncCenterBtn').tap();
  await expect(page.locator('#syncCenterBtn')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#syncCenter')).toContainText('1 bekliyor');
  const sync = page.locator('#syncNowBtn');
  await sync.tap();
  await expect(sync).toBeDisabled();
  await page.evaluate(() => { document.querySelector('#syncNowBtn').click(); mock.release(); });
  await expect(sync).toBeEnabled();
  await expect(page.locator('#syncCenter')).toContainText('0 bekliyor');
  await expect.poll(() => page.evaluate(() => mock.calls)).toEqual(['insert']);
});

test('an unavailable snapshot is distinct from confirmed empty data', async ({ page }) => {
  await page.evaluate(async () => { mock.rows = []; await api.syncFromRemote(); });
  await page.locator('[data-tab=history]').tap();
  await expect(page.locator('#historyEmpty')).toContainText('Henüz kayıt yok');
  await page.evaluate(async () => {
    mock.failPage = true;
    mock.rows = ['a','b','c'].map(id => ({ id, who: 'utku', ts: Date.now() }));
    await api.syncFromRemote();
  });
  await expect(page.locator('#historyEmpty')).toContainText('Kayıtlar alınamadı');
  await page.locator('[data-tab=stats]').tap();
  await expect(page.locator('#periodCompareCard')).toContainText('Kayıtlar alınamadı');
  await page.context().setOffline(true);
  await expect(page.locator('#periodCompareCard')).toContainText('Bu cihazda');
});
