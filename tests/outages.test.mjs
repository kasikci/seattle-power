import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, checkEvents } from '../docs/outages.mjs';

const square = (x, y, d) => [[x,y], [x+d,y], [x+d,y+d], [x,y+d]];
const area = { service: [square(-122.5, 47.4, .4)], networks: [[square(-122.34, 47.6, .01)]] };
const event = {
  title: 'Outage', polygons: {
    rings: [square(-122.4, 47.5, .05), square(-122.39, 47.51, .01), square(-122.3, 47.6, .02)],
  },
};
const point = [-122.37, 47.535];

test('checks separate areas including an unclosed ring', () => {
  assert.equal(checkEvents(point, [event]).event, event);
  assert.equal(checkEvents([-122.29, 47.61], [event]).event, event);
});
test('respects polygon holes', () => {
  assert.equal(checkEvents([-122.385, 47.515], [event]).status, 'clear');
});
test('includes points on the edge', () => {
  assert.equal(checkEvents([-122.4, 47.505], [event]).status, 'outage');
});
test('a valid empty feed means no reports', () => {
  assert.equal(checkEvents(point, []).status, 'clear');
});
test('an incomplete feed never produces a false all-clear', () => {
  for (const data of [null, {}, [{}], [{ polygons: { rings: [] } }], [{ polygons: { rings: [[[1]]] } }]]) {
    assert.equal(checkEvents(point, data).status, 'unknown');
  }
});
test('a confirmed outage takes priority over an incomplete record', () => {
  assert.equal(checkEvents(point, [{}, event]).status, 'outage');
});
test('a future planned outage is not an active outage', () => {
  assert.equal(checkEvents(point, [{ ...event, startTime: Date.now() + 600000 }]).status, 'clear');
});
test('checks the service boundary and underground networks', () => {
  assert.equal(coverage(point, area), 'covered');
  assert.equal(coverage([-122, 47.5], area), 'outside');
  assert.equal(coverage([-122.335, 47.605], area), 'network');
});
test('flags uncertain locations near a boundary', () => {
  assert.equal(coverage([-122.49999, 47.5], area), 'edge');
  assert.equal(checkEvents([-122.4001, 47.505], [event], 20).status, 'edge');
});

import { checkReports } from '../docs/outages.mjs';

const pins = Array.from({ length: 10 }, (_, id) => ({
  id: 101 + id, longitude: point[0] + id * .0005, latitude: point[1], numPeople: 1,
}));

test('checks individual boundaries when a busy feed returns only pins', async () => {
  const match = await checkReports(point, pins, 0, async id => id === 101 ? event.polygons : null);
  assert.equal(match.status, 'outage');
  assert.equal(match.event.id, 101);
});

test('caps individual downloads and discloses partial coverage', async () => {
  const requests = [];
  const match = await checkReports(point, pins, 0, async id => {
    requests.push(id);
    return { rings: [square(-122.3, 47.6, .001)] };
  });
  assert.equal(match.status, 'partial');
  assert.deepEqual(requests, [101, 102, 103]);
});

test('checks for a large outage even with many closer single-house reports', async () => {
  const large = { ...pins[0], id: 500, latitude: point[1] + .01, numPeople: 2100 };
  const match = await checkReports(point, [...pins, large], 0, async id => id === 500 ? event.polygons : null);
  assert.equal(match.status, 'outage');
});

test('does not need extra requests when a supplied area already matches', async () => {
  const match = await checkReports(point, [event, ...pins], 0, () => assert.fail());
  assert.equal(match.status, 'outage');
});

test('unavailable nearby boundaries leave the result unverified', async () => {
  const match = await checkReports(point, pins, 0, async () => null);
  assert.equal(match.status, 'unknown');
});

test('a complete set of fetched boundaries allows a full check', async () => {
  const match = await checkReports(point, pins.slice(0, 1), 0, async () => ({ rings: [square(-122.3, 47.6, .001)] }));
  assert.equal(match.status, 'clear');
});
