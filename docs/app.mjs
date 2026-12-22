import { addressShard, candidates, houseNumber, matches } from './lookup.mjs?v=5';
import { boundaryKey, checkReports, coverage, feed, validBoundary, withBoundaries } from './outages.mjs?v=5';

const $ = id => document.getElementById(id);
const input = $('address');
const list = $('choices');
const result = $('result');
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
let revision = 0;
let listRevision = 0;
let suggestions = [];
let active = -1;
const addressFiles = new Map();
let addressRequest;
let boundaries;
let reports;
let fetchedAt = 0;

async function request(url, plain = false) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(12000),
      cache: url.startsWith(feed) || url === './outage-index.json' ? 'no-store' : 'default',
      referrerPolicy: 'no-referrer',
    });
    if (response.ok) return await (plain ? response.text() : response.json());
  } catch {
    // Background requests may fail before the user submits.
  }
  return null;
}

async function loadReports() {
  const events = await request(feed);
  if (!Array.isArray(events) || events.every(event => event?.polygons)) return events;
  return withBoundaries(events, await request('./outage-index.json'));
}

// Keep only public geometry missing from the shared index. The live feed
// must still confirm the report version before any stored ring can be used.
async function checkActiveReports(item, events, cancelled) {
  const cacheKey = 'seattle-power:extra-rings';
  let saved;
  const current = {};
  let changed = false;
  async function load(id, event) {
    if (saved === undefined) {
      try { saved = JSON.parse(sessionStorage.getItem(cacheKey)); } catch { saved = null; }
    }
    const key = boundaryKey(event);
    if (key && validBoundary({ rings: saved?.[key] })) {
      current[key] = saved[key];
      return { rings: saved[key] };
    }
    const polygons = await request(feed + '/' + id + '/polygons');
    if (key && validBoundary(polygons)) {
      current[key] = polygons.rings;
      changed = true;
    }
    return polygons;
  }
  const match = await checkReports(item.point, events, item.accuracy, load, cancelled);
  if (changed && !cancelled()) {
    try { sessionStorage.setItem(cacheKey, JSON.stringify(current)); } catch { /* Optional cache. */ }
  }
  return match;
}

function prepare() {
  boundaries ??= request('./boundaries.json');
  if (!reports || Date.now() - fetchedAt > 60000) {
    fetchedAt = Date.now();
    reports = loadReports();
  }
}

function addresses(number) {
  if (addressRequest?.number !== number) {
    const key = addressShard(number);
    if (!addressFiles.has(key)) {
      const file = request('./addresses/' + key + '.txt?v=5', true);
      addressFiles.set(key, file);
      file.then(text => { if (!text) addressFiles.delete(key); });
    }
    const promise = addressFiles.get(key)
      .then(text => text ? candidates(text, number) : null).catch(() => null);
    addressRequest = { number, promise };
  }
  return addressRequest.promise;
}

function closeList() {
  listRevision++;
  active = -1;
  suggestions = [];
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function showList(found) {
  closeList();
  suggestions = found.slice(0, 5);
  list.replaceChildren(...suggestions.map((item, index) => {
    const row = document.createElement('li');
    row.id = 'choice-' + index;
    row.role = 'option';
    row.textContent = item.label;
    row.onmousedown = e => e.preventDefault();
    row.onclick = () => select(item);
    return row;
  }));
  list.hidden = !suggestions.length;
  input.setAttribute('aria-expanded', String(!list.hidden));
}

function reset() {
  revision++;
  closeList();
  result.replaceChildren();
  $('clear').hidden = !input.value;
  $('memory').hidden = true;
}

const savedKey = 'seattle-power:address';
let savedAddress = '';
try { savedAddress = localStorage.getItem(savedKey) || ''; } catch { /* Storage is optional. */ }

function showMemory(label) {
  const saved = label === savedAddress;
  const button = $('remember');
  const note = $('memory-note');
  $('memory').hidden = false;
  note.textContent = saved ? 'Saved on this device' : '';
  button.textContent = saved ? 'Forget' :
    savedAddress ? 'Replace saved address on this device' : 'Remember this address on this device';
  button.onclick = () => {
    try {
      if (saved) localStorage.removeItem(savedKey);
      else localStorage.setItem(savedKey, label);
    } catch {
      note.textContent = saved ? 'Couldn’t remove the saved address.' : 'Couldn’t save on this device.';
      return;
    }
    savedAddress = saved ? '' : label;
    if (saved) {
      input.value = '';
      reset();
      input.focus();
    } else {
      showMemory(label);
    }
  };
}

if (savedAddress) {
  input.value = savedAddress;
  $('clear').hidden = false;
  showMemory(savedAddress);
}

function select(item) {
  input.value = item.label;
  reset();
  showMemory(item.label);
  input.blur();
  check(item);
}

async function suggest() {
  const id = listRevision;
  const number = houseNumber(input.value);
  if (!number) return;
  const rows = await addresses(number);
  if (listRevision !== id || document.activeElement !== input || !rows) return;
  showList(matches(rows, input.value));
}

input.oninput = () => {
  reset();
  if (input.value.trim()) prepare();
  return suggest();
};

input.onfocus = () => {
  if (input.value && !result.textContent) return suggest();
};

input.onkeydown = event => {
  if (event.key === 'Escape') closeList();
  if (!suggestions.length || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
  event.preventDefault();
  const step = event.key === 'ArrowUp' ? -1 : 1;
  active = active < 0 && step < 0 ? suggestions.length - 1 :
    (active + step + suggestions.length) % suggestions.length;
  for (const [i, row] of [...list.children].entries()) row.setAttribute('aria-selected', String(i === active));
  input.setAttribute('aria-activedescendant', list.children[active].id);
};
input.onblur = closeList;
$('clear').onclick = () => {
  input.value = '';
  reset();
  input.focus();
};

input.form.onsubmit = async event => {
  event.preventDefault();
  if (active >= 0) return select(suggestions[active]);
  reset();
  const id = revision;
  const number = houseNumber(input.value);
  if (!number || !input.value.trim().includes(' ')) {
    result.textContent = 'Enter a house number and street, like 400 Broad St.';
    input.focus();
    return;
  }
  prepare();
  result.textContent = 'Finding your address…';
  const rows = await addresses(number);
  if (revision !== id) return;
  if (!rows) {
    addressRequest = null;
    result.textContent = 'Couldn’t load addresses. Check your connection and try again.';
    return;
  }
  const found = matches(rows, input.value);
  if (found[0]?.exact && !found[1]?.exact) return select(found[0]);
  input.focus();
  if (found.length) {
    showList(found);
    result.textContent = 'Select your address from the list.';
  } else {
    result.textContent = 'No matching address. Check the street number and direction, or try your location.';
  }
};

$('location').onclick = () => {
  input.value = '';
  reset();
  const id = revision;
  result.textContent = 'Finding your location…';
  function failed() {
    if (revision === id) result.textContent = 'Couldn’t get your location. Enter your street address instead.';
  }
  if (!navigator.geolocation) return failed();
  prepare();
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (revision !== id) return;
    if (coords.accuracy > 100) {
      result.textContent = 'Your location is too approximate. Enter your street address for a closer check.';
      return;
    }
    check({ point: [coords.longitude, coords.latitude], accuracy: coords.accuracy, label: 'Current location' });
  }, failed, { timeout: 10000, enableHighAccuracy: true, maximumAge: 30000 });
};

