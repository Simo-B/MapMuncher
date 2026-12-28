import type { MapGraph, ZoneInfo } from '../types';

export function generateShareCardDataUrl(params: {
  graph: MapGraph;
  zone: ZoneInfo;
  score: number;
  percentEaten: number;
  ghostsEaten: number;
  eatenEdgeIds: string[];
  eatenPoiIds: string[];
  status: 'won' | 'lost';
}): string {
  const { graph, zone, score, percentEaten, ghostsEaten, eatenEdgeIds, eatenPoiIds, status } = params;
  const w = 900;
  const h = 1125;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const eatenSet = new Set(eatenEdgeIds);
  const eatenPoiSet = new Set(eatenPoiIds);

  // Dark cyber background
  const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 60, w * 0.5, h * 0.5, 760);
  bg.addColorStop(0, '#0F1C36');
  bg.addColorStop(1, '#050811');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Outer neon border
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(28, 28, w - 56, h - 56, 36);
  ctx.stroke();

  // Header brand badge
  ctx.fillStyle = '#FFE600';
  ctx.beginPath();
  ctx.moveTo(86, 98);
  ctx.arc(86, 98, 22, 0.45, Math.PI * 2 - 0.45);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 34px "Space Grotesk", sans-serif';
  ctx.fillText('MapMuncher', 124, 108);

  ctx.fillStyle = status === 'won' ? '#00D67D' : '#00E5FF';
  ctx.font = '700 22px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(status === 'won' ? 'QUARTIER DÉVORÉ' : 'RUN ARCHIVÉE', w - 68, 105);

  // Zone title
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 20px "JetBrains Mono", monospace';
  ctx.fillText((zone.city || 'CARTE RÉELLE').toUpperCase(), w / 2, 182);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 54px "Space Grotesk", sans-serif';
  const title = zone.zoneName.length > 22 ? `${zone.zoneName.slice(0, 21)}…` : zone.zoneName;
  ctx.fillText(title, w / 2, 240);

  // Street map frame
  const mapX = 76;
  const mapY = 285;
  const mapW = w - 152;
  const mapH = 470;
  ctx.fillStyle = 'rgba(5, 10, 22, 0.85)';
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(mapX, mapY, mapW, mapH, 28);
  ctx.fill();
  ctx.stroke();

  // Draw streets inside frame
  const b = graph.bounds;
  const scale = Math.min(
    (mapW - 84) / Math.max(b.width, 1),
    (mapH - 84) / Math.max(b.height, 1),
  );
  const cx = mapX + mapW / 2;
  const cy = mapY + mapH / 2;
  const midX = (b.minX + b.maxX) / 2;
  const midY = (b.minY + b.maxY) / 2;
  const toCard = (x: number, y: number) => ({
    x: cx + (x - midX) * scale,
    y: cy + (y - midY) * scale,
  });

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Uneaten streets
  ctx.beginPath();
  for (const edge of graph.edges) {
    if (edge.points.length < 2) continue;
    const p0 = toCard(edge.points[0].x, edge.points[0].y);
    ctx.moveTo(p0.x, p0.y);
    for (let i = 1; i < edge.points.length; i += 1) {
      const pi = toCard(edge.points[i].x, edge.points[i].y);
      ctx.lineTo(pi.x, pi.y);
    }
  }
  ctx.strokeStyle = 'rgba(0, 229, 255, 0.25)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Eaten neon streets
  if (eatenSet.size > 0) {
    ctx.beginPath();
    for (const edge of graph.edges) {
      if (!eatenSet.has(edge.id) || edge.points.length < 2) continue;
      const p0 = toCard(edge.points[0].x, edge.points[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < edge.points.length; i += 1) {
        const pi = toCard(edge.points[i].x, edge.points[i].y);
        ctx.lineTo(pi.x, pi.y);
      }
    }
    ctx.strokeStyle = 'rgba(255, 230, 0, 0.32)';
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.strokeStyle = '#FFE600';
    ctx.lineWidth = 4.2;
    ctx.stroke();
  }

  // Highlight POIs & Sponsored stars
  for (const poi of graph.pois) {
    const pt = toCard(poi.x, poi.y);
    const col = poi.sponsored?.color || (eatenPoiSet.has(poi.id) ? '#FFE600' : '#00E5FF');
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, poi.sponsored ? 8.5 : 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Big Score block
  ctx.fillStyle = '#FFE600';
  ctx.font = '700 108px "JetBrains Mono", monospace';
  ctx.fillText(score.toLocaleString('fr-FR'), w / 2, 875);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 22px "Space Grotesk", sans-serif';
  ctx.fillText('POINTS · SCORE OFFICIEL', w / 2, 916);

  // Two compact stat pills
  const stats = [
    { label: 'QUARTIER DÉVORÉ', value: `${percentEaten}%` },
    { label: 'FANTÔMES CROQUÉS', value: `${ghostsEaten}` },
    { label: 'RUES TRAVERSÉES', value: `${eatenEdgeIds.length}` },
  ];
  const cardW = 236;
  const startX = (w - (cardW * 3 + 32)) / 2;
  stats.forEach((st, idx) => {
    const sx = startX + idx * (cardW + 16);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(sx, 946, cardW, 88, 18);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 32px "JetBrains Mono", monospace';
    ctx.fillText(st.value, sx + cardW / 2, 988);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '600 13px "Space Grotesk", sans-serif';
    ctx.fillText(st.label, sx + cardW / 2, 1016);
  });

  // Footer challenge hook
  ctx.fillStyle = '#00E5FF';
  ctx.font = '600 22px "Space Grotesk", sans-serif';
  ctx.fillText('Tu peux battre mon score sur cette rue ?  ·  © OpenStreetMap', w / 2, 1072);

  return canvas.toDataURL('image/png');
}
