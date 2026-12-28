import { getCustomSponsorsNear, matchSponsoredPoi } from './store.js';

const PORTAL_COLORS = ['#00E5FF', '#C77DFF'];
const SNAP_CELL_METERS = 8;

function project(lat, lng, centerLat, centerLng) {
  const metersPerDegLat = 111320;
  const metersPerDegLng = 111320 * Math.cos((centerLat * Math.PI) / 180);
  return {
    x: (lng - centerLng) * metersPerDegLng,
    y: -(lat - centerLat) * metersPerDegLat,
  };
}

function dist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function polylineLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i += 1) {
    len += dist(points[i - 1], points[i]);
  }
  return len;
}

function normalizeAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function nearestPointOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { x: a.x, y: a.y, t: 0, distance: dist(p, a) };
  }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  const proj = { x: a.x + dx * t, y: a.y + dy * t };
  return { ...proj, t, distance: dist(p, proj) };
}

function nearestPointOnEdge(point, edge) {
  let best = { distance: Infinity, x: 0, y: 0, distAlong: 0 };
  let acc = 0;
  for (let i = 1; i < edge.points.length; i += 1) {
    const a = edge.points[i - 1];
    const b = edge.points[i];
    const segLen = dist(a, b);
    const hit = nearestPointOnSegment(point, a, b);
    if (hit.distance < best.distance) {
      best = {
        distance: hit.distance,
        x: hit.x,
        y: hit.y,
        distAlong: acc + hit.t * segLen,
      };
    }
    acc += segLen;
  }
  return best;
}

function samplePolyline(points, targetDist) {
  let acc = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = dist(a, b);
    if (acc + segLen >= targetDist || i === points.length - 1) {
      const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (targetDist - acc) / segLen)) : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      };
    }
    acc += segLen;
  }
  return points[points.length - 1];
}

function simplifyRawNodes(elements, centerLat, centerLng) {
  const osmNodes = new Map();
  const ways = [];
  const rawPois = [];

  for (const el of elements) {
    if (el.type === 'node') {
      osmNodes.set(el.id, el);
      const tags = el.tags;
      if (tags && tags.name && (tags.amenity || tags.shop || tags.railway === 'subway_entrance' || tags.leisure === 'park')) {
        const category = tags.railway === 'subway_entrance'
          ? 'subway'
          : tags.amenity || tags.shop || tags.leisure || 'spot';
        rawPois.push({
          id: `osm_${el.id}`,
          name: tags.name,
          brand: tags.brand || '',
          category,
          lat: el.lat,
          lng: el.lon,
          ...project(el.lat, el.lon, centerLat, centerLng),
        });
      }
    } else if (el.type === 'way' && Array.isArray(el.nodes) && el.nodes.length >= 2 && el.tags?.highway) {
      ways.push(el);
    }
  }

  // Snap OSM way nodes into 8m spatial grid cells for crisp arcade junctions
  const cellSums = new Map();
  const osmToSnapKey = new Map();

  for (const way of ways) {
    for (const nodeId of way.nodes) {
      if (osmToSnapKey.has(nodeId)) continue;
      const n = osmNodes.get(nodeId);
      if (!n) continue;
      const p = project(n.lat, n.lon, centerLat, centerLng);
      const cx = Math.round(p.x / SNAP_CELL_METERS);
      const cy = Math.round(p.y / SNAP_CELL_METERS);
      const key = `${cx}_${cy}`;
      osmToSnapKey.set(nodeId, key);
      const bucket = cellSums.get(key) || { x: 0, y: 0, count: 0 };
      bucket.x += p.x;
      bucket.y += p.y;
      bucket.count += 1;
      cellSums.set(key, bucket);
    }
  }

  const snapCoords = new Map();
  for (const [key, bucket] of cellSums.entries()) {
    snapCoords.set(key, {
      x: bucket.x / bucket.count,
      y: bucket.y / bucket.count,
    });
  }

  // Build deduplicated raw undirected segments
  const rawEdges = new Map();
  const addSegment = (kA, kB, name, roadClass) => {
    if (!kA || !kB || kA === kB) return;
    const pA = snapCoords.get(kA);
    const pB = snapCoords.get(kB);
    if (!pA || !pB) return;
    const len = dist(pA, pB);
    if (len < 1) return;

    const edgeKey = kA < kB ? `${kA}|${kB}` : `${kB}|${kA}`;
    const existing = rawEdges.get(edgeKey);
    if (!existing || len < existing.length) {
      rawEdges.set(edgeKey, {
        a: kA < kB ? kA : kB,
        b: kA < kB ? kB : kA,
        length: len,
        name: name || existing?.name || '',
        roadClass: roadClass || existing?.roadClass || 'residential',
      });
    } else if (!existing.name && name) {
      existing.name = name;
    }
  };

  for (const way of ways) {
    const name = way.tags?.name || '';
    const roadClass = way.tags?.highway || 'residential';
    for (let i = 1; i < way.nodes.length; i += 1) {
      addSegment(osmToSnapKey.get(way.nodes[i - 1]), osmToSnapKey.get(way.nodes[i]), name, roadClass);
    }
  }

  return { snapCoords, rawEdges: Array.from(rawEdges.values()), rawPois };
}

