const abbreviations = {
  STREET: 'ST', AVENUE: 'AVE', PLACE: 'PL', BOULEVARD: 'BLVD', ROAD: 'RD',
  DRIVE: 'DR', COURT: 'CT', LANE: 'LN', PARKWAY: 'PKWY', HIGHWAY: 'HWY',
  TERRACE: 'TER', NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W',
  NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW',
  WASHINGTON: 'WA',
};

function normalize(text) {
  return text.toUpperCase().replace(/\./g, '').replace(/,/g, ' ')
    .replace(/\b(APT|UNIT|SUITE|STE|APARTMENT)\b\s*#?\s*[\w-]+|#\s*[\w-]+/g, '')
    .replace(/(\d{5})-\d{4}$/, '$1').trim().replace(/\s+/g, ' ')
    .replace(/\b[A-Z]+\b/g, word => abbreviations[word] ?? word);
}

export function houseNumber(input) {
  const match = input.match(/^\s*(\d{1,6})(?=\s|[a-z])/i);
  return match ? Number(match[1]) : null;
}

function titleCase(street) {
  return street.replace(/[A-Z]+/g, word => /^(N|NE|NW|S|SE|SW|E|W)$/.test(word)
    ? word : word[0] + word.slice(1).toLowerCase()).replace(/(\d)(St|Nd|Rd|Th)\b/g, s => s.toLowerCase());
}

export function candidates(text, number) {
  const addresses = [];
  for (const row of text.split('\n')) {
    if (parseInt(row, 10) !== number) continue;
    const [street, city, alias, zip, north, west] = row.split('\t');
    const point = [(-122000000 - Number(west)) / 1e6, (47000000 + Number(north)) / 1e6];
    if (!point.every(Number.isFinite)) throw Error('Invalid address point');
    const label = titleCase(street) + ', ' + (city ? city + ', ' : '') + ('WA ' + zip).trim();
    addresses.push({ label, point, street: normalize(street), city: normalize(city), alias: normalize(alias), zip });
  }
  return addresses;
}

export function matches(addresses, input) {
  const query = normalize(input);
  const results = [];
  for (const address of addresses) {
    const { street, city, alias, zip } = address;
    let exact = query === street;
    if (!exact && !street.startsWith(query)) {
      if (!query.startsWith(street + ' ')) continue;
      const suffix = query.slice(street.length + 1);
      const endings = [city, alias, ''].flatMap(place =>
        [place, place + ' WA'].flatMap(part => [part.trim(), (part + ' ' + zip).trim()]));
      if (!endings.some(s => s.startsWith(suffix))) continue;
      exact = endings.includes(suffix);
    }
    results.push({ ...address, exact });
  }
  return results.sort((a, b) => Number(b.exact) - Number(a.exact));
}
