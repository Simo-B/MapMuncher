import crypto from 'node:crypto';
import { del, get, list, put } from '@vercel/blob';

const LEADERBOARD_TTL_MS = 72 * 60 * 60 * 1000;
const MAX_LEADERBOARD_ENTRIES = 50;
const SPONSORS_CACHE_MS = 20 * 1000;
const LEADERBOARD_CACHE_MS = 15 * 1000;
const LEAD_STATS_CACHE_MS = 15 * 1000;

const demoSponsorRules = [
  {
    id: 'starbucks-demo',
    brandName: 'Starbucks',
    pattern: /starbucks/i,
    color: '#00D67D',
    bonusLabel: 'Super-Bonus Caféine x2',
    bonusType: 'speed_fright',
    promoText: '-15% sur ton Iced Latte · Code : MUNCHCAFE',
    promoCode: 'MUNCHCAFE',
    points: 1000,
    isDemo: true,
    plan: 'Enterprise Drive-to-Store (Démo)',
    impressions: 0,
    pickups: 0,
  },
  {
    id: 'mcdo-demo',
    brandName: "McDonald's",
    pattern: /mcdonald/i,
    color: '#FFC72C',
    bonusLabel: 'Boost Golden Fries',
    bonusType: 'fright',
    promoText: 'Menu Best Of · Code démo : GOLDENMUNCH',
    promoCode: 'GOLDENMUNCH',
    points: 900,
    isDemo: true,
    plan: 'Enterprise Drive-to-Store (Démo)',
    impressions: 0,
    pickups: 0,
  },
  {
    id: 'redbull-demo',
    brandName: 'Red Bull Spot',
    pattern: /carrefour|monoprix|franprix|7-eleven|lawson|familymart/i,
    color: '#FF2E63',
    bonusLabel: 'Ailes Turbo x2',
    bonusType: 'speed_fright',
    promoText: 'Énergie maximale 9s · Démo Sponsor',
    promoCode: 'WINGS2027',
    points: 850,
    isDemo: true,
    plan: 'Enterprise Drive-to-Store (Démo)',
    impressions: 0,
    pickups: 0,
  },
];

// In-memory fallback stores (used locally when BLOB_READ_WRITE_TOKEN is unset)
const memSponsors = [];
const memLeads = [];
const memLeaderboards = new Map();
const memRoi = new Map();

// Short-lived module caches for Vercel Function warm instances
let sponsorsCache = { data: null, ts: 0 };
const leaderboardCache = new Map();
const leadStatsCache = new Map();

function hasBlobStore() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export function getStorageMode() {
  return hasBlobStore() ? 'vercel-blob' : 'memory';
}

function sanitizeText(value, maxLen) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

function sanitizeKeySegment(value, maxLen = 48) {
  const clean = String(value || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen);
  return clean || 'global';
}

function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

async function writeJsonBlob(pathname, obj, { overwrite = false } = {}) {
  await put(pathname, JSON.stringify(obj), {
    access: 'private',
    addRandomSuffix: false,
    allowOverwrite: overwrite,
    contentType: 'application/json',
  });
}

async function readJsonBlob(pathname) {
  try {
    const result = await get(pathname, {
      access: 'private',
      useCache: false,
    });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return await new Response(result.stream).json();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (/not\s*found|404/i.test(msg)) return null;
    throw err;
  }
}

async function mapWithConcurrency(items, concurrency, fn) {
  const results = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const chunk = items.slice(i, i + concurrency);
    const chunkRes = await Promise.all(chunk.map(fn));
    results.push(...chunkRes);
  }
  return results;
}

async function listJsonBlobs(prefix, limit = 150) {
  const listed = await list({ prefix, limit });
  const records = await mapWithConcurrency(listed.blobs, 10, async (blob) => {
    const data = await readJsonBlob(blob.pathname);
    return data ? { pathname: blob.pathname, data } : null;
  });
  return records.filter(Boolean);
}

async function deleteBlobByPath(pathname) {
  await del(pathname);
}

