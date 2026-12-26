const { test, expect } = require('./synthetic');

test.beforeEach(async ({ page }, testInfo) => {
  const compact = testInfo.project.name.includes('13');
  await page.setViewportSize(compact ? { width: 375, height: 667 } : { width: 390, height: 844 });
});

test('quick entry, pending state, error and offline', async ({ page }) => {
  const fab = page.locator('#addFab');
  await fab.tap();
  await expect(fab).toHaveAttribute('aria-expanded', 'true');
  const options = page.locator('.add-opt');
  await expect(options).toHaveCount(4);
  await expect(options.first()).toBeInViewport({ ratio: 1 });
  await options.first().tap();
  await expect(page.locator('#todayTotal')).toHaveText('1');
  await expect(page.locator('#syncBadge')).toContainText('Bekliyor');
  await page.evaluate(() => { mock.fail = true; mock.release(); });
  await expect(page.locator('#syncBadge')).toContainText('Bulut hatası');
  await page.context().setOffline(true);
  await expect(page.locator('#syncBadge')).toContainText('Çevrimdışı');
  await expect(page.locator('#syncBadge')).toContainText('1');
});

test('keyboard opens and closes menu, filters and editor', async ({ page }) => {
  const fab = page.locator('#addFab');
  await fab.press('Enter');
  await expect(page.locator('.add-opt').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(fab).toBeFocused();
  await page.evaluate(async () => {
    mock.rows = [{ id: 'row', ts: Date.now(), who: 'gozde' }];
    await api.syncFromRemote();
  });
  await page.locator('[data-tab=home]').press('ArrowRight');
  await expect(page.locator('[data-tab=history]')).toBeFocused();
  await page.locator('[data-f=utku]').tap();
  await expect(page.locator('.history-item')).toHaveCount(0);
  await page.locator('[data-f=gozde]').tap();
  await expect(page.locator('[data-f=gozde]')).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('.history-item');
  await row.press('Enter');
  await expect(page.locator('.hist-edit input')).toHaveAccessibleName('Kayıt tarihi ve saati');
  const edit = await page.locator('.hist-edit').boundingBox();
  const bar = await page.locator('.tabbar').boundingBox();
  expect(edit.y + edit.height).toBeLessThanOrEqual(bar.y);
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('daily limit can be set and disabled', async ({ page }) => {
  await page.locator('[data-tab=settings]').tap();
  const limit = page.getByLabel('Günlük limit', { exact: true });
  await limit.fill('12');
  await limit.blur();
  await page.locator('[data-tab=home]').tap();
  await expect(page.locator('#limitCard')).toBeInViewport({ ratio: 1 });
  await expect(page.locator('#limitText')).toHaveText('0 / 12');
  await page.locator('[data-tab=settings]').tap();
  await limit.fill('');
  await limit.blur();
  await page.locator('[data-tab=home]').tap();
  await expect(page.locator('#limitCard')).toBeHidden();
});

test('no side scroll, zoom-prone inputs or undersized primary controls', async ({ page }) => {
  for (const tab of ['home', 'history', 'settings', 'stats']) {
    await page.locator('[data-tab=' + tab + ']').tap();
    if (tab === 'history') await page.locator('#historyDateToggle').tap();
    const failures = await page.evaluate(() => {
      const issues = [];
      if (document.documentElement.scrollWidth > innerWidth) issues.push('overflow');
      document.querySelectorAll('button, input:not([type=checkbox]), select').forEach(node => {
        if (!node.offsetWidth || getComputedStyle(node).visibility === 'hidden') return;
        if (node.offsetWidth < 44 || node.offsetHeight < 44) issues.push(node.id || node.className);
        if (node.matches('input,select') && parseFloat(getComputedStyle(node).fontSize) < 16) issues.push(node.id);
      });
      return issues;
    });
    expect(failures, tab).toEqual([]);
    if (tab !== 'settings') {
      const fab = await page.locator('#addFab').boundingBox();
      const history = await page.locator('[data-tab=history]').boundingBox();
      const stats = await page.locator('[data-tab=stats]').boundingBox();
      expect(fab.x).toBeGreaterThanOrEqual(history.x + history.width);
      expect(fab.x + fab.width).toBeLessThanOrEqual(stats.x);
    }
  }
});