const messages = {
  clear: ['No outage reported', 'City Light’s map shows no outage here. New outages may take a few minutes to appear.'],
  outage: ['Outage reported', 'This location is inside a reported outage area.'],
  unknown: ['Unable to verify power status', 'Current outage data is unavailable or incomplete. Please try again or check City Light’s map.'],
  outside: ['Outside the service area', 'This location is outside Seattle City Light’s service area. Check with your local power provider.'],
  network: ['Limited map coverage', 'This location is in an underground network. City Light’s map may omit outages here. Call (206) 684-3000 to confirm.'],
  edge: ['Near a map boundary', 'We can’t tell which side this location is on. Check City Light’s map or call (206) 684-3000.'],
};

async function check(item) {
  const id = ++revision;
  prepare();
  result.textContent = 'Checking City Light reports…';
  const area = await boundaries;
  if (revision !== id) return;
  let status = area ? coverage(item.point, area, item.accuracy) : 'unknown';
  let event, total;
  if (status === 'covered' || status === 'network') {
    const events = await reports;
    if (revision !== id) return;
    const activeEvents = Array.isArray(events) ? events.filter(e => !(Number(e?.startTime) > Date.now())) : null;
    total = activeEvents?.length;
    const match = await checkActiveReports(item, activeEvents, () => revision !== id);
    if (revision !== id) return;
    if (status === 'covered' || match.status === 'outage') ({ status, event } = match);
  }
  const box = document.createElement('div');
  box.className = 'status ' + status;
  const add = (tag, text) => {
    const element = document.createElement(tag);
    element.textContent = text;
    box.append(element);
    return element;
  };
  const [heading, description] = messages[status];
  add('h2', heading);
  add('p', description);
  if (event) {
    const details = [];
    if (event.cause) details.push(event.cause);
    if (Number.isFinite(event.numPeople)) details.push(event.numPeople.toLocaleString('en-US') + ' affected');
    if (Number(event.etrTime) > Date.now()) {
      const time = new Date(Number(event.etrTime));
      details.push('Estimated restoration ' + time.toLocaleDateString('en-US', {
        month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles',
      }) + ' at ' + clock.format(time));
    }
    if (details.length) add('p', details.join(' · '));
  }
  if (status === 'clear' && total > 1) add('small', 'Checked all ' + total + ' active reports.');
  if (['unknown', 'edge'].includes(status)) {
    const link = add('a', 'View City Light’s outage map ↗');
    link.href = 'https://www.seattle.gov/city-light/outages';
    link.target = '_blank';
    link.rel = 'noopener';
  }
  const checked = ['outage', 'clear'].includes(status);
  add('small', item.label + (checked ? ' · Checked ' + clock.format(fetchedAt) : ''));
  if (checked || status === 'unknown') {
    add('button', checked ? 'Check again' : 'Try again').onclick = () => {
      reports = null;
      if (!area) boundaries = null;
      check(item);
    };
  }
  result.replaceChildren(box);
}

for (const name of ['report', 'about']) {
  $(name).onclick = () => $(name + '-dialog').showModal();
}
