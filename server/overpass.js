const OVERPASS_MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const USER_AGENT = 'MapMuncher/1.0 (Web Arcade OSM game)';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const MAX_CACHE_ZONES = 250;

const osmCache = new Map();
const inflightRequests = new Map();

function buildQuery(lat, lng, radius, expanded = false) {
  const highwayRegex = expanded
    ? '^(primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|primary_link|secondary_link|tertiary_link|service|track|path|footway|cycleway)$'
    : '^(primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|primary_link|secondary_link|tertiary_link)$';

  return `[out:json][timeout:18];
(
  way["highway"~"${highwayRegex}"]["area"!="yes"](around:${radius},${lat},${lng});
  node["amenity"~"^(cafe|restaurant|bakery|fast_food|bar|pub|cinema|theatre|pharmacy|ice_cream)$"](around:${radius},${lat},${lng});
  node["shop"~"^(bakery|coffee|pastry|supermarket|convenience|books|chocolate)$"](around:${radius},${lat},${lng});
  node["railway"="subway_entrance"](around:${radius},${lat},${lng});
  node["leisure"="park"]["name"](around:${radius},${lat},${lng});
);
(._;>;);
out body;`;
}

function getFromCache(key) {
  const entry = osmCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > CACHE_TTL_MS) {
    osmCache.delete(key);
    return null;
  }
  osmCache.delete(key);
  osmCache.set(key, entry);
  return entry.data;
}

function saveToCache(key, data) {
  if (osmCache.size >= MAX_CACHE_ZONES) {
    const oldest = osmCache.keys().next().value;
    if (oldest !== undefined) osmCache.delete(oldest);
  }
  osmCache.set(key, { data, ts: Date.now() });
}

async function queryMirror(url, query, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = new URLSearchParams({ data: query }).toString();
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      body,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} from ${url}`);
    }
    const text = await res.text();
    const trimmed = text.trim();
    if (!trimmed.startsWith('{')) {
      throw new Error(`Non-JSON response from ${url}`);
    }
    const data = JSON.parse(trimmed);
    if (!Array.isArray(data?.elements)) {
      throw new Error(`Invalid Overpass payload from ${url}`);
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

export function getGridCacheKey(lat, lng, radius, expanded = false) {
  return `${lat.toFixed(3)}_${lng.toFixed(3)}_${radius}_${expanded ? 'exp' : 'std'}`;
}

export async function fetchOverpassArea(lat, lng, radius = 360, expanded = false) {
  const key = getGridCacheKey(lat, lng, radius, expanded);
  const cached = getFromCache(key);
  if (cached) {
    return { data: cached, cached: true, cacheKey: key };
  }

  if (inflightRequests.has(key)) {
    const data = await inflightRequests.get(key);
    return { data, cached: true, cacheKey: key };
  }

  const promise = (async () => {
    const query = buildQuery(lat, lng, radius, expanded);
    const errors = [];
    for (const mirror of OVERPASS_MIRRORS) {
      try {
        const data = await queryMirror(mirror, query);
        saveToCache(key, data);
        return data;
      } catch (err) {
        errors.push(`${mirror}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    throw new Error(`Aucun serveur cartographique disponible (${errors.join(' | ')})`);
  })();

  inflightRequests.set(key, promise);
  try {
    const data = await promise;
    return { data, cached: false, cacheKey: key };
  } finally {
    inflightRequests.delete(key);
  }
}

export function getCacheStats() {
  return { cachedZones: osmCache.size, inflight: inflightRequests.size };
}
