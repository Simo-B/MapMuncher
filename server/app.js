import { metric } from '@vercel/functions';
import express from 'express';
import { reverseGeocode, searchPlaces } from './geocode.js';
import { buildPlayableGraph } from './graphBuilder.js';
import { fetchOverpassArea, getCacheStats } from './overpass.js';
import {
  addLeaderboardScore,
  approveSponsorLead,
  createCustomSponsor,
  createSponsorLead,
  deleteSponsorLead,
  getActiveCustomSponsors,
  getLeaderboard,
  getSponsorLeadStats,
  getStorageMode,
  listSponsoredPois,
  listSponsorLeadsAdmin,
  recordSponsorEvent,
  verifyAdminKey,
} from './store.js';

const app = express();
app.use(express.json({ limit: '100kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Lightweight per-IP sliding window rate limiter
const rateBuckets = new Map();
function checkRateLimit(req, bucketName, maxRequests, windowMs) {
  const ip =
    String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
    req.socket?.remoteAddress ||
    'unknown';
  const key = `${bucketName}:${ip}`;
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = (rateBuckets.get(key) || []).filter((ts) => ts > cutoff);
  if (recent.length >= maxRequests) {
    return false;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  if (rateBuckets.size > 2000) {
    rateBuckets.delete(rateBuckets.keys().next().value);
  }
  return true;
}

function requireAdmin(req, res, next) {
  const provided = String(req.headers['x-admin-key'] || '');
  if (!verifyAdminKey(provided)) {
    return res.status(401).json({ error: 'Clé fondateur invalide ou manquante.' });
  }
  return next();
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'mapmuncher',
    storage: getStorageMode(),
    ...getCacheStats(),
  });
});

app.get('/api/geocode', async (req, res) => {
  const startedAt = performance.now();
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.json({ results: [] });
    }
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const results = await searchPlaces(q, lat, lng);
    metric('geocode.searched', 1, { outcome: 'success' });
    return res.json({ results });
  } catch (err) {
    metric('geocode.searched', 1, { outcome: 'error' });
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Erreur de recherche géographique.',
    });
  } finally {
    metric('geocode.duration_ms', performance.now() - startedAt);
  }
});

app.get('/api/reverse', async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Coordonnées lat/lng invalides.' });
  }
  try {
    const zone = await reverseGeocode(lat, lng);
    return res.json({ zone });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Impossible de nommer cette zone.',
    });
  }
});

app.get('/api/map', async (req, res) => {
  const startedAt = performance.now();
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Coordonnées lat/lng invalides.' });
  }

  const sponsorDemo = req.query.sponsorDemo !== 'false';
  const requestedName = String(req.query.name || '').trim().slice(0, 60);

  try {
    const [zoneInfo, overpassStd, customSponsors] = await Promise.all([
      reverseGeocode(lat, lng),
      fetchOverpassArea(lat, lng, 360, false),
      getActiveCustomSponsors(),
    ]);

    let usedRadius = 360;
    let cached = overpassStd.cached;
    let graph = buildPlayableGraph(overpassStd.data.elements, lat, lng, usedRadius, {
      sponsorDemo,
      customSponsors,
    });

    if (graph.edges.length < 16) {
      const overpassExp = await fetchOverpassArea(lat, lng, 520, true);
      const expandedGraph = buildPlayableGraph(overpassExp.data.elements, lat, lng, 520, {
        sponsorDemo,
        customSponsors,
      });
      if (expandedGraph.edges.length > graph.edges.length) {
        graph = expandedGraph;
        usedRadius = 520;
        cached = overpassStd.cached && overpassExp.cached;
      }
    }

    if (graph.edges.length < 4) {
      metric('map.loaded', 1, { outcome: 'empty', cached: String(cached) });
      return res.status(404).json({
        error:
          'Pas assez de rues jouables dans ce rayon. Essaie un centre-ville ou une avenue proche.',
      });
    }

    const zone = {
      ...zoneInfo,
      zoneName: requestedName || zoneInfo.zoneName,
      lat,
      lng,
      radius: usedRadius,
    };

    const leaderboard = await getLeaderboard(zone.zoneKey);
    metric('map.loaded', 1, { outcome: 'success', cached: String(cached) });

    return res.json({
      zone,
      cached,
      graph,
      leaderboard,
    });
  } catch (err) {
    metric('map.loaded', 1, { outcome: 'error', cached: 'false' });
    return res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les rues de ce quartier.',
    });
  } finally {
    metric('map.duration_ms', performance.now() - startedAt);
  }
});

