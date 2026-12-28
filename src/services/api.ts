import type {
  GeocodeResult,
  LeaderboardEntry,
  MapPayload,
  SponsoredMeta,
} from '../types';

async function readJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) {
    throw new Error(data?.error || `Erreur serveur (${res.status})`);
  }
  if (!data) {
    throw new Error('Réponse invalide du serveur.');
  }
  return data;
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const params = new URLSearchParams({ q: query });
  const res = await fetch(`/api/geocode?${params.toString()}`, { signal });
  const data = await readJsonOrThrow<{ results: GeocodeResult[] }>(res);
  return data.results;
}

export async function fetchNeighborhoodMap(params: {
  lat: number;
  lng: number;
  name?: string;
  sponsorDemo: boolean;
  signal?: AbortSignal;
}): Promise<MapPayload> {
  const query = new URLSearchParams({
    lat: String(params.lat),
    lng: String(params.lng),
    sponsorDemo: params.sponsorDemo ? 'true' : 'false',
  });
  if (params.name) {
    query.set('name', params.name);
  }
  const res = await fetch(`/api/map?${query.toString()}`, { signal: params.signal });
  return readJsonOrThrow<MapPayload>(res);
}

export async function fetchSponsoredPois(): Promise<SponsoredMeta[]> {
  const res = await fetch('/api/sponsored-pois');
  const data = await readJsonOrThrow<{ sponsors: SponsoredMeta[] }>(res);
  return data.sponsors;
}

export async function createSponsoredPoi(payload: {
  brandName: string;
  color: string;
  bonusLabel: string;
  bonusType: 'speed_fright' | 'fright' | 'combo';
  promoText: string;
  promoCode: string;
  lat: number;
  lng: number;
  poiId?: string | null;
  matchName?: string | null;
}): Promise<{ sponsor: SponsoredMeta; sponsors: SponsoredMeta[] }> {
  const res = await fetch('/api/sponsored-pois', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow<{ sponsor: SponsoredMeta; sponsors: SponsoredMeta[] }>(res);
}

export function trackSponsorEvent(id: string, type: 'impression' | 'pickup'): void {
  fetch(`/api/sponsored-pois/${encodeURIComponent(id)}/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type }),
    keepalive: true,
  }).catch(() => {
    // Non-blocking ROI counter ping
  });
}

export async function submitLeaderboardScore(payload: {
  zoneKey: string;
  zoneName: string;
  nickname: string;
  score: number;
  percentEaten: number;
  ghostsEaten: number;
}): Promise<{ entry: LeaderboardEntry; rank: number; entries: LeaderboardEntry[] }> {
  const res = await fetch('/api/leaderboard', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res);
}
