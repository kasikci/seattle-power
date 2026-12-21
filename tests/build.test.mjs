import { readFileSync, readdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import test from 'node:test';
import assert from 'node:assert/strict';
import { matches, candidates } from '../docs/lookup.mjs';
import { coverage } from '../docs/outages.mjs';

const read = file => readFileSync('docs/' + file, 'utf8');
test('the built index resolves the Space Needle and flags downtown network coverage', () => {
  const area = JSON.parse(read('boundaries.json'));
  for (const [number, street, status] of [[400, 'Broad St', 'covered'], [600, '4th Ave', 'network']]) {
    const rows = candidates(read('addresses/' + number % 251 + '.txt'), number);
    const [match] = matches(rows, number + ' ' + street + ', Seattle');
    assert.ok(match.exact);
    assert.equal(coverage(match.point, area), status);
  }
});

test('the Allen School address autocompletes at the county point for the same building', () => {
  const campus = candidates(read('addresses/185.txt'), 185);
  const county = candidates(read('addresses/' + 3785 % 251 + '.txt'), 3785);
  const [building] = matches(county, '3785 East Stevens Way NE');
  assert.ok(building.exact);
  const address = '185 E Stevens Way NE';
  for (let length = 5; length <= address.length; length++) {
    const prefix = address.slice(0, length);
    const suggestion = matches(campus, prefix).find(item => item.label === address + ', Seattle, WA 98195');
    assert.ok(suggestion, prefix);
    assert.equal(suggestion.exact, length === address.length);
    assert.deepEqual(suggestion.point, building.point);
  }
  assert.ok(matches(campus, '185 East Stevens Way NE, Seattle, WA 98195-2350')[0].exact);
  assert.deepEqual(matches(campus, '185 W Stevens Way NE'), []);
});

test('each address download is under 32 KiB gzipped', () => {
  const files = readdirSync('docs/addresses');
  assert.equal(files.length, 251);
  for (const file of files) {
    const size = gzipSync(read('addresses/' + file)).length;
    assert.ok(size > 0 && size < 32768, file + ' compressed to ' + size + ' bytes');
  }
});

test('city address points fill county gaps without duplicating existing Seattle addresses', () => {
  for (const [number, street] of [[3787, 'E Stevens Way NE'], [3990, 'W Stevens Way NE'], [400, 'Broad St']]) {
    const rows = candidates(read('addresses/' + number % 251 + '.txt'), number);
    const exact = matches(rows, number + ' ' + street + ', Seattle').filter(row => row.exact);
    assert.equal(exact.length, 1, number + ' ' + street);
    assert.ok(exact[0].point.every(Number.isFinite));
  }
});

test('the public page loads matching versions of the app, autocomplete module and address data', () => {
  const html = read('index.html');
  const app = read('app.mjs');
  const version = html.match(/src="\.\/app\.mjs\?v=(\d+)"/)?.[1];
  assert.ok(version);
  assert.ok(html.includes('href="./lookup.mjs?v=' + version + '"'));
  assert.ok(app.includes("from './lookup.mjs?v=" + version + "'"));
  assert.ok(app.includes("'.txt?v=" + version + "'"));
});
