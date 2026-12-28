import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reverseGeocode, searchPlaces } from './server/geocode.js';
import { buildPlayableGraph } from './server/graphBuilder.js';
import { fetchOverpassArea, getCacheStats } from './server/overpass.js';
import {
  addLeaderboardScore,
  createCustomSponsor,
  getLeaderboard,
  listSponsoredPois,
  recordSponsorEvent,
} from './server/store.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.join(__dirname, 'dist');

const app = express();
app.use(express.json({ limit: '100kb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'mapmuncher',
    ...getCacheStats(),
    sponsoredCount: listSponsoredPois().length,
  });
});

app.get('/api/geocode', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) {
      return res.json({ results: [] });
    }
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : undefined;
    const lng = req.query.lng !== undefined ? Number(req.query.lng) : undefined;
    const results = await searchPlaces(q, lat, lng);
    return res.json({ results });
  } catch (err) {
    return res.status(502).json({
      error: err instanceof Error ? err.message : 'Erreur de recherche géographique.',
    });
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
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Coordonnées lat/lng invalides.' });
  }

  const sponsorDemo = req.query.sponsorDemo !== 'false';
  const requestedName = String(req.query.name || '').trim().slice(0, 60);

  try {
    const [zoneInfo, overpassStd] = await Promise.all([
      reverseGeocode(lat, lng),
      fetchOverpassArea(lat, lng, 360, false),
    ]);

    let usedRadius = 360;
    let cached = overpassStd.cached;
    let graph = buildPlayableGraph(overpassStd.data.elements, lat, lng, usedRadius, {
      sponsorDemo,
    });

    if (graph.edges.length < 16) {
      const overpassExp = await fetchOverpassArea(lat, lng, 520, true);
      const expandedGraph = buildPlayableGraph(overpassExp.data.elements, lat, lng, 520, {
        sponsorDemo,
      });
      if (expandedGraph.edges.length > graph.edges.length) {
        graph = expandedGraph;
        usedRadius = 520;
        cached = overpassStd.cached && overpassExp.cached;
      }
    }

    if (graph.edges.length < 4) {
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

    return res.json({
      zone,
      cached,
      graph,
      leaderboard: getLeaderboard(zone.zoneKey),
    });
  } catch (err) {
    return res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Impossible de charger les rues de ce quartier.',
    });
  }
});

app.get('/api/sponsored-pois', (_req, res) => {
  res.json({ sponsors: listSponsoredPois() });
});

app.post('/api/sponsored-pois', (req, res) => {
  try {
    const sponsor = createCustomSponsor(req.body);
    return res.status(201).json({ sponsor, sponsors: listSponsoredPois() });
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Sponsor invalide.',
    });
  }
});

app.post('/api/sponsored-pois/:id/event', (req, res) => {
  const updated = recordSponsorEvent(req.params.id, req.body?.type);
  if (!updated) {
    return res.status(404).json({ error: 'Sponsor introuvable.' });
  }
  return res.json({ sponsor: updated });
});

app.get('/api/leaderboard', (req, res) => {
  const zoneKey = String(req.query.zoneKey || '').trim();
  res.json({ entries: getLeaderboard(zoneKey) });
});

app.post('/api/leaderboard', (req, res) => {
  try {
    const result = addLeaderboardScore(req.body || {});
    return res.status(201).json(result);
  } catch (err) {
    return res.status(400).json({
      error: err instanceof Error ? err.message : 'Score refusé.',
    });
  }
});

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false }));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'Route API introuvable.' });
    }
    return res.sendFile(path.join(distDir, 'index.html'));
  });
}

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

app.listen(port, host, () => {
  console.log(`MapMuncher listening on http://localhost:${port}`);
});