function toPublicSponsor(rule, roi = null) {
  return {
    id: rule.id,
    brandName: rule.brandName,
    color: rule.color,
    bonusLabel: rule.bonusLabel,
    bonusType: rule.bonusType,
    promoText: rule.promoText,
    promoCode: rule.promoCode,
    points: rule.points,
    isDemo: Boolean(rule.isDemo),
    plan: rule.plan || 'Offre Pionnier · 1er mois offert',
    poiId: rule.poiId || null,
    matchName: rule.matchName || null,
    lat: rule.lat ?? null,
    lng: rule.lng ?? null,
    impressions: roi?.impressions ?? rule.impressions ?? 0,
    pickups: roi?.pickups ?? rule.pickups ?? 0,
  };
}

function normalizeBonusInput(payload) {
  const allowedColors = /^#[0-9a-fA-F]{6}$/;
  const color = allowedColors.test(payload?.color || '') ? payload.color : '#00D67D';
  const validTypes = new Set(['speed_fright', 'fright', 'combo']);
  const bonusType = validTypes.has(payload?.bonusType) ? payload.bonusType : 'speed_fright';
  const defaultLabels = {
    speed_fright: 'Super-Bonus Turbo x2',
    fright: 'Mode Chasseur Néon',
    combo: 'Super Combo x3',
  };
  const brandName = sanitizeText(payload?.brandName, 36);
  return {
    brandName,
    color,
    bonusType,
    bonusLabel: sanitizeText(payload?.bonusLabel, 38) || defaultLabels[bonusType],
    promoText:
      sanitizeText(payload?.promoText, 90) ||
      `Offre locale ${brandName} · Pionnier MapMuncher`,
    promoCode: sanitizeText(payload?.promoCode, 20).toUpperCase() || 'MUNCHLOCAL',
    points: bonusType === 'combo' ? 1200 : 1000,
  };
}

// Pure synchronous matcher called by server/graphBuilder.js
export function matchSponsoredPoi(poi, { sponsorDemo = true, customSponsors = [] } = {}) {
  for (let i = customSponsors.length - 1; i >= 0; i -= 1) {
    const s = customSponsors[i];
    if (s.poiId && poi.id && s.poiId === poi.id) {
      return toPublicSponsor(s);
    }
    if (
      Number.isFinite(s.lat) &&
      Number.isFinite(s.lng) &&
      Number.isFinite(poi.lat) &&
      Number.isFinite(poi.lng) &&
      haversineMeters(s.lat, s.lng, poi.lat, poi.lng) <= 120
    ) {
      return toPublicSponsor(s);
    }
    if (
      s.matchName &&
      poi.name &&
      poi.name.toLowerCase().includes(s.matchName.toLowerCase())
    ) {
      return toPublicSponsor(s);
    }
  }

  if (sponsorDemo) {
    const haystack = `${poi.brand || ''} ${poi.name || ''}`.trim();
    if (haystack) {
      for (const rule of demoSponsorRules) {
        if (rule.pattern.test(haystack)) {
          return toPublicSponsor(rule);
        }
      }
    }
  }

  return null;
}

export function getCustomSponsorsNear(customSponsors, lat, lng, radiusMeters) {
  return customSponsors
    .filter(
      (s) =>
        Number.isFinite(s.lat) &&
        Number.isFinite(s.lng) &&
        haversineMeters(lat, lng, s.lat, s.lng) <= radiusMeters,
    )
    .map((s) => toPublicSponsor(s));
}

async function readRoiMap() {
  if (!hasBlobStore()) {
    return memRoi;
  }
  const rows = await listJsonBlobs('roi/', 200);
  const map = new Map();
  for (const row of rows) {
    if (row.data?.id) map.set(row.data.id, row.data);
  }
  return map;
}

export async function getActiveCustomSponsors() {
  const now = Date.now();
  if (sponsorsCache.data && now - sponsorsCache.ts < SPONSORS_CACHE_MS) {
    return sponsorsCache.data;
  }

  let items;
  if (!hasBlobStore()) {
    items = memSponsors
      .filter((s) => s.active !== false)
      .map((s) => toPublicSponsor(s, memRoi.get(s.id)));
  } else {
    const [rows, roiMap] = await Promise.all([
      listJsonBlobs('sponsors/', 150),
      readRoiMap(),
    ]);
    items = rows
      .map((r) => r.data)
      .filter((s) => s && s.active !== false)
      .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
      .map((s) => toPublicSponsor(s, roiMap.get(s.id)));
  }

  sponsorsCache = { data: items, ts: now };
  return items;
}

