const { test, expect } = require('./synthetic');

test.beforeEach(async ({ page }, info) => {
  await page.setViewportSize(info.project.name.includes('13') ?
    { width: 375, height: 667 } : { width: 390, height: 844 });
  await page.clock.setFixedTime(new Date('2026-12-24T17:20:00'));
});

test('only today is shown and no interval is invented', async ({ page }) => {
  await page.evaluate(async () => {
    mock.rows = [{ id: 'old', who: 'utku', ts: Date.now() - 90000000 }];
    await api.syncFromRemote();
  });
  await expect(page.locator('#todayEmpty')).toContainText('Bugün henüz kayıt yok');
  await expect(page.locator('#todayRecent')).toBeHidden();
  await expect(page.locator('#paceHeadChip')).toBeEmpty();
  await page.evaluate(async () => {
    mock.rows.push({ id: 'one', who: 'gozde', ts: Date.now() - 60000 });
    await api.syncFromRemote();
  });
  await expect(page.locator('#todayFirst')).toBeHidden();
  await expect(page.locator('#todayCompareText')).toContainText('Dünle aynı');
  await expect(page.locator('#lastSmoke')).toContainText('Gözde');
  await expect(page.locator('#paceHeadChip')).toBeEmpty();
});

test('over limit, same-time comparison, recent record and long labels', async ({ page }) => {
  await page.evaluate(async () => {
    api.settings.dailyLimit = 1;
    mock.rows = [90000000, 82800000, 120000, 60000].map((age, i) =>
      ({ id: 's' + i, who: 'hepberaber', ts: Date.now() - age }));
    await api.syncFromRemote();
  });
  await expect(page.locator('#todayTotal')).toHaveText('2');
  await expect(page.locator('#todayCompareText')).toContainText('1 fazla');
  await expect(page.locator('#limitSub')).toHaveText('1 sigo fazla');
  const recent = page.getByRole('button', { name: /Son kayıt.*Hep beraber/ });
  await expect(recent).toBeInViewport({ ratio: 1 });
  expect((await recent.boundingBox()).height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('#lastSmoke,#firstSmoke,.duo-who,.since-who')];
    nodes.forEach(node => node.textContent = 'UzunBirDenemeAdı'.repeat(3));
    return document.documentElement.scrollWidth <= innerWidth &&
      nodes.every(node => node.scrollWidth <= node.clientWidth + 1);
  })).toBe(true);
  await page.locator('#todayRecent').press('Enter');
  await expect(page.locator('[data-tab=history]')).toBeFocused();
  await expect(page.locator('#view-history')).toBeVisible();
});

test('rapid choices offline create one row and recover once', async ({ page }) => {
  await page.context().setOffline(true);
  await page.locator('#addFab').tap();
  await page.evaluate(() => {
    const buttons = document.querySelectorAll('.add-opt');
    buttons[0].click();
    buttons[1].click();
  });
  await expect(page.locator('#todayTotal')).toHaveText('1');
  await expect(page.locator('#syncBadge')).toContainText('Çevrimdışı');
  expect(await page.evaluate(() => api.outbox().length)).toBe(1);
  await page.evaluate(() => mock.release());
  await page.context().setOffline(false);
  await expect.poll(() => page.evaluate(() => [api.outbox().length, mock.calls, mock.rows.length]))
    .toEqual([0, ['insert'], 1]);
  await expect(page.locator('#syncBadge')).toBeEmpty();
});

test('empty view distinguishes a read error from a confirmed empty day', async ({ page }) => {
  await page.evaluate(async () => {
    mock.failPage = true;
    mock.rows = ['a','b','c'].map(id => ({ id, who: 'utku', ts: Date.now() }));
    await api.syncFromRemote();
  });
  await expect(page.locator('#syncBadge')).toContainText('Bulut hatası');
  await expect(page.locator('#todayEmpty')).toContainText('Bu cihazda');
  await page.evaluate(async () => {
    mock.rows = [];
    await api.syncFromRemote();
  });
  await expect(page.locator('#todayEmpty')).toContainText('Bugün henüz kayıt yok');
});

test('unresolved initial read announces loading', async ({ page }) => {
  await page.route('**/vendor/supabase-*.js', route => route.fulfill({
    contentType: 'application/javascript',
    body: 'window.supabase.createClient = () => ({ from: () => ({ select() { return this; }, order() { return this; }, range: () => new Promise(() => {}) }) });'
  }));
  await page.reload();
  await expect(page.locator('#todayEmpty')).toHaveText('Kayıtlar yükleniyor…');
  await expect(page.locator('#syncBadge')).toHaveAttribute('role', 'status');
});
