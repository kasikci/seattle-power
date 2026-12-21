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

test('each address download is under 32 KiB gzipped', () => {
  const files = readdirSync('docs/addresses');
  assert.equal(files.length, 251);
  for (const file of files) {
    const size = gzipSync(read('addresses/' + file)).length;
    assert.ok(size > 0 && size < 32768, file + ' compressed to ' + size + ' bytes');
  }
});
