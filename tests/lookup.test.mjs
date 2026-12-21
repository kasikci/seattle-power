import test from 'node:test';
import assert from 'node:assert/strict';
import { houseNumber, candidates, matches } from '../docs/lookup.mjs';

const rows = [
  '400 BROAD ST\tSeattle\t\t98109\t620493\t349301',
  '400 BROADWAY E\tSeattle\t\t98102\t622143\t320670',
  '400 SW 152ND ST\tBurien\tSEATTLE\t98166\t467147\t339612',
  '400 4TH AVE W\tSeattle\t\t98119\t622478\t361589',
  '4000 4TH AVE\tSeattle\t\t98119\t622478\t361589',
].join('\n');
const addresses = candidates(rows, 400);

test('starts a lookup only after the house number', () => {
  assert.equal(houseNumber('400'), null);
  assert.equal(houseNumber(' 400 '), 400);
  assert.equal(houseNumber('400 Broad St'), 400);
  assert.equal(houseNumber('Seattle'), null);
});

test('matches full street names, apartment numbers and ZIP+4', () => {
  const [match] = matches(addresses, '400 Broad Street, Apt 5, Seattle, WA 98109-1234');
  assert.equal(match.label, '400 Broad St, Seattle, WA 98109');
  assert.equal(match.exact, true);
  assert.deepEqual(match.point, [-122.349301, 47.620493]);
});

test('does not silently choose a partial or ambiguous match', () => {
  const partial = matches(addresses, '400 broad');
  assert.equal(partial.length, 2);
  assert.ok(partial.every(a => !a.exact));
  assert.equal(matches(addresses, '400 4th Avenue')[0].exact, false);
});

test('accepts a postal city and spelled-out directions', () => {
  assert.equal(matches(addresses, '400 Southwest 152nd Street, Seattle WA')[0].exact, true);
  assert.equal(matches(addresses, '400 4th Avenue West')[0].exact, true);
});

test('does not ignore conflicting city or ZIP information', () => {
  assert.deepEqual(matches(addresses, '400 Broad St, Tacoma'), []);
  assert.deepEqual(matches(addresses, '400 Broad St 98102'), []);
  assert.deepEqual(matches(addresses, '4000 4th Ave'), []);
});

test('keeps street names beginning with a unit abbreviation', () => {
  const rows = candidates('400 NE STEVENS WAY\tSeattle\t\t98105\t660000\t310000', 400);
  assert.deepEqual(matches(rows, '400 NE STEWART WAY'), []);
});
