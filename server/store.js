const LEADERBOARD_TTL_MS = 72 * 60 * 60 * 1000;
const MAX_LEADERBOARD_ENTRIES = 50;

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

// Self-serve custom Sponsored POIs created via POST /api/sponsored-pois
const customSponsors = [];

// Hyper-local 72h leaderboard: zoneKey -> Array<entry>
const leaderboards = new Map();

function sanitizeText(value, maxLen) {
  return String(value || '')
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, maxLen);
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

function toPublicSponsor(rule) {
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
    plan: rule.plan || 'Self-Serve 19 €/mois',
    poiId: rule.poiId || null,
    lat: rule.lat ?? null,
    lng: rule.lng ?? null,
    impressions: rule.impressions || 0,
    pickups: rule.pickups || 0,
  };
}

export function matchSponsoredPoi(poi, { sponsorDemo = true } = {}) {
  // 1. Custom self-serve sponsors take priority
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

  // 2. Day-1 showcase brand rules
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

export function getCustomSponsorsNear(lat, lng, radiusMeters) {
  return customSponsors
    .filter(
      (s) =>
        Number.isFinite(s.lat) &&
        Number.isFinite(s.lng) &&
        haversineMeters(lat, lng, s.lat, s.lng) <= radiusMeters,
    )
    .map(toPublicSponsor);
}

export function createCustomSponsor(payload) {
  const brandName = sanitizeText(payload?.brandName, 32);
  if (brandName.length < 2) {
    throw new Error('Le nom du commerce ou de la marque est requis (min. 2 caractères).');
  }

  const allowedColors = /^#[0-9a-fA-F]{6}$/;
  const color = allowedColors.test(payload?.color || '') ? payload.color : '#00D67D';

  const validTypes = new Set(['speed_fright', 'fright', 'combo']);
  const bonusType = validTypes.has(payload?.bonusType) ? payload.bonusType : 'speed_fright';

  const defaultLabels = {
    speed_fright: 'Super-Bonus Turbo x2',
    fright: 'Mode Chasseur Néon',
    combo: 'Super Combo x3',
  };

  const lat = Number(payload?.lat);
  const lng = Number(payload?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new Error('Coordonnées invalides pour ce lieu.');
  }

  const id = `sp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const entry = {
    id,
    brandName,
    color,
    bonusLabel: sanitizeText(payload?.bonusLabel, 38) || defaultLabels[bonusType],
    bonusType,
    promoText:
      sanitizeText(payload?.promoText, 90) ||
      `Offre locale ${brandName} · Démo activée sur la carte`,
    promoCode: sanitizeText(payload?.promoCode, 20).toUpperCase() || 'MUNCHLOCAL',
    points: bonusType === 'combo' ? 1200 : 1000,
    isDemo: false,
    plan: 'Self-Serve 19 €/mois (Démo live)',
    poiId: payload?.poiId ? sanitizeText(payload.poiId, 64) : null,
    matchName: payload?.matchName ? sanitizeText(payload.matchName, 40) : null,
    lat,
    lng,
    createdAt: Date.now(),
    impressions: 0,
    pickups: 0,
  };

  customSponsors.push(entry);
  if (customSponsors.length > 100) {
    customSponsors.shift();
  }
  return toPublicSponsor(entry);
}

export function listSponsoredPois() {
  return [
    ...customSponsors.slice().reverse().map(toPublicSponsor),
    ...demoSponsorRules.map(toPublicSponsor),
  ];
}

export function recordSponsorEvent(id, eventType) {
  const type = eventType === 'pickup' ? 'pickups' : eventType === 'impression' ? 'impressions' : null;
  if (!type) return null;

  const target =
    customSponsors.find((s) => s.id === id) ||
    demoSponsorRules.find((s) => s.id === id);
  if (!target) return null;

  target[type] = (target[type] || 0) + 1;
  return toPublicSponsor(target);
}

export function getLeaderboard(zoneKey) {
  const key = sanitizeText(zoneKey, 64) || 'global';
  const list = leaderboards.get(key) || [];
  const cutoff = Date.now() - LEADERBOARD_TTL_MS;
  const fresh = list
    .filter((entry) => entry.ts >= cutoff)
    .sort((a, b) => b.score - a.score || a.ts - b.ts);
  leaderboards.set(key, fresh);
  return fresh.slice(0, 10);
}

export function addLeaderboardScore({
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

  const key = sanitizeText(zoneKey, 64) || 'global';
  const cleanZone = sanitizeText(zoneName, 60) || 'Quartier';
  const cleanPct = Math.max(0, Math.min(100, Math.round(Number(percentEaten) || 0)));
  const cleanGhosts = Math.max(0, Math.min(500, Math.round(Number(ghostsEaten) || 0)));

  const current = getLeaderboard(key);
  const full = leaderboards.get(key) || current.slice();
  const entry = {
    id: `lb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    zoneKey: key,
    zoneName: cleanZone,
    nickname: cleanNick,
    score: numScore,
    percentEaten: cleanPct,
    ghostsEaten: cleanGhosts,
    ts: Date.now(),
  };

  full.push(entry);
  full.sort((a, b) => b.score - a.score || a.ts - b.ts);
  const trimmed = full.slice(0, MAX_LEADERBOARD_ENTRIES);
  leaderboards.set(key, trimmed);

  const rank = trimmed.findIndex((item) => item.id === entry.id) + 1;
  return {
    entry,
    rank,
    entries: trimmed.slice(0, 10),
  };
}
