const USER_AGENT = 'MapMuncher/1.0 (Web Arcade OSM game)';
const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const cache = new Map();

function getCache(key) {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.value;
}

function setCache(key, value) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { value, ts: Date.now() });
}

async function fetchJsonWithTimeout(url, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function formatPhotonLabel(props) {
  const primary = props.name || props.street || props.district || props.city || '';
  const secondaryParts = [];
  if (props.street && props.street !== primary) secondaryParts.push(props.street);
  if (props.district && props.district !== primary) secondaryParts.push(props.district);
  if (props.city && props.city !== primary) secondaryParts.push(props.city);
  if (props.postcode && !secondaryParts.some((p) => p.includes(props.postcode))) {
    secondaryParts.push(props.postcode);
  }
  if (props.country && props.country !== primary) secondaryParts.push(props.country);

  const label = primary || secondaryParts.shift() || 'Zone';
  return {
    name: label,
    subtitle: secondaryParts.slice(0, 3).join(' · '),
    city: props.city || props.county || props.state || '',
    postcode: props.postcode || '',
    country: props.country || '',
  };
}

export function buildZoneKey(lat, lng, postcode, city, district) {
  if (postcode) {
    const slug = `${postcode}_${city || district || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    if (slug.length >= 3) return `z_${slug.slice(0, 42)}`;
  }
  return `g_${lat.toFixed(2)}_${lng.toFixed(2)}`;
}

export async function searchPlaces(rawQuery, biasLat, biasLng) {
  const query = String(rawQuery || '').trim();
  if (query.length < 2) return [];

  const hasBias = Number.isFinite(biasLat) && Number.isFinite(biasLng);
  const cacheKey = `search:${query.toLowerCase()}:${hasBias ? `${biasLat.toFixed(2)},${biasLng.toFixed(2)}` : 'none'}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  let results = [];
  try {
    const params = new URLSearchParams({
      q: query,
      limit: '6',
      lang: 'fr',
    });
    if (hasBias) {
      params.set('lat', String(biasLat));
      params.set('lon', String(biasLng));
    }
    const data = await fetchJsonWithTimeout(`https://photon.komoot.io/api/?${params.toString()}`);
    if (Array.isArray(data?.features)) {
      results = data.features
        .filter((f) => Array.isArray(f?.geometry?.coordinates) && f.geometry.coordinates.length >= 2)
        .map((f) => {
          const [lng, lat] = f.geometry.coordinates;
          const formatted = formatPhotonLabel(f.properties || {});
          return {
            ...formatted,
            lat: Number(lat),
            lng: Number(lng),
            zoneKey: buildZoneKey(
              Number(lat),
              Number(lng),
              formatted.postcode,
              formatted.city,
              f.properties?.district,
            ),
          };
        });
    }
  } catch {
    // Fallback to Nominatim below
  }

  if (results.length === 0) {
    try {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        addressdetails: '1',
        limit: '6',
        'accept-language': 'fr',
      });
      const data = await fetchJsonWithTimeout(
        `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      );
      if (Array.isArray(data)) {
        results = data.map((item) => {
          const addr = item.address || {};
          const lat = Number(item.lat);
          const lng = Number(item.lon);
          const city = addr.city || addr.town || addr.village || addr.municipality || '';
          const district = addr.suburb || addr.neighbourhood || addr.quarter || '';
          const name = item.name || district || addr.road || city || 'Zone';
          const subtitle = [district !== name ? district : '', city !== name ? city : '', addr.postcode || '', addr.country || '']
            .filter(Boolean)
            .slice(0, 3)
            .join(' · ');
          return {
            name,
            subtitle,
            city,
            postcode: addr.postcode || '',
            country: addr.country || '',
            lat,
            lng,
            zoneKey: buildZoneKey(lat, lng, addr.postcode, city, district),
          };
        });
      }
    } catch {
      // Return empty results cleanly
    }
  }

  setCache(cacheKey, results);
  return results;
}

export async function reverseGeocode(lat, lng) {
  const cacheKey = `rev:${lat.toFixed(3)}:${lng.toFixed(3)}`;
  const cached = getCache(cacheKey);
  if (cached) return cached;

  let zone = null;
  try {
    const data = await fetchJsonWithTimeout(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&lang=fr`,
    );
    const props = data?.features?.[0]?.properties;
    if (props) {
      const city = props.city || props.county || props.state || '';
      const district = props.district || props.locality || '';
      const zoneName =
        district || props.name || props.street || city || 'Ton Quartier';
      const postcode = props.postcode || '';
      zone = {
        zoneName,
        city,
        postcode,
        country: props.country || '',
        zoneKey: buildZoneKey(lat, lng, postcode, city, district),
      };
    }
  } catch {
    // Fallback to Nominatim below
  }

  if (!zone) {
    try {
      const data = await fetchJsonWithTimeout(
        `https://nominatim.openstreetmap.org/reverse?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}&format=jsonv2&addressdetails=1&accept-language=fr`,
      );
      const addr = data?.address || {};
      const city = addr.city || addr.town || addr.village || addr.municipality || '';
      const district = addr.neighbourhood || addr.quarter || addr.suburb || addr.city_district || '';
      const zoneName = district || addr.road || city || 'Ton Quartier';
      const postcode = addr.postcode || '';
      zone = {
        zoneName,
        city,
        postcode,
        country: addr.country || '',
        zoneKey: buildZoneKey(lat, lng, postcode, city, district),
      };
    } catch {
      // Final minimal neutral label
    }
  }

  const finalZone = zone || {
    zoneName: `Quartier ${lat.toFixed(3)}, ${lng.toFixed(3)}`,
    city: '',
    postcode: '',
    country: '',
    zoneKey: buildZoneKey(lat, lng),
  };

  setCache(cacheKey, finalZone);
  return finalZone;
}