export async function listSponsoredPois() {
  const [customs, roiMap] = await Promise.all([
    getActiveCustomSponsors(),
    readRoiMap(),
  ]);
  const demos = demoSponsorRules.map((rule) => toPublicSponsor(rule, roiMap.get(rule.id)));
  return [...customs.slice().reverse(), ...demos];
}

export async function createCustomSponsor(payload, options = {}) {
  const normalized = normalizeBonusInput(payload);
  if (normalized.brandName.length < 2) {
    throw new Error('Le nom du commerce ou de la marque est requis (min. 2 caractères).');
  }

  const lat = Number(payload?.lat);
  const lng = Number(payload?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Coordonnées invalides pour ce lieu.');
  }

  const id = `sp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const entry = {
    id,
    ...normalized,
    isDemo: Boolean(options.isPreview),
    active: true,
    plan: options.plan || 'Aperçu Pionnier (Démo live)',
    poiId: payload?.poiId ? sanitizeText(payload.poiId, 64) : null,
    matchName: payload?.matchName ? sanitizeText(payload.matchName, 40) : null,
    zoneKey: sanitizeKeySegment(payload?.zoneKey || 'global'),
    lat,
    lng,
    createdAt: Date.now(),
    impressions: 0,
    pickups: 0,
  };

  if (hasBlobStore()) {
    await writeJsonBlob(`sponsors/${id}.json`, entry, { overwrite: true });
  } else {
    memSponsors.push(entry);
    if (memSponsors.length > 100) memSponsors.shift();
  }

  sponsorsCache = { data: null, ts: 0 };
  return toPublicSponsor(entry);
}

export async function recordSponsorEvent(id, eventType) {
  const cleanId = sanitizeKeySegment(id, 64);
  const field =
    eventType === 'pickup' ? 'pickups' : eventType === 'impression' ? 'impressions' : null;
  if (!cleanId || !field) return null;

  if (!hasBlobStore()) {
    const existing = memRoi.get(cleanId) || { id: cleanId, impressions: 0, pickups: 0 };
    existing[field] = (existing[field] || 0) + 1;
    memRoi.set(cleanId, existing);
    const sp =
      memSponsors.find((s) => s.id === cleanId) ||
      demoSponsorRules.find((s) => s.id === cleanId);
    if (!sp) return existing;
    return toPublicSponsor(sp, existing);
  }

  const pathname = `roi/${cleanId}.json`;
  const current = (await readJsonBlob(pathname)) || {
    id: cleanId,
    impressions: 0,
    pickups: 0,
  };
  current[field] = (current[field] || 0) + 1;
  current.updatedAt = Date.now();
  await writeJsonBlob(pathname, current, { overwrite: true });
  sponsorsCache = { data: null, ts: 0 };
  return current;
}

// =====================================
// Pioneer Waitlist Leads (Private Blob)
// =====================================

export async function getSponsorLeadStats(zoneKey) {
  const safeZone = sanitizeKeySegment(zoneKey || 'global');
  const now = Date.now();
  const cached = leadStatsCache.get(safeZone);
  if (cached && now - cached.ts < LEAD_STATS_CACHE_MS) {
    return cached.data;
  }

  let totalWaitlist = 0;
  let zoneWaitlist = 0;
  if (!hasBlobStore()) {
    totalWaitlist = memLeads.length;
    zoneWaitlist = memLeads.filter((l) => l.zoneKey === safeZone).length;
  } else {
    const listed = await list({ prefix: 'leads/', limit: 500 });
    totalWaitlist = listed.blobs.length;
    const zonePrefix = `leads/${safeZone}/`;
    zoneWaitlist = listed.blobs.filter((b) => b.pathname.startsWith(zonePrefix)).length;
  }

  const data = { totalWaitlist, zoneWaitlist };
  leadStatsCache.set(safeZone, { data, ts: now });
  return data;
}

export async function createSponsorLead(payload) {
  // Honeypot anti-spam check
  if (String(payload?.website || '').trim().length > 0) {
    throw new Error('Requête refusée.');
  }

  const normalized = normalizeBonusInput(payload);
  if (normalized.brandName.length < 2) {
    throw new Error('Le nom du commerce ou de la marque est requis (min. 2 caractères).');
  }

  const contact = sanitizeText(payload?.contact, 120);
  if (contact.length < 3) {
    throw new Error('Ajoute un email, un @Instagram ou un téléphone pour être recontacté.');
  }

  const lat = Number(payload?.lat);
  const lng = Number(payload?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Coordonnées invalides pour ce lieu.');
  }

  const zoneKey = sanitizeKeySegment(payload?.zoneKey || `g_${lat.toFixed(2)}_${lng.toFixed(2)}`);
  const zoneName = sanitizeText(payload?.zoneName, 60) || 'Quartier';
  const city = sanitizeText(payload?.city, 60) || '';
  const createdAt = Date.now();
  const id = `ld_${createdAt.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const pathname = `leads/${zoneKey}/${createdAt}_${id}.json`;

  const lead = {
    id,
    pathname,
    ...normalized,
    contact,
    zoneKey,
    zoneName,
    city,
    lat,
    lng,
    poiId: payload?.poiId ? sanitizeText(payload.poiId, 64) : null,
    matchName: payload?.matchName ? sanitizeText(payload.matchName, 40) : null,
    status: 'waitlist',
    sponsorId: null,
    createdAt,
  };

  if (hasBlobStore()) {
    await writeJsonBlob(pathname, lead, { overwrite: false });
  } else {
    memLeads.push(lead);
  }

  leadStatsCache.clear();
  const stats = await getSponsorLeadStats(zoneKey);

  return {
    lead: {
      id: lead.id,
      brandName: lead.brandName,
      zoneName: lead.zoneName,
      status: lead.status,
      createdAt: lead.createdAt,
    },
    ...stats,
  };
}

export async function listSponsorLeadsAdmin() {
  let leads;
  if (!hasBlobStore()) {
    leads = memLeads.slice();
  } else {
    const rows = await listJsonBlobs('leads/', 200);
    leads = rows.map((r) => ({ ...r.data, pathname: r.pathname }));
  }
  return leads
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
    .map((l) => ({
      id: l.id,
      brandName: l.brandName,
      contact: l.contact,
      zoneKey: l.zoneKey,
      zoneName: l.zoneName,
      city: l.city || '',
      lat: l.lat,
      lng: l.lng,
      poiId: l.poiId || null,
      matchName: l.matchName || null,
      color: l.color,
      bonusType: l.bonusType,
      bonusLabel: l.bonusLabel,
      promoText: l.promoText,
      promoCode: l.promoCode,
      status: l.status || 'waitlist',
      sponsorId: l.sponsorId || null,
      createdAt: l.createdAt,
    }));
}

async function findLeadRecord(leadId) {
  const cleanId = sanitizeText(leadId, 64);
  if (!cleanId) return null;

  if (!hasBlobStore()) {
    const found = memLeads.find((l) => l.id === cleanId);
    return found ? { pathname: found.pathname, data: found } : null;
  }

  const listed = await list({ prefix: 'leads/', limit: 500 });
  const match = listed.blobs.find((b) => b.pathname.endsWith(`_${cleanId}.json`));
  if (!match) return null;
  const data = await readJsonBlob(match.pathname);
  return data ? { pathname: match.pathname, data } : null;
}

export async function approveSponsorLead(leadId) {
  const found = await findLeadRecord(leadId);
  if (!found) return null;

  const lead = found.data;
  const sponsor = await createCustomSponsor(
    {
      brandName: lead.brandName,
      color: lead.color,
      bonusType: lead.bonusType,
      bonusLabel: lead.bonusLabel,
      promoText: lead.promoText,
      promoCode: lead.promoCode,
      lat: lead.lat,
      lng: lead.lng,
      poiId: lead.poiId,
      matchName: lead.matchName || lead.brandName,
      zoneKey: lead.zoneKey,
    },
    { isPreview: false, plan: 'Offre Pionnier · 1er mois offert' },
  );

  lead.status = 'approved';
  lead.sponsorId = sponsor.id;

  if (hasBlobStore()) {
    await writeJsonBlob(found.pathname, lead, { overwrite: true });
  }
  leadStatsCache.clear();
  return { lead, sponsor };
}

export async function deleteSponsorLead(leadId) {
  const found = await findLeadRecord(leadId);
  if (!found) return false;

  if (hasBlobStore()) {
    await deleteBlobByPath(found.pathname);
  } else {
    const idx = memLeads.findIndex((l) => l.id === found.data.id);
    if (idx >= 0) memLeads.splice(idx, 1);
  }
  leadStatsCache.clear();
  return true;
}

// =====================================
// Hyper-local 72h Leaderboard
// =====================================

export async function getLeaderboard(zoneKey) {
  const key = sanitizeKeySegment(zoneKey || 'global', 64);
  const now = Date.now();
  const cached = leaderboardCache.get(key);
  if (cached && now - cached.ts < LEADERBOARD_CACHE_MS) {
    return cached.entries;
  }

  const cutoff = now - LEADERBOARD_TTL_MS;
  let all;
  if (!hasBlobStore()) {
    all = (memLeaderboards.get(key) || []).filter((e) => e.ts >= cutoff);
    memLeaderboards.set(key, all);
  } else {
    const rows = await listJsonBlobs(`leaderboard/${key}/`, 100);
    all = rows.map((r) => r.data).filter((e) => e && e.ts >= cutoff);
  }

  all.sort((a, b) => b.score - a.score || a.ts - b.ts);
  const top = all.slice(0, 10);
  leaderboardCache.set(key, { entries: top, ts: now });
  return top;
}

export async function addLeaderboardScore({
  zoneKey,
  zoneName,
  nickname,
  score,
  percentEaten,
  ghostsEaten,
}) {
  const cleanNick = sanitizeText(nickname, 16);
  if (cleanNick.length < 2) {
    throw new Error('Pseudo trop court (2 à 16 caractères).');
  }
  const numScore = Math.round(Number(score));
  if (!Number.isFinite(numScore) || numScore <= 0 || numScore > 250000) {
    throw new Error('Score invalide.');
  }

  const key = sanitizeKeySegment(zoneKey || 'global', 64);
  const cleanZone = sanitizeText(zoneName, 60) || 'Quartier';
  const cleanPct = Math.max(0, Math.min(100, Math.round(Number(percentEaten) || 0)));
  const cleanGhosts = Math.max(0, Math.min(500, Math.round(Number(ghostsEaten) || 0)));
  const ts = Date.now();
  const id = `lb_${ts.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

  const entry = {
    id,
    zoneKey: key,
    zoneName: cleanZone,
    nickname: cleanNick,
    score: numScore,
    percentEaten: cleanPct,
    ghostsEaten: cleanGhosts,
    ts,
  };

  if (hasBlobStore()) {
    await writeJsonBlob(`leaderboard/${key}/${ts}_${id}.json`, entry, { overwrite: false });
  } else {
    const full = (memLeaderboards.get(key) || []).slice();
    full.push(entry);
    full.sort((a, b) => b.score - a.score || a.ts - b.ts);
    memLeaderboards.set(key, full.slice(0, MAX_LEADERBOARD_ENTRIES));
  }

  leaderboardCache.delete(key);
  const entries = await getLeaderboard(key);
  const rank = entries.findIndex((item) => item.id === entry.id) + 1;
  return {
    entry,
    rank: rank > 0 ? rank : entries.length + 1,
    entries,
  };
}

// =====================================
// Founder Admin Key verification
// =====================================

export function verifyAdminKey(providedKey) {
  const expected = process.env.ADMIN_KEY;
  if (!expected || typeof providedKey !== 'string' || !providedKey) {
    return false;
  }
  const a = Buffer.from(providedKey);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
