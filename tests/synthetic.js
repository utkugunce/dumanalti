const { test: base, expect } = require('@playwright/test');
const fs = require('node:fs');

const test = base.extend({
  serviceWorkers: 'block',
  page: async ({ page }, use) => {
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://localhost:8000') return route.abort();
      const file = url.pathname.slice(1) || 'index.html';
      if (file === 'config.js') return route.fulfill({ contentType: 'application/javascript',
        body: 'window.DUMANALTI_CONFIG={supabaseUrl:"mock",supabaseKey:"mock"}' });
      if (file.startsWith('vendor/supabase')) return route.fulfill({ body: '' });
      if (file === 'app.js') return route.fulfill({ contentType: 'application/javascript',
        body: fs.readFileSync(file, 'utf8').replace('window.DUMANALTI_TEST_EXPORTS = {',
          'window.api = window.DUMANALTI_TEST_EXPORTS = { syncFromRemote, flushOutbox, resetData, disconnect(){ sb=null; },') });
      if (!/^(index\.html|styles\.css|manifest\.json|(?:icons|vendor)\/[\w.-]+)$/.test(file)) return route.abort();
      return route.fulfill({ path: file });
    });
    await page.addInitScript(() => {
      localStorage.setItem('dumanalti.onboarded.v1', '1');
      const m = window.mock = { rows: [], calls: [], pages: [] };
      const gate = new Promise(resolve => m.release = resolve);
      const table = {
        select() {
          return {
            order(key) { m.pages.push(key); return this; },
            then(resolve) { return Promise.resolve({ data: structuredClone(m.rows) }).then(resolve); }, // legacy query
            async range(start, end) {
              if (start && m.failPage) return { error: { message: 'page' } };
              return { count: m.rows.length, data: structuredClone(m.rows.slice(start, Math.min(start + 2, end + 1))) };
            }
          };
        },
        async upsert(row) {
          m.calls.push('insert');
          await gate;
          if (m.fail) return { error: { message: 'insert' } };
          if (!m.rows.some(r => r.id === row.id)) m.rows.push(row);
          return {};
        },
        update(fields) {
          return { async eq(_, id) {
            m.calls.push('update');
            Object.assign(m.rows.find(r => r.id === id), fields);
            return {};
          }};
        }
      };
      window.supabase = { createClient: () => ({
        from: () => table,
        channel: () => ({ on() { return this; }, subscribe() { m.ready = true; return this; } })
      }) };
    });
    await page.goto('http://localhost:8000/');
    await page.waitForFunction(() => mock.ready);
    await use(page);
  }
});

module.exports = { test, expect };