app.get('/api/sponsored-pois', async (_req, res, next) => {
  try {
    const sponsors = await listSponsoredPois();
    return res.json({ sponsors });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/sponsored-pois', async (req, res) => {
  if (!checkRateLimit(req, 'sponsor_preview', 15, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Trop de tentatives. Réessaie dans quelques minutes.' });
  }
  try {
    const sponsor = await createCustomSponsor(req.body, {
      isPreview: true,
      plan: 'Aperçu Pionnier (Démo live)',
    });
    const sponsors = await listSponsoredPois();
    return res.status(201).json({ sponsor, sponsors });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Sponsor invalide.',
    });
  }
});

app.post('/api/sponsored-pois/:id/event', async (req, res, next) => {
  try {
    const updated = await recordSponsorEvent(req.params.id, req.body?.type);
    if (!updated) {
      return res.status(404).json({ error: 'Sponsor introuvable.' });
    }
    return res.json({ sponsor: updated });
  } catch (err) {
    return next(err);
  }
});

// Pioneer Waitlist Leads
app.get('/api/sponsor-leads/stats', async (req, res, next) => {
  try {
    const zoneKey = String(req.query.zoneKey || 'global').trim();
    const stats = await getSponsorLeadStats(zoneKey);
    return res.json(stats);
  } catch (err) {
    return next(err);
  }
});

app.post('/api/sponsor-leads', async (req, res) => {
  if (!checkRateLimit(req, 'sponsor_leads', 10, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Trop de demandes envoyées. Réessaie plus tard.' });
  }
  try {
    const result = await createSponsorLead(req.body || {});
    let previewSponsor = null;
    if (req.body?.activatePreview === true) {
      previewSponsor = await createCustomSponsor(req.body, {
        isPreview: true,
        plan: 'Aperçu Pionnier (Démo live)',
      });
    }
    metric('sponsor_lead.created', 1, { outcome: 'success' });
    return res.status(201).json({ ...result, previewSponsor });
  } catch (err) {
    metric('sponsor_lead.created', 1, { outcome: 'error' });
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Demande invalide.',
    });
  }
});

// Founder Admin API (protected by ADMIN_KEY)
app.get('/api/admin/leads', requireAdmin, async (_req, res, next) => {
  try {
    const leads = await listSponsorLeadsAdmin();
    return res.json({ leads });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/admin/leads/:id/approve', requireAdmin, async (req, res, next) => {
  try {
    const result = await approveSponsorLead(req.params.id);
    if (!result) {
      return res.status(404).json({ error: 'Demande introuvable.' });
    }
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

app.delete('/api/admin/leads/:id', requireAdmin, async (req, res, next) => {
  try {
    const deleted = await deleteSponsorLead(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Demande introuvable.' });
    }
    return res.json({ deleted: true });
  } catch (err) {
    return next(err);
  }
});

app.get('/api/leaderboard', async (req, res, next) => {
  try {
    const zoneKey = String(req.query.zoneKey || '').trim();
    const entries = await getLeaderboard(zoneKey);
    return res.json({ entries });
  } catch (err) {
    return next(err);
  }
});

app.post('/api/leaderboard', async (req, res) => {
  if (!checkRateLimit(req, 'leaderboard', 25, 10 * 60 * 1000)) {
    return res.status(429).json({ error: 'Trop de scores envoyés. Patiente un instant.' });
  }
  try {
    const result = await addLeaderboardScore(req.body || {});
    metric('leaderboard.submitted', 1, { outcome: 'success' });
    return res.status(201).json(result);
  } catch (err) {
    metric('leaderboard.submitted', 1, { outcome: 'error' });
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Score refusé.',
    });
  }
});

app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('API error:', err instanceof Error ? err.message : err);
  return res.status(500).json({ error: 'Erreur interne du serveur.' });
});

export default app;
