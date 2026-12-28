import type {
  GeocodeResult,
  LeaderboardEntry,
  MapPayload,
  SponsoredMeta,
  SponsorLeadRecord,
  SponsorLeadStats,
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

export async function fetchSponsorLeadStats(zoneKey?: string): Promise<SponsorLeadStats> {
  const params = new URLSearchParams({ zoneKey: zoneKey || 'global' });
  const res = await fetch(`/api/sponsor-leads/stats?${params.toString()}`);
  return readJsonOrThrow<SponsorLeadStats>(res);
}

export async function submitSponsorLead(payload: {
  brandName: string;
  contact: string;
  zoneName: string;
  zoneKey: string;
  city: string;
  color: string;
  bonusLabel: string;
  bonusType: 'speed_fright' | 'fright' | 'combo';
  promoText: string;
  promoCode: string;
  lat: number;
  lng: number;
  poiId?: string | null;
  matchName?: string | null;
  activatePreview: boolean;
  website?: string;
}): Promise<{
  lead: { id: string; brandName: string; zoneName: string; status: string; createdAt: number };
  totalWaitlist: number;
  zoneWaitlist: number;
  previewSponsor: SponsoredMeta | null;
}> {
  const res = await fetch('/api/sponsor-leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return readJsonOrThrow(res);
}

export async function fetchAdminLeads(adminKey: string): Promise<SponsorLeadRecord[]> {
  const res = await fetch('/api/admin/leads', {
    headers: { 'X-Admin-Key': adminKey },
  });
  const data = await readJsonOrThrow<{ leads: SponsorLeadRecord[] }>(res);
  return data.leads;
}

export async function approveAdminLead(
  adminKey: string,
  leadId: string,
): Promise<{ lead: SponsorLeadRecord; sponsor: SponsoredMeta }> {
  const res = await fetch(`/api/admin/leads/${encodeURIComponent(leadId)}/approve`, {
    method: 'POST',
    headers: { 'X-Admin-Key': adminKey },
  });
  return readJsonOrThrow(res);
}

export async function deleteAdminLead(adminKey: string, leadId: string): Promise<void> {
  const res = await fetch(`/api/admin/leads/${encodeURIComponent(leadId)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Key': adminKey },
  });
  await readJsonOrThrow<{ deleted: boolean }>(res);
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
