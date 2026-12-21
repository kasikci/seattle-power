import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Exercise the real page handlers with just the controls they use while typing.
async function page(t, delayFirst = false) {
  const input = {
    form: {}, value: '',
    setAttribute(name, value) { this[name] = value; },
    removeAttribute(name) { delete this[name]; },
  };
  const list = { hidden: true, replaceChildren(...rows) { this.children = rows; } };
  const elements = { address: input, choices: list, result: { replaceChildren() {} } };
  globalThis.document = {
    activeElement: input,
    getElementById: id => elements[id] ??= {},
    createElement: () => ({}),
  };
  t.after(() => { delete globalThis.document; });
  const downloads = [];
  const first = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async url => {
    if (!url.startsWith('./addresses/')) return { ok: false };
    downloads.push(url);
    if (delayFirst && downloads.length === 1) await first.promise;
    return { ok: true, text: () => readFileSync('docs/' + url.split('?')[0], 'utf8') };
  });
  await import('../docs/app.mjs?test=' + encodeURIComponent(t.name));
  return {
    input, downloads, release: first.resolve,
    type(value) { input.value = value; return input.oninput(); },
    choices: () => list.hidden ? [] : list.children.map(row => row.textContent),
  };
}

test('suggests from the first digit, narrows with each edit and reuses downloads on backspace', async t => {
  const p = await page(t);
  for (const value of ['1', '18', '185', '185 ', '185 E', '185 E St', '185 E', '185', '18']) {
    await p.type(value);
    assert.equal(p.input['aria-expanded'], 'true', value);
    assert.ok(p.choices().length > 0 && p.choices().length <= 5, value);
    assert.ok(p.choices().every(label => label.startsWith(value)), value);
    if (value === '185 E St') assert.deepEqual(p.choices(), ['185 E Stevens Way NE, Seattle, WA 98195']);
  }
  assert.equal(p.downloads.length, 2);
  await p.type('');
  assert.equal(p.input['aria-expanded'], 'false');
  assert.deepEqual(p.choices(), []);
});

test('a late response cannot replace newer suggestions', async t => {
  const p = await page(t, true);
  const previous = p.type('1');
  await p.type('185 E St');
  p.release();
  await previous;
  assert.deepEqual(p.choices(), ['185 E Stevens Way NE, Seattle, WA 98195']);
});

test('returning to an unfinished address reopens its suggestions without downloading again', async t => {
  const p = await page(t);
  await p.type('185 E');
  p.input.onblur();
  assert.deepEqual(p.choices(), []);
  await p.input.onfocus();
  assert.deepEqual(p.choices(), ['185 E Stevens Way NE, Seattle, WA 98195']);
  assert.equal(p.downloads.length, 1);
});

test('Escape dismisses a pending lookup until the next edit', async t => {
  const p = await page(t, true);
  const loading = p.type('185 E');
  p.input.onkeydown({ key: 'Escape' });
  p.release();
  await loading;
  assert.deepEqual(p.choices(), []);
  await p.type('185 E St');
  assert.equal(p.choices().length, 1);
});
