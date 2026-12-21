import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { boundaryKey, feed, validBoundary } from '../docs/outages.mjs';

// Keep full-precision rings for versioned pins. Missing entries are resolved
// against City Light directly when someone checks an address.
export async function makeIndex(events, previous, load) {
  const index = {};
  const pending = new Map();
  for (const event of events) {
    const key = boundaryKey(event);
    if (!key || event.polygons) continue;
    if (validBoundary({ rings: previous?.[key] })) index[key] = previous[key];
    else pending.set(key, event.id);
  }
  const entries = pending.entries();
  async function worker() {
    for (const [key, id] of entries) {
      const polygons = await load(id);
      if (validBoundary(polygons)) index[key] = polygons.rings;
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, pending.size) }, worker));
  return Object.fromEntries(Object.keys(index).sort().map(key => [key, index[key]]));
}

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw Error('HTTP ' + response.status);
  return response.json();
}

async function refresh() {
  const file = 'docs/outage-index.json';
  const events = await get(feed);
  if (!Array.isArray(events)) throw Error('Invalid outage feed');
  const previous = await readFile(file, 'utf8').then(JSON.parse).catch(() =>
    get('https://seattlepower.bariskasikci.org/outage-index.json').catch(() => ({})));
  const index = await makeIndex(events, previous, async id => {
    await wait(150);
    return get(feed + '/' + id + '/polygons').catch(() => null);
  });
  const json = JSON.stringify(index);
  console.log('Indexed', Object.keys(index).length, 'of', events.length, 'reports');
  if (process.argv.includes('--if-changed') && json === JSON.stringify(previous)) return;
  await writeFile(file, json);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await refresh();
