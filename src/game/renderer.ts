import type { GraphEdge, MapPoi } from '../types';
import { type MapMuncherEngine } from './engine';

export class MapMuncherRenderer {
  private camX = 0;
  private camY = 0;
  private camZoom = 1.65;
  private initialized = false;

  public render(
    ctx: CanvasRenderingContext2D,
    engine: MapMuncherEngine,
    width: number,
    height: number,
    overviewMode: boolean,
  ): void {
    const b = engine.graph.bounds;
    const fitZoom = Math.min(
      (width * 0.88) / Math.max(b.width, 180),
      (height * 0.82) / Math.max(b.height, 180),
    );
    const playZoom = Math.max(1.25, Math.min(2.15, Math.min(width, height) / 360));
    const targetZoom = overviewMode ? fitZoom : playZoom;
    const targetX = overviewMode ? (b.minX + b.maxX) / 2 : engine.player.x;
    const targetY = overviewMode ? (b.minY + b.maxY) / 2 : engine.player.y;

    if (!this.initialized) {
      this.camX = targetX;
      this.camY = targetY;
      this.camZoom = targetZoom;
      this.initialized = true;
    } else {
      this.camX += (targetX - this.camX) * 0.14;
      this.camY += (targetY - this.camY) * 0.14;
      this.camZoom += (targetZoom - this.camZoom) * 0.1;
    }

    const shakeX = engine.shakeIntensity > 0 ? (Math.random() - 0.5) * engine.shakeIntensity : 0;
    const shakeY = engine.shakeIntensity > 0 ? (Math.random() - 0.5) * engine.shakeIntensity : 0;

    // 1. Cyber-radar background
    const bgGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      40,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72,
    );
    bgGrad.addColorStop(0, '#0D172B');
    bgGrad.addColorStop(1, '#050811');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width / 2 + shakeX, height / 2 + shakeY);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // 2. Tactical radar grid & pulsing ring
    this.drawRadarGrid(ctx, b.minX, b.maxX, b.minY, b.maxY, engine.time);

    // 3. Layered neon roads
    this.drawRoads(ctx, engine);

    // 4. Real street names along longer roads
    this.drawStreetLabels(ctx, engine.graph.edges, this.camZoom);

    // 5. Warp portals
    this.drawPortals(ctx, engine);

    // 6. Pellets & Cul-de-Sac mega-pellets
    this.drawPellets(ctx, engine);

    // 7. Real POIs & radiant Sponsored POIs
    this.drawPois(ctx, engine);

    // 8. Ghosts (with frightened/eaten visuals & optional radar arrows)
    this.drawGhosts(ctx, engine);

    // 9. Muncher player
    this.drawPlayer(ctx, engine);

    // 10. Particles & floating score popups
    this.drawParticles(ctx, engine);
    this.drawPopups(ctx, engine);

    ctx.restore();

    // 11. Subtle radar speed vignette when caffeinated / boosted
    if (engine.speedTimer > 0) {
      const pulse = 0.08 + 0.05 * Math.sin(engine.time * 10);
      ctx.save();
      ctx.strokeStyle = `rgba(0, 214, 125, ${pulse + 0.25})`;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, width - 8, height - 8);
      ctx.restore();
    }

    // 12. Radar directional indicators for ghosts when Radar Boost active
    if (engine.radarTimer > 0 && !overviewMode) {
      this.drawRadarPointers(ctx, engine, width, height);
    }

    // 13. Tactical Minimap in bottom-right corner
    if (!overviewMode && Math.min(width, height) > 360) {
      this.drawMinimap(ctx, engine, width, height);
    }
  }

  private drawRadarGrid(
    ctx: CanvasRenderingContext2D,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    time: number,
  ): void {
    const pad = 260;
    const step = 48;
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.045)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let x = Math.floor((minX - pad) / step) * step; x <= maxX + pad; x += step) {
      ctx.moveTo(x, minY - pad);
      ctx.lineTo(x, maxY + pad);
    }
    for (let y = Math.floor((minY - pad) / step) * step; y <= maxY + pad; y += step) {
      ctx.moveTo(minX - pad, y);
      ctx.lineTo(maxX + pad, y);
    }
    ctx.stroke();

    // Subtle concentric radar pulse
    const maxR = Math.max(maxX - minX, maxY - minY) * 0.65;
    const waveR = ((time * 55) % Math.max(240, maxR));
    const alpha = Math.max(0, 0.14 * (1 - waveR / Math.max(240, maxR)));
    ctx.strokeStyle = `rgba(0, 229, 255, ${alpha})`;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, waveR, 0, Math.PI * 2);
    ctx.stroke();
  }

  private traceEdge(ctx: CanvasRenderingContext2D, edge: GraphEdge): void {
    if (edge.points.length < 2) return;
    ctx.moveTo(edge.points[0].x, edge.points[0].y);
    for (let i = 1; i < edge.points.length; i += 1) {
      ctx.lineTo(edge.points[i].x, edge.points[i].y);
    }
  }

  private drawRoads(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Outer asphalt glow border
    ctx.beginPath();
    for (const edge of engine.graph.edges) {
      this.traceEdge(ctx, edge);
    }
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.17)';
    ctx.lineWidth = 17;
    ctx.stroke();

    // Crisp dark street corridor
    ctx.strokeStyle = '#0F1A31';
    ctx.lineWidth = 12.5;
    ctx.stroke();

    // Subtle cyan centerline for uneaten roads
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Golden-cyan progress glow on eaten street segments
    if (engine.eatenEdges.size > 0) {
      ctx.beginPath();
      for (const edge of engine.graph.edges) {
        if (engine.eatenEdges.has(edge.id)) {
          this.traceEdge(ctx, edge);
        }
      }
      ctx.strokeStyle = 'rgba(255, 230, 0, 0.22)';
      ctx.lineWidth = 10;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 230, 0, 0.65)';
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }
  }

  private drawStreetLabels(
    ctx: CanvasRenderingContext2D,
    edges: GraphEdge[],
    zoom: number,
  ): void {
    if (zoom < 0.72) return;
    ctx.save();
    ctx.font = '600 6.5px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawnNames = new Set<string>();
    for (const edge of edges) {
      if (!edge.name || edge.length < 78) continue;
      if (drawnNames.has(edge.name)) continue;
      drawnNames.add(edge.name);

      const midIdx = Math.floor(edge.points.length / 2);
      const a = edge.points[Math.max(0, midIdx - 1)];
      const b = edge.points[Math.min(edge.points.length - 1, midIdx)];
      if (!a || !b) continue;
      let angle = Math.atan2(b.y - a.y, b.x - a.x);
      if (angle > Math.PI / 2 || angle < -Math.PI / 2) {
        angle += Math.PI;
      }

      ctx.save();
      ctx.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      ctx.rotate(angle);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(6, 9, 19, 0.9)';
      const label = edge.name.length > 26 ? `${edge.name.slice(0, 24)}…` : edge.name;
      ctx.strokeText(label, 0, -9);
      ctx.fillStyle = 'rgba(180, 224, 255, 0.68)';
      ctx.fillText(label, 0, -9);
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPortals(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    for (const node of engine.graph.nodes) {
      if (node.portalPairId === null) continue;
      const color = node.portalColor || '#00E5FF';
      const pulse = 1 + 0.16 * Math.sin(engine.time * 5 + node.portalPairId);

      ctx.save();
      ctx.translate(node.x, node.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.arc(0, 0, 10 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      ctx.rotate(engine.time * 2.8);
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 13.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawPellets(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    const pulse = 1 + 0.22 * Math.sin(engine.time * 6.5);
    ctx.fillStyle = '#FFE680';
    ctx.beginPath();
    for (const pellet of engine.graph.pellets) {
      if (pellet.kind !== 'dot') continue;
      if (!engine.remainingPellets.has(pellet.id)) continue;
      ctx.moveTo(pellet.x + 2.3, pellet.y);
      ctx.arc(pellet.x, pellet.y, 2.3, 0, Math.PI * 2);
    }
    ctx.fill();

    // Dead-end golden mega-pellets
    for (const pellet of engine.graph.pellets) {
      if (pellet.kind !== 'mega') continue;
      if (!engine.remainingPellets.has(pellet.id)) continue;
      ctx.save();
      ctx.fillStyle = 'rgba(255, 230, 0, 0.28)';
      ctx.beginPath();
      ctx.arc(pellet.x, pellet.y, 8 * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFE600';
      ctx.beginPath();
      ctx.arc(pellet.x, pellet.y, 4.8 * (0.95 + 0.08 * pulse), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPois(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    for (const poi of engine.graph.pois) {
      if (!engine.remainingPois.has(poi.id)) continue;
      this.drawSinglePoi(ctx, poi, engine.time);
    }
  }

  private drawSinglePoi(ctx: CanvasRenderingContext2D, poi: MapPoi, time: number): void {
    const isSponsored = Boolean(poi.sponsored);
    const color = poi.sponsored?.color || '#00E5FF';
    const pulse = 1 + 0.18 * Math.sin(time * (isSponsored ? 5.5 : 3.6));

    ctx.save();
    ctx.translate(poi.x, poi.y);

    // Outer radiant halo
    ctx.fillStyle = isSponsored ? `${color}38` : 'rgba(0, 229, 255, 0.20)';
    ctx.beginPath();
    ctx.arc(0, 0, (isSponsored ? 17 : 12.5) * pulse, 0, Math.PI * 2);
    ctx.fill();

    if (isSponsored) {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Center badge
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, isSponsored ? 7.8 : 6.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#060913';
    ctx.font = `700 ${isSponsored ? 8.5 : 7}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const glyph = isSponsored ? '★' : poi.category === 'subway' ? 'M' : poi.category === 'cafe' ? 'C' : '●';
    ctx.fillText(glyph, 0, 0.5);

    // Tiny readable label floating above POI
    ctx.font = `${isSponsored ? '700' : '600'} ${isSponsored ? 7.5 : 6.2}px "Space Grotesk", sans-serif`;
    const label = isSponsored ? poi.sponsored!.brandName : poi.name;
    const short = label.length > 18 ? `${label.slice(0, 17)}…` : label;
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = 'rgba(6, 9, 19, 0.92)';
    ctx.strokeText(short, 0, isSponsored ? -17 : -13);
    ctx.fillStyle = isSponsored ? color : '#E2F6FF';
    ctx.fillText(short, 0, isSponsored ? -17 : -13);

    ctx.restore();
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    const p = engine.player;
    if (engine.shieldTimer > 0 && Math.floor(engine.time * 12) % 2 === 0) {
      ctx.save();
      ctx.globalAlpha = 0.55;
    } else {
      ctx.save();
    }

    ctx.translate(p.x, p.y);
    ctx.rotate(p.angle);

    // Glow halo
    const auraColor = engine.speedTimer > 0 ? 'rgba(0, 214, 125, 0.4)' : 'rgba(255, 230, 0, 0.28)';
    ctx.fillStyle = auraColor;
    ctx.beginPath();
    ctx.arc(0, 0, engine.speedTimer > 0 ? 15 : 12.5, 0, Math.PI * 2);
    ctx.fill();

    // Pac mouth angle
    const mouth = 0.12 + 0.58 * Math.abs(Math.sin(p.mouthPhase));
    ctx.fillStyle = engine.speedTimer > 0 ? '#B6FF4B' : '#FFE600';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 8.6, mouth, Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();

    // Eye
    ctx.fillStyle = '#060913';
    ctx.beginPath();
    ctx.arc(1.8, -4.1, 1.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  private drawGhosts(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    for (const g of engine.ghosts) {
      ctx.save();
      ctx.translate(g.x, g.y);

      const isFright = g.state === 'frightened';
      const isFlashing = isFright && engine.frightTimer < 2.4 && Math.floor(engine.time * 10) % 2 === 0;
      const bodyColor =
        g.state === 'eaten'
          ? 'rgba(255,255,255,0)'
          : isFright
            ? isFlashing
              ? '#FFFFFF'
              : '#2563EB'
            : g.color;

      if (g.state !== 'eaten') {
        // Glow
        ctx.fillStyle = isFright ? 'rgba(37, 99, 235, 0.35)' : `${g.color}38`;
        ctx.beginPath();
        ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
        ctx.fill();

        // Dome + wavy skirt
        ctx.fillStyle = bodyColor;
        ctx.beginPath();
        ctx.arc(0, -1.5, 7.6, Math.PI, 0, false);
        ctx.lineTo(7.6, 6.8);
        const wave = Math.sin(engine.time * 10) * 1.4;
        ctx.lineTo(4.6, 4.4 + wave);
        ctx.lineTo(1.8, 7.0);
        ctx.lineTo(-1.8, 4.4 - wave);
        ctx.lineTo(-4.6, 7.0);
        ctx.lineTo(-7.6, 4.4 + wave);
        ctx.closePath();
        ctx.fill();
      }

      // Eyes
      const lookX = Math.cos(g.angle) * 1.3;
      const lookY = Math.sin(g.angle) * 1.3;
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-2.8, -2, 2.2, 0, Math.PI * 2);
      ctx.arc(2.8, -2, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isFright ? '#FF2A85' : '#091124';
      ctx.beginPath();
      ctx.arc(-2.8 + lookX, -2 + lookY, 1.15, 0, Math.PI * 2);
      ctx.arc(2.8 + lookX, -2 + lookY, 1.15, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  private drawParticles(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    for (const p of engine.particles) {
      const alpha = Math.max(0, 1 - p.age / p.ttl);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawPopups(ctx: CanvasRenderingContext2D, engine: MapMuncherEngine): void {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const pop of engine.popups) {
      const alpha = Math.max(0, 1 - Math.pow(pop.age / pop.ttl, 1.8));
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${11 * pop.scale}px "Space Grotesk", sans-serif`;
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(6, 9, 19, 0.92)';
      ctx.strokeText(pop.text, pop.x, pop.y);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, pop.x, pop.y);

      if (pop.subtext) {
        ctx.font = '600 6.8px "Space Grotesk", sans-serif';
        ctx.strokeText(pop.subtext, pop.x, pop.y + 10);
        ctx.fillStyle = '#F8FAFC';
        ctx.fillText(pop.subtext, pop.x, pop.y + 10);
      }
    }
    ctx.restore();
  }

  private drawRadarPointers(
    ctx: CanvasRenderingContext2D,
    engine: MapMuncherEngine,
    width: number,
    height: number,
  ): void {
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(width, height) * 0.34;
    for (const g of engine.ghosts) {
      if (g.state === 'eaten') continue;
      const sx = cx + (g.x - this.camX) * this.camZoom;
      const sy = cy + (g.y - this.camY) * this.camZoom;
      if (sx > 24 && sx < width - 24 && sy > 70 && sy < height - 24) continue;
      const ang = Math.atan2(sy - cy, sx - cx);
      const ax = cx + Math.cos(ang) * r;
      const ay = cy + Math.sin(ang) * r;
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(ang);
      ctx.fillStyle = g.state === 'frightened' ? '#60A5FA' : g.color;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-5, -5);
      ctx.lineTo(-5, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    engine: MapMuncherEngine,
    width: number,
    height: number,
  ): void {
    const size = width < 520 ? 96 : 126;
    const pad = 14;
    const mx = width - size - pad;
    const my = height - size - (width < 520 ? 112 : pad + 18);
    const b = engine.graph.bounds;
    const scale = (size - 16) / Math.max(b.width, b.height, 1);
    const cx = mx + size / 2;
    const cy = my + size / 2;
    const midX = (b.minX + b.maxX) / 2;
    const midY = (b.minY + b.maxY) / 2;

    const mapPt = (x: number, y: number) => ({
      x: cx + (x - midX) * scale,
      y: cy + (y - midY) * scale,
    });

    ctx.save();
    ctx.fillStyle = 'rgba(6, 11, 24, 0.84)';
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(mx, my, size, size, 14);
    ctx.fill();
    ctx.stroke();

    // Roads
    ctx.beginPath();
    for (const edge of engine.graph.edges) {
      if (edge.points.length < 2) continue;
      const p0 = mapPt(edge.points[0].x, edge.points[0].y);
      ctx.moveTo(p0.x, p0.y);
      for (let i = 1; i < edge.points.length; i += 1) {
        const pi = mapPt(edge.points[i].x, edge.points[i].y);
        ctx.lineTo(pi.x, pi.y);
      }
    }
    ctx.strokeStyle = 'rgba(0, 229, 255, 0.3)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Eaten roads
    if (engine.eatenEdges.size > 0) {
      ctx.beginPath();
      for (const edge of engine.graph.edges) {
        if (!engine.eatenEdges.has(edge.id) || edge.points.length < 2) continue;
        const p0 = mapPt(edge.points[0].x, edge.points[0].y);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < edge.points.length; i += 1) {
          const pi = mapPt(edge.points[i].x, edge.points[i].y);
          ctx.lineTo(pi.x, pi.y);
        }
      }
      ctx.strokeStyle = 'rgba(255, 230, 0, 0.85)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    // Sponsored POIs on minimap
    for (const poi of engine.graph.pois) {
      if (!engine.remainingPois.has(poi.id) || !poi.sponsored) continue;
      const pt = mapPt(poi.x, poi.y);
      ctx.fillStyle = poi.sponsored.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ghosts
    for (const g of engine.ghosts) {
      const pt = mapPt(g.x, g.y);
      ctx.fillStyle = g.state === 'frightened' ? '#60A5FA' : g.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // Player
    const pp = mapPt(engine.player.x, engine.player.y);
    ctx.fillStyle = '#FFE600';
    ctx.beginPath();
    ctx.arc(pp.x, pp.y, 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }
}
