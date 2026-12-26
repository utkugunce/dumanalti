const { test, expect } = require('./synthetic');

for (const action of ['edit', 'delete', 'failure']) {
  test('in-flight insert + ' + action, async ({ page }) => {
    const result = await page.evaluate(async action => {
      api.addEntry('utku', 10, 10);
      await new Promise(resolve => setTimeout(resolve, 0));
      const { id, ts } = api.entries()[0];
      if (action === 'delete') api.deleteEntry(id);
      else api.updateEntry(id, 'gozde', ts);
      mock.fail = action === 'failure';
      mock.release();
      await new Promise(resolve => setTimeout(resolve, 0));
      return [mock.calls, api.entries().map(r => r.who), mock.rows.filter(r => !r.deleted_at).map(r => r.who), api.outbox().length];
    }, action);
    const expected = action === 'delete' ? [] : ['gozde'];
    expect(result).toEqual(action === 'failure' ? [['insert'], expected, [], 2] : [['insert', 'update'], expected, expected, 0]);
  });
}

test('stale cache and tombstone', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const row = { id: 'dead', who: 'utku', ts: Date.now() };
    api.entries().push(row, { ...row, id: 'missing' });
    mock.rows.push({ ...row, deleted_at: new Date().toISOString() });
    mock.release();
    await api.syncFromRemote();
    const recovery = JSON.parse(localStorage.getItem('dumanalti.entries.v1.recovery') || '[]');
    return [api.entries().map(r => r.id), mock.calls, api.outbox().length, recovery.map(r => r.id)];
  });
  expect(result).toEqual([[], [], 0, ['missing']]);
});

test('coordinates', async ({ page }) => {
  expect(await page.evaluate(() => [null, '', ' ', 0, '0'].map(lat =>
    api.normalizeEntry({ id: 'a', who: 'utku', ts: Date.now(), lat, lng: lat }).lat
  ))).toEqual([undefined, undefined, undefined, 0, 0]);
});

test('paged refresh is atomic', async ({ page }) => {
  expect(await page.evaluate(async () => {
    mock.pages = [];
    const ts = Date.now();
    mock.rows = ['a','b','c'].map(id => ({ id, who: 'utku', ts }));
    await api.syncFromRemote();
    const pages = mock.pages.slice();
    mock.failPage = true;
    mock.rows[0].who = 'gozde';
    await api.syncFromRemote();
    return [pages, api.entries().length, api.entries()[0].who];
  })).toEqual([['ts','id','ts','id'], 3, 'utku']);
});

test('reset without client', async ({ page }) => {
  expect(await page.evaluate(() => {
    api.disconnect();
    window.prompt = () => 'SIFIRLA';
    window.alert = () => {};
    api.entries().push({ id: 'a', who: 'utku', ts: Date.now() });
    api.resetData();
    return [api.entries().length, api.outbox()[0].type];
  })).toEqual([0, 'delete']);
});


test('failed insert blocks only its own updates until retry', async ({ page }) => {
  expect(await page.evaluate(async () => {
    api.addEntry('utku', 10, 10);
    await new Promise(resolve => setTimeout(resolve, 0));
    const { id, ts } = api.entries()[0];
    api.updateEntry(id, 'gozde', ts);
    mock.rows.push({ id: 'other', ts, who: 'utku' });
    api.outbox().push({ type: 'update', id: 'other', fields: { who: 'both' } });
    mock.fail = true;
    mock.release();
    await api.flushOutbox();
    const first = [mock.rows[0].who, api.outbox().length];
    mock.fail = false;
    await api.flushOutbox();
    return [first, mock.rows[1].who, api.outbox().length];
  })).toEqual([['both', 2], 'gozde', 0]);
});

test('refresh respects pending edits and soft deletes', async ({ page }) => {
  expect(await page.evaluate(async () => {
    const ts = Date.now();
    mock.rows = ['a','b'].map(id => ({ id, ts, who: 'utku' }));
    await api.syncFromRemote();
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    api.updateEntry('a', 'gozde', ts);
    api.deleteEntry('b');
    delete navigator.onLine;
    await api.syncFromRemote();
    return [api.entries().map(r => r.who), api.outbox().length];
  })).toEqual([['gozde'], 2]);
});

test('duplicate page cannot replace the cache', async ({ page }) => {
  expect(await page.evaluate(async () => {
    api.entries().push({ id: 'kept', who: 'gozde', ts: Date.now() });
    mock.rows = ['a','b','a'].map(id => ({ id, ts: Date.now(), who: 'utku' }));
    await api.syncFromRemote();
    return api.entries().map(r => r.id);
  })).toEqual(['kept']);
});