function compressDegreeTwoPaths(snapCoords, rawEdges) {
  const adj = new Map();
  const ensureAdj = (k) => {
    if (!adj.has(k)) adj.set(k, []);
    return adj.get(k);
  };

  rawEdges.forEach((seg, idx) => {
    ensureAdj(seg.a).push({ idx, other: seg.b });
    ensureAdj(seg.b).push({ idx, other: seg.a });
  });

  const used = new Set();
  const compressedEdges = [];
  let edgeCounter = 0;

  const chooseDominantName = (names) => {
    const counts = new Map();
    for (const n of names) {
      if (!n) continue;
      counts.set(n, (counts.get(n) || 0) + 1);
    }
    let best = '';
    let bestCount = 0;
    for (const [name, c] of counts.entries()) {
      if (c > bestCount) {
        best = name;
        bestCount = c;
      }
    }
    return best;
  };

  const pushEdge = (nodeKeys, names, roadClass) => {
    const a = nodeKeys[0];
    const b = nodeKeys[nodeKeys.length - 1];
    const pts = nodeKeys.map((k) => snapCoords.get(k)).filter(Boolean);
    if (pts.length < 2) return;

    // Split pure closed loops so no edge ever has a === b
    if (a === b && nodeKeys.length >= 3) {
      const mid = Math.floor(nodeKeys.length / 2);
      pushEdge(nodeKeys.slice(0, mid + 1), names.slice(0, mid), roadClass);
      pushEdge(nodeKeys.slice(mid), names.slice(mid), roadClass);
      return;
    }
    if (a === b) return;

    const length = polylineLength(pts);
    if (length < 1.5) return;

    compressedEdges.push({
      id: `e_${edgeCounter++}`,
      aKey: a,
      bKey: b,
      points: pts.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
      length: Math.round(length * 10) / 10,
      name: chooseDominantName(names),
      roadClass: roadClass || 'residential',
    });
  };

  // Start from real vertices (degree !== 2)
  for (const [nodeKey, inc] of adj.entries()) {
    if (inc.length === 2) continue;
    for (const step of inc) {
      if (used.has(step.idx)) continue;
      const chainKeys = [nodeKey];
      const names = [];
      let roadClass = rawEdges[step.idx].roadClass;
      let currNode = nodeKey;
      let currEdge = step.idx;

      while (true) {
        used.add(currEdge);
        const seg = rawEdges[currEdge];
        names.push(seg.name);
        const nextNode = seg.a === currNode ? seg.b : seg.a;
        chainKeys.push(nextNode);
        const nextInc = adj.get(nextNode) || [];
        if (nextInc.length !== 2) break;
        const nextStep = nextInc.find((candidate) => !used.has(candidate.idx));
        if (!nextStep) break;
        currNode = nextNode;
        currEdge = nextStep.idx;
      }

      pushEdge(chainKeys, names, roadClass);
    }
  }

  // Handle pure isolated loops made exclusively of degree-2 nodes
  rawEdges.forEach((seg, idx) => {
    if (used.has(idx)) return;
    const chainKeys = [seg.a];
    const names = [];
    let currNode = seg.a;
    let currEdge = idx;

    while (true) {
      used.add(currEdge);
      const s = rawEdges[currEdge];
      names.push(s.name);
      const nextNode = s.a === currNode ? s.b : s.a;
      chainKeys.push(nextNode);
      if (nextNode === seg.a) break;
      const nextStep = (adj.get(nextNode) || []).find((c) => !used.has(c.idx));
      if (!nextStep) break;
      currNode = nextNode;
      currEdge = nextStep.idx;
    }

    pushEdge(chainKeys, names, seg.roadClass);
  });

  // Deduplicate parallel compressed edges between same endpoint pair (keep shorter or named)
  const dedup = new Map();
  for (const edge of compressedEdges) {
    const k = edge.aKey < edge.bKey ? `${edge.aKey}|${edge.bKey}` : `${edge.bKey}|${edge.aKey}`;
    const existing = dedup.get(k);
    if (!existing || edge.length < existing.length) {
      dedup.set(k, edge);
    } else if (!existing.name && edge.name) {
      existing.name = edge.name;
    }
  }

  return Array.from(dedup.values());
}

