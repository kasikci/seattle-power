import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const html = readFileSync('docs/index.html', 'utf8');
const script = html.match(/<script id="visits">([\s\S]*?)<\/script>/)?.[1];
const origin = 'https://power.bariskasikci.org';

function page({ site = origin, navigator = {}, hidden = false, blocked = false, fallback = false } = {}) {
  const events = new EventTarget();
  const document = Object.assign(new EventTarget(), { hidden });
  const requests = [];
  const idle = [];
  assert.ok(script, 'Expected inline visit counter');
  runInNewContext(script, {
    document, navigator, location: new URL(site + '/?private=query#fragment'),
    addEventListener: events.addEventListener.bind(events),
    requestIdleCallback: fallback ? undefined : callback => idle.push(callback),
    setTimeout: (callback, delay) => {
      assert.ok(delay > 0);
      idle.push(callback);
    },
    fetch: async (url, options) => {
      requests.push({ url, options });
      if (blocked) throw Error('Blocked');
    },
  });
  return {
    requests,
    load: () => events.dispatchEvent(new Event('load')),
    flush: () => idle.splice(0).forEach(callback => callback()),
    show() {
      document.hidden = false;
      document.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

test('waits for load and idle time, then sends one fixed, low-priority request', () => {
  const p = page();
  p.flush();
  assert.equal(p.requests.length, 0);
  p.load();
  assert.equal(p.requests.length, 0);
  p.flush();
  p.show();
  p.flush();
  assert.equal(p.requests.length, 1);
  const { url, options } = p.requests[0];
  assert.equal(url, 'https://seattlepower.goatcounter.com/count?p=/');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.equal(options.priority, 'low');
  assert.equal(options.body, undefined);
  assert.equal(options.redirect, 'error');
  assert.equal(options.mode, 'no-cors');
});

test('counts the Seattle Power hostname using the same private counter', () => {
  const p = page({ site: 'https://seattlepower.bariskasikci.org' });
  p.load();
  p.flush();
  assert.equal(p.requests.length, 1);
  assert.equal(p.requests[0].url, 'https://seattlepower.goatcounter.com/count?p=/');
});

test('excludes local development, previews and copies of the site', () => {
  for (const site of ['http://127.0.0.1:18743', 'https://example.org',
    'https://seattlepower.bariskasikci.org.example.org', 'http://seattlepower.bariskasikci.org']) {
    const p = page({ site });
    p.load();
    p.flush();
    assert.equal(p.requests.length, 0);
  }
});

test('respects Do Not Track and Global Privacy Control', () => {
  for (const navigator of [{ doNotTrack: '1' }, { globalPrivacyControl: true }]) {
    const p = page({ navigator });
    p.load();
    p.flush();
    assert.equal(p.requests.length, 0);
  }
});

test('waits for a background tab to be visible before counting it', () => {
  const p = page({ hidden: true });
  p.load();
  p.flush();
  assert.equal(p.requests.length, 0);
  p.show();
  p.flush();
  assert.equal(p.requests.length, 1);
});

test('a blocked counter fails silently without retrying', async () => {
  const p = page({ blocked: true });
  p.load();
  p.flush();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(p.requests.length, 1);
});

test('uses a delayed request when the browser lacks idle callbacks', () => {
  const p = page({ fallback: true });
  p.load();
  assert.equal(p.requests.length, 0);
  p.flush();
  assert.equal(p.requests.length, 1);
});
