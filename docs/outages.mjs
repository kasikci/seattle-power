// Even-odd crossing handles disconnected regions and holes. The feed sometimes
// omits the closing vertex, so always start with the last point in each ring.
function locate([x, y], rings, radius) {
  if (!Array.isArray(rings) || !rings.length) return 'unknown';
  let inside = false;
  const dx = radius / 74000;
  const dy = radius / 111000;
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 3) return 'unknown';
    let prev = ring[ring.length - 1];
    if (!Array.isArray(prev)) return 'unknown';
    for (const vertex of ring) {
      if (!Array.isArray(vertex) || !Number.isFinite(vertex[0]) || !Number.isFinite(vertex[1])) {
        return 'unknown';
      }
      const ax = prev[0], ay = prev[1], bx = vertex[0], by = vertex[1];
      if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) {
        inside = !inside;
      }
      // Only calculate distance for segments within the location's error box.
      if (x + dx >= Math.min(ax, bx) && x - dx <= Math.max(ax, bx) &&
          y + dy >= Math.min(ay, by) && y - dy <= Math.max(ay, by)) {
        const u = (bx - ax) * 74000, v = (by - ay) * 111000;
        const a = (x - ax) * 74000, b = (y - ay) * 111000;
        const t = Math.max(0, Math.min(1, (a * u + b * v) / (u * u + v * v || 1)));
        if ((a - t*u) ** 2 + (b - t*v) ** 2 <= radius ** 2 + 1e-12) return 'edge';
      }
      prev = vertex;
    }
  }
  return inside ? 'inside' : 'outside';
}

export function coverage(point, area, accuracy = 0) {
  // Allow for rounding and the city's simplified boundary lines.
  const radius = accuracy + 6;
  const service = locate(point, area.service, radius);
  if (service !== 'inside') return service;
  if (!area.networks?.length) return 'unknown';
  for (const network of area.networks) {
    const location = locate(point, network, radius);
    if (location === 'inside') return 'network';
    if (location !== 'outside') return location;
  }
  return 'covered';
}

export function checkEvents(point, events, accuracy = 0) {
  if (!Array.isArray(events)) return { status: 'unknown' };
  let status = 'clear';
  const now = Date.now();
  for (const event of events) {
    if (Number(event?.startTime) > now) continue;
    const polygons = event?.polygons;
    const wkid = polygons?.spatialReference?.wkid;
    const location = wkid && wkid !== 4326 ? 'unknown' : locate(point, polygons?.rings, accuracy);
    if (location === 'inside' || (location === 'edge' && !accuracy)) {
      return { status: 'outage', event };
    }
    if (location === 'unknown' || location === 'edge') status = location;
  }
  return { status };
}

// During a storm the public feed may switch to points only. Prioritize two
// nearby pins and one potentially wider outage. Only polygons confirm a match.
export async function checkReports(point, events, accuracy, loadPolygon) {
  const match = checkEvents(point, events, accuracy);
  if (match.status !== 'unknown' || !Array.isArray(events)) return match;
  const pins = [];
  const known = [];
  for (const event of events) {
    if (!event?.polygons && Number.isSafeInteger(event?.id) &&
        Number.isFinite(event.longitude) && Number.isFinite(event.latitude)) {
      const distance = Math.hypot((event.longitude - point[0]) * 74000, (event.latitude - point[1]) * 111000);
      pins.push({ event, distance, weight: (distance + 100) / Math.sqrt(event.numPeople || 1) });
    } else {
      known.push(event);
    }
  }
  if (!pins.length) return match;
  pins.sort((a, b) => a.distance - b.distance);
  const selected = pins.slice(0, 2);
  if (pins.length > 2) selected.push(pins.slice(2).reduce((a, b) => a.weight < b.weight ? a : b));
  const fetched = await Promise.all(selected.map(async ({ event }) => ({
    ...event, polygons: await loadPolygon(event.id),
  })));
  const result = checkEvents(point, known.concat(fetched), accuracy);
  if (result.status === 'clear' && selected.length < pins.length) {
    return { status: 'partial', checked: known.length + fetched.length, total: events.length };
  }
  return result;
}