function keepLargestComponent(snapCoords, edges) {
  const adj = new Map();
  for (const e of edges) {
    if (!adj.has(e.aKey)) adj.set(e.aKey, []);
    if (!adj.has(e.bKey)) adj.set(e.bKey, []);
    adj.get(e.aKey).push({ edge: e, next: e.bKey });
    adj.get(e.bKey).push({ edge: e, next: e.aKey });
  }

  const visitedNodes = new Set();
  let bestNodes = new Set();
  let bestLength = -1;

  for (const start of adj.keys()) {
    if (visitedNodes.has(start)) continue;
    const compNodes = new Set([start]);
    const compEdges = new Set();
    const queue = [start];
    visitedNodes.add(start);
    let totalLen = 0;

    while (queue.length > 0) {
      const curr = queue.shift();
      for (const item of adj.get(curr) || []) {
        if (!compEdges.has(item.edge.id)) {
          compEdges.add(item.edge.id);
          totalLen += item.edge.length;
        }
        if (!visitedNodes.has(item.next)) {
          visitedNodes.add(item.next);
          compNodes.add(item.next);
          queue.push(item.next);
        }
      }
    }

    if (totalLen > bestLength) {
      bestLength = totalLen;
      bestNodes = compNodes;
    }
  }

  const keptEdges = edges.filter((e) => bestNodes.has(e.aKey) && bestNodes.has(e.bKey));
  const nodes = [];
  const keyToId = new Map();
  let nid = 0;
  for (const key of bestNodes) {
    const p = snapCoords.get(key);
    if (!p) continue;
    const id = `n_${nid++}`;
    keyToId.set(key, id);
    nodes.push({
      id,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      degree: 0,
      portalPairId: null,
      portalColor: null,
      isDeadEndBonus: false,
    });
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const finalEdges = keptEdges.map((e, idx) => {
    const a = keyToId.get(e.aKey);
    const b = keyToId.get(e.bKey);
    nodeMap.get(a).degree += 1;
    nodeMap.get(b).degree += 1;
    return {
      id: `e_${idx}`,
      a,
      b,
      points: e.points,
      length: e.length,
      name: e.name,
      roadClass: e.roadClass,
    };
  });

  return { nodes, edges: finalEdges };
}

function assignPortalsAndDeadEnds(nodes) {
  let maxRadius = 1;
  for (const n of nodes) {
    const d = Math.hypot(n.x, n.y);
    if (d > maxRadius) maxRadius = d;
  }

  const deadEnds = nodes.filter((n) => n.degree === 1);
  const boundary = deadEnds.filter((n) => Math.hypot(n.x, n.y) > 0.62 * maxRadius);
  const used = new Set();
  const maxAngleError = (55 * Math.PI) / 180;
  const candidatePairs = [];

  for (let i = 0; i < boundary.length; i += 1) {
    const a = boundary[i];
    const angA = Math.atan2(a.y, a.x);
    for (let j = i + 1; j < boundary.length; j += 1) {
      const b = boundary[j];
      const angB = Math.atan2(b.y, b.x);
      const diff = Math.abs(normalizeAngle(angB - angA));
      const err = Math.abs(Math.PI - diff);
      if (err <= maxAngleError) {
        candidatePairs.push({ a, b, err, score: err - (Math.hypot(a.x, a.y) + Math.hypot(b.x, b.y)) / (maxRadius * 12) });
      }
    }
  }

  candidatePairs.sort((p1, p2) => p1.score - p2.score);
  let pairCount = 0;
  for (const pair of candidatePairs) {
    if (pairCount >= 2) break;
    if (used.has(pair.a.id) || used.has(pair.b.id)) continue;
    const color = PORTAL_COLORS[pairCount % PORTAL_COLORS.length];
    pair.a.portalPairId = pairCount;
    pair.a.portalColor = color;
    pair.b.portalPairId = pairCount;
    pair.b.portalColor = color;
    used.add(pair.a.id);
    used.add(pair.b.id);
    pairCount += 1;
  }

  for (const n of deadEnds) {
    if (!used.has(n.id)) {
      n.isDeadEndBonus = true;
    }
  }

  return pairCount;
}

function poiCategoryPriority(category) {
  switch (category) {
    case 'subway':
      return 95;
    case 'cafe':
    case 'coffee':
      return 90;
    case 'bakery':
    case 'pastry':
      return 88;
    case 'fast_food':
    case 'ice_cream':
      return 78;
    case 'restaurant':
      return 72;
    case 'bar':
    case 'pub':
    case 'cinema':
    case 'theatre':
      return 68;
    case 'supermarket':
    case 'convenience':
      return 65;
    case 'park':
      return 64;
    case 'pharmacy':
    case 'books':
    case 'chocolate':
      return 60;
    default:
      return 50;
  }
}

function snapPoisAndSponsors(
  rawPois,
  edges,
  centerLat,
  centerLng,
  radiusMeters,
  sponsorDemo,
  customSponsors,
) {
  const candidates = [];

  for (const poi of rawPois) {
    let bestEdge = null;
    let bestHit = null;
    for (const edge of edges) {
      const hit = nearestPointOnEdge(poi, edge);
      if (!bestHit || hit.distance < bestHit.distance) {
        bestHit = hit;
        bestEdge = edge;
      }
    }
    const sponsored = matchSponsoredPoi(poi, { sponsorDemo, customSponsors });
    const maxSnapDist = sponsored ? 95 : 60;
    if (!bestEdge || !bestHit || bestHit.distance > maxSnapDist) continue;

    candidates.push({
      id: poi.id,
      name: poi.name,
      brand: poi.brand || '',
      category: poi.category,
      lat: poi.lat,
      lng: poi.lng,
      x: Math.round(bestHit.x * 10) / 10,
      y: Math.round(bestHit.y * 10) / 10,
      edgeId: bestEdge.id,
      dist: Math.round(bestHit.distAlong * 10) / 10,
      sponsored,
      points: sponsored ? sponsored.points : 500,
      priority:
        (sponsored ? 500 + (sponsored.id === 'starbucks-demo' ? 60 : sponsored.id === 'mcdo-demo' ? 40 : 20) : 0) +
        poiCategoryPriority(poi.category) -
        bestHit.distance * 0.2,
    });
  }

  // Inject custom self-serve Sponsored POIs in range if they didn't match an existing OSM POI
  const customNearby = getCustomSponsorsNear(customSponsors, centerLat, centerLng, radiusMeters + 120);
  for (const custom of customNearby) {
    const alreadyMatched = candidates.some((c) => c.sponsored?.id === custom.id);
    if (alreadyMatched) continue;

    const projected = project(custom.lat, custom.lng, centerLat, centerLng);
    let bestEdge = null;
    let bestHit = null;
    for (const edge of edges) {
      const hit = nearestPointOnEdge(projected, edge);
      if (!bestHit || hit.distance < bestHit.distance) {
        bestHit = hit;
        bestEdge = edge;
      }
    }
    if (!bestEdge || !bestHit) continue;

    candidates.push({
      id: `custom_${custom.id}`,
      name: custom.brandName,
      brand: custom.brandName,
      category: 'sponsored',
      lat: custom.lat,
      lng: custom.lng,
      x: Math.round(bestHit.x * 10) / 10,
      y: Math.round(bestHit.y * 10) / 10,
      edgeId: bestEdge.id,
      dist: Math.round(bestHit.distAlong * 10) / 10,
      sponsored: custom,
      points: custom.points,
      priority: 1000,
    });
  }

  candidates.sort((a, b) => b.priority - a.priority);

  const selected = [];
  const brandCounts = new Map();
  for (const cand of candidates) {
    if (selected.length >= 10) break;
    if (cand.sponsored && !cand.id.startsWith('custom_')) {
      const count = brandCounts.get(cand.sponsored.id) || 0;
      if (count >= 2) continue;
    }
    const tooClose = selected.some((kept) => {
      const minGap =
        cand.sponsored && kept.sponsored && cand.sponsored.id !== kept.sponsored.id
          ? 18
          : cand.sponsored
            ? 35
            : 50;
      return dist(kept, cand) < minGap;
    });
    if (tooClose) continue;
    if (cand.sponsored) {
      brandCounts.set(cand.sponsored.id, (brandCounts.get(cand.sponsored.id) || 0) + 1);
    }
    selected.push({
      id: cand.id,
      name: cand.name,
      brand: cand.brand,
      category: cand.category,
      lat: cand.lat,
      lng: cand.lng,
      x: cand.x,
      y: cand.y,
      edgeId: cand.edgeId,
      dist: cand.dist,
      sponsored: cand.sponsored,
      points: cand.points,
    });
  }

  return selected;
}

function buildPellets(nodes, edges, pois) {
  const totalRoadLen = edges.reduce((acc, e) => acc + e.length, 0);
  const targetCount = Math.min(270, Math.max(145, Math.round(totalRoadLen / 19)));
  const spacing = Math.max(14, Math.min(30, totalRoadLen / targetCount));

  const poisByEdge = new Map();
  for (const poi of pois) {
    if (!poisByEdge.has(poi.edgeId)) poisByEdge.set(poi.edgeId, []);
    poisByEdge.get(poi.edgeId).push(poi);
  }

  const pellets = [];
  let pid = 0;

  for (const node of nodes) {
    if (node.isDeadEndBonus) {
      pellets.push({
        id: `p_${pid++}`,
        kind: 'mega',
        nodeId: node.id,
        edgeId: null,
        dist: 0,
        x: node.x,
        y: node.y,
        points: 150,
      });
    }
  }

  for (const edge of edges) {
    if (edge.length < 14) continue;
    const steps = Math.max(1, Math.floor((edge.length - 10) / spacing));
    const actualStep = edge.length / (steps + 1);
    const edgePois = poisByEdge.get(edge.id) || [];

    for (let i = 1; i <= steps; i += 1) {
      const d = i * actualStep;
      if (d < 6 || edge.length - d < 6) continue;
      if (edgePois.some((poi) => Math.abs(poi.dist - d) < 9)) continue;
      const pt = samplePolyline(edge.points, d);
      pellets.push({
        id: `p_${pid++}`,
        kind: 'dot',
        nodeId: null,
        edgeId: edge.id,
        dist: Math.round(d * 10) / 10,
        x: Math.round(pt.x * 10) / 10,
        y: Math.round(pt.y * 10) / 10,
        points: 10,
      });
    }
  }

  return pellets;
}

function chooseSpawns(nodes) {
  const connected = nodes.filter((n) => n.degree >= 2);
  const pool = connected.length > 0 ? connected : nodes;
  let spawn = pool[0];
  let bestScore = Infinity;
  for (const n of pool) {
    const score = Math.hypot(n.x, n.y) - Math.min(n.degree, 4) * 14;
    if (score < bestScore) {
      bestScore = score;
      spawn = n;
    }
  }

  const dists = nodes.map((n) => ({ node: n, d: dist(n, spawn) }));
  const maxD = Math.max(...dists.map((x) => x.d), 1);
  const preferred = dists
    .filter((item) => item.node.id !== spawn.id && item.d >= 0.35 * maxD && item.d <= 0.78 * maxD)
    .sort((a, b) => b.node.degree - a.node.degree || b.d - a.d);

  const fallback = dists
    .filter((item) => item.node.id !== spawn.id)
    .sort((a, b) => b.d - a.d);

  const candidates = preferred.length >= 4 ? preferred : [...preferred, ...fallback];
  const ghostSpawns = [];
  for (const item of candidates) {
    if (ghostSpawns.length >= 4) break;
    if (ghostSpawns.some((id) => id === item.node.id)) continue;
    if (
      ghostSpawns.length > 0 &&
      candidates.length >= 8 &&
      ghostSpawns.some((id) => {
        const other = nodes.find((n) => n.id === id);
        return other && dist(other, item.node) < maxD * 0.22;
      })
    ) {
      continue;
    }
    ghostSpawns.push(item.node.id);
  }

  while (ghostSpawns.length < 4) {
    const pick = fallback[ghostSpawns.length % fallback.length]?.node?.id || spawn.id;
    ghostSpawns.push(pick);
  }

  return { spawnNodeId: spawn.id, ghostSpawnNodeIds: ghostSpawns };
}

export function buildPlayableGraph(elements, centerLat, centerLng, radiusMeters = 360, options = {}) {
  const { sponsorDemo = true, customSponsors = [] } = options;
  const { snapCoords, rawEdges, rawPois } = simplifyRawNodes(elements, centerLat, centerLng);
  const compressed = compressDegreeTwoPaths(snapCoords, rawEdges);
  const { nodes, edges } = keepLargestComponent(snapCoords, compressed);

  if (nodes.length < 4 || edges.length < 4) {
    return {
      nodes,
      edges,
      pellets: [],
      pois: [],
      bounds: { minX: -100, maxX: 100, minY: -100, maxY: 100, width: 200, height: 200 },
      spawnNodeId: nodes[0]?.id || '',
      ghostSpawnNodeIds: [],
      stats: {
        nodes: nodes.length,
        edges: edges.length,
        pellets: 0,
        pois: 0,
        sponsoredPois: 0,
        portalPairs: 0,
        deadEndBonuses: 0,
        totalRoadMeters: 0,
      },
    };
  }

  const portalPairs = assignPortalsAndDeadEnds(nodes);
  const pois = snapPoisAndSponsors(
    rawPois,
    edges,
    centerLat,
    centerLng,
    radiusMeters,
    sponsorDemo,
    customSponsors,
  );
  const pellets = buildPellets(nodes, edges, pois);
  const { spawnNodeId, ghostSpawnNodeIds } = chooseSpawns(nodes);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const e of edges) {
    for (const p of e.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const totalRoadMeters = Math.round(edges.reduce((acc, e) => acc + e.length, 0));
  return {
    nodes,
    edges,
    pellets,
    pois,
    bounds: {
      minX: Math.round(minX),
      maxX: Math.round(maxX),
      minY: Math.round(minY),
      maxY: Math.round(maxY),
      width: Math.round(maxX - minX),
      height: Math.round(maxY - minY),
    },
    spawnNodeId,
    ghostSpawnNodeIds,
    stats: {
      nodes: nodes.length,
      edges: edges.length,
      pellets: pellets.length,
      pois: pois.length,
      sponsoredPois: pois.filter((p) => Boolean(p.sponsored)).length,
      portalPairs,
      deadEndBonuses: nodes.filter((n) => n.isDeadEndBonus).length,
      totalRoadMeters,
    },
  };
}
