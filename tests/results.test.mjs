import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boundaryKey, feed } from '../docs/outages.mjs';

const pin = { id: 1, startTime: 123, lastUpdatedTime: 456 };
const outside = [[[-122.3, 47.6], [-122.2, 47.6], [-122.3, 47.7]]];

async function lookup(t, events, index, load) {
  const done = Promise.withResolvers();
  const input = { form: {}, value: '400 Broad St', blur() {}, setAttribute() {}, removeAttribute() {} };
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
  await import('../docs/app.mjs?test=' + encodeURIComponent(t.name));
  await input.form.onsubmit({ preventDefault() {} });
  return { messages: await done.promise, requests };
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
