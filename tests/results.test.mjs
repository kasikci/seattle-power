import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boundaryKey, feed } from '../docs/outages.mjs';

const pin = { id: 1, startTime: 123, lastUpdatedTime: 456 };
const outside = [[[-122.3, 47.6], [-122.2, 47.6], [-122.3, 47.7]]];

let nextPage = 0;
async function lookup(t, events, index, load, search = '400 Broad St') {
  const done = Promise.withResolvers();
  const input = { form: {}, value: '', blur() {}, focus() {}, setAttribute() {}, removeAttribute() {} };
  const result = { replaceChildren(box) { if (box) done.resolve(box.children.map(child => child.textContent)); } };
  const elements = { address: input, result };
  globalThis.document = {
    getElementById: id => elements[id] ??= {},
    createElement: () => ({ children: [], append(child) { this.children.push(child); } }),
  };
  t.after(() => { delete globalThis.document; });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async url => {
    requests.push(url);
    if (url === feed) return { ok: true, json: () => events };
    if (url === './outage-index.json') return { ok: true, json: () => index };
    if (url.startsWith(feed + '/')) return { ok: true, json: () => load };
    const text = readFileSync('docs/' + url.split('?')[0], 'utf8');
    return { ok: true, json: () => JSON.parse(text), text: () => text };
  });
  await import('../docs/app.mjs?test=' + ++nextPage);
  if (!search) return { requests, elements };
  input.value = search;
  await input.form.onsubmit({ preventDefault() {} });
  return { messages: await done.promise, requests, elements };
}

test('a complete check combines indexed and new reports and displays the total', async t => {
  const events = [pin, { ...pin, id: 2 }];
  const { messages, requests } = await lookup(t, events, { [boundaryKey(pin)]: outside }, { rings: outside });
  assert.equal(messages[0], 'No outage reported');
  assert.ok(messages.includes('Checked all 2 active reports.'));
  assert.deepEqual(requests.filter(url => url.startsWith(feed + '/')), [feed + '/2/polygons']);
});

test('the page cannot show a clear result when an individual download fails', async t => {
  const { messages } = await lookup(t, [pin], {}, null);
  assert.equal(messages[0], 'Unable to verify power status');
});

test('a valid empty feed needs no boundary download', async t => {
  const { messages, requests } = await lookup(t, [], {}, null);
  assert.equal(messages[0], 'No outage reported');
  assert.ok(!requests.includes('./outage-index.json'));
});

test('a reload reuses matching public boundaries but always reads the live report list', async t => {
  const saved = new Map();
  globalThis.sessionStorage = { getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v) };
  t.after(() => { delete globalThis.sessionStorage; });
  const first = await lookup(t, [pin], {}, { rings: outside });
  assert.equal(first.messages[0], 'No outage reported');
  const again = await lookup(t, [pin], {}, null);
  assert.equal(again.messages[0], 'No outage reported');
  assert.ok(again.requests.includes(feed));
  assert.ok(!again.requests.includes(feed + '/1/polygons'));
  assert.ok(!JSON.stringify([...saved]).includes('Broad'));
  const changed = await lookup(t, [{ ...pin, lastUpdatedTime: 457 }], {}, null);
  assert.ok(changed.requests.includes(feed + '/1/polygons'));
  assert.equal(changed.messages[0], 'Unable to verify power status');
});

test('a malformed tab cache or blocked storage cannot suppress a live outage', async t => {
  globalThis.sessionStorage = { getItem: () => 'invalid', setItem() { throw Error('quota'); } };
  t.after(() => { delete globalThis.sessionStorage; });
  const rings = [[[-122.36, 47.61], [-122.34, 47.61], [-122.34, 47.64], [-122.36, 47.64]]];
  const { messages } = await lookup(t, [pin], {}, { rings });
  assert.equal(messages[0], 'Outage reported');
});

test('saving is opt-in and restores only the matched label without automatically searching', async t => {
  const stored = new Map();
  globalThis.localStorage = {
    getItem: key => stored.get(key), setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key),
  };
  t.after(() => { delete globalThis.localStorage; });
  const first = await lookup(t, [], {}, null, '400 Broad St Apt 34');
  assert.equal(stored.size, 0);
  first.elements.remember.onclick();
  assert.deepEqual([...stored.values()], ['400 Broad St, Seattle, WA 98109']);
  const other = await lookup(t, [], {}, null, '185 E Stevens Way NE');
  assert.equal(other.elements.remember.textContent, 'Replace saved address on this device');
  const back = await lookup(t, [], {}, null, '');
  assert.equal(back.elements.address.value, '400 Broad St, Seattle, WA 98109');
  assert.deepEqual(back.requests, []);
  assert.equal(back.elements.remember.textContent, 'Forget');
  back.elements.remember.onclick();
  assert.equal(stored.size, 0);
  assert.equal(back.elements.address.value, '');
  const last = await lookup(t, [], {}, null, '');
  assert.equal(last.elements.address.value, '');
});

test('storage restrictions leave lookups working and never claim the address was saved', async t => {
  globalThis.localStorage = {
    getItem() { throw Error('blocked'); }, setItem() { throw Error('blocked'); },
  };
  t.after(() => { delete globalThis.localStorage; });
  const { messages, elements } = await lookup(t, [], {}, null);
  assert.equal(messages[0], 'No outage reported');
  elements.remember.onclick();
  assert.match(elements['memory-note'].textContent, /couldn’t save/i);
});
