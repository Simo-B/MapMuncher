import type {
  GameHudState,
  GraphEdge,
  GraphNode,
  MapGraph,
  MapPoi,
  Pellet,
  Point,
  SponsoredToast,
} from '../types';
import { ArcadeAudio } from './audio';

export type GhostState = 'chase' | 'frightened' | 'eaten';

export interface GhostEntity {
  id: string;
  name: string;
  color: string;
  personality: 'direct' | 'ambush' | 'patrol' | 'flank';
  edgeId: string;
  fromNodeId: string;
  toNodeId: string;
  dist: number;
  x: number;
  y: number;
  angle: number;
  state: GhostState;
  spawnNodeId: string;
  baseSpeed: number;
}

export interface PlayerEntity {
  edgeId: string | null;
  fromNodeId: string;
  toNodeId: string | null;
  nodeId: string | null;
  dist: number;
  x: number;
  y: number;
  angle: number;
  mouthPhase: number;
  baseSpeed: number;
  portalCooldown: number;
}

export interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  subtext?: string;
  color: string;
  age: number;
  ttl: number;
  scale: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  size: number;
  age: number;
  ttl: number;
}

export interface EdgeSample {
  x: number;
  y: number;
  angle: number;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: GameHudState) => void;
  onSponsoredPickup: (toast: SponsoredToast) => void;
  onGameEnd: (status: 'won' | 'lost') => void;
}

interface AdjacencyItem {
  edge: GraphEdge;
  otherNodeId: string;
  departAngle: number;
}

const GHOST_PRESETS: Array<{
  id: string;
  name: string;
  color: string;
  personality: GhostEntity['personality'];
}> = [
  { id: 'blitz', name: 'BLITZ', color: '#FF2A85', personality: 'direct' },
  { id: 'vex', name: 'VEX', color: '#00E5FF', personality: 'ambush' },
  { id: 'orbit', name: 'ORBIT', color: '#FF9100', personality: 'patrol' },
  { id: 'glitch', name: 'GLITCH', color: '#C77DFF', personality: 'flank' },
];

const INPUT_BUFFER_MS = 480;
const SNAP_MAX_ANGLE = (68 * Math.PI) / 180;
const AUTO_CONTINUE_ANGLE = (52 * Math.PI) / 180;
const FRIGHT_DURATION_POI = 7;
const FRIGHT_DURATION_SPONSOR = 9;
const SPEED_DURATION_SPONSOR = 9;
const COMBO_BOOST_DURATION = 10;
const SHIELD_DURATION = 3;
const RADAR_DURATION = 12;

export function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function edgeSegmentAngle(edge: GraphEdge, fromStart: boolean): number {
  const pts = edge.points;
  if (pts.length < 2) return 0;
  if (fromStart) {
    return Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
  }
  const n = pts.length;
  return Math.atan2(pts[n - 2].y - pts[n - 1].y, pts[n - 2].x - pts[n - 1].x);
}

export function sampleEdgePosition(
  edge: GraphEdge,
  distAlongFromStart: number,
): EdgeSample {
  const pts = edge.points;
  if (pts.length === 0) return { x: 0, y: 0, angle: 0 };
  if (pts.length === 1) return { x: pts[0].x, y: pts[0].y, angle: 0 };

  const clamped = Math.max(0, Math.min(edge.length, distAlongFromStart));
  let acc = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const a: Point = pts[i - 1];
    const b: Point = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (acc + segLen >= clamped || i === pts.length - 1) {
      const t = segLen > 1e-6 ? Math.max(0, Math.min(1, (clamped - acc) / segLen)) : 0;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        angle: Math.atan2(b.y - a.y, b.x - a.x),
      };
    }
    acc += segLen;
  }
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];
  return { x: last.x, y: last.y, angle: Math.atan2(last.y - prev.y, last.x - prev.x) };
}

export class MapMuncherEngine {
  public readonly graph: MapGraph;
  public readonly nodeMap: Map<string, GraphNode>;
  public readonly edgeMap: Map<string, GraphEdge>;
  public readonly adj: Map<string, AdjacencyItem[]>;
  public readonly audio: ArcadeAudio;
  private readonly callbacks: EngineCallbacks;

  public player!: PlayerEntity;
  public ghosts: GhostEntity[] = [];
  public remainingPellets: Set<string> = new Set();
  public remainingPois: Set<string> = new Set();
  public eatenEdges: Set<string> = new Set();
  public eatenPoiIds: Set<string> = new Set();
  public popups: FloatingPopup[] = [];
  public particles: Particle[] = [];

  private pelletsById = new Map<string, Pellet>();
  private poisById = new Map<string, MapPoi>();
  private portalPairs = new Map<number, GraphNode[]>();

  public score = 0;
  public lives = 3;
  public combo = 1;
  private comboTimer = 0;
  public ghostsEaten = 0;
  private ghostChain = 0;
  public poisCollected = 0;
  public frightTimer = 0;
  public speedTimer = 0;
  public radarTimer = 0;
  public comboBoostTimer = 0;
  public shieldTimer = 2.0;
  public reviveUsed = false;
  public status: 'playing' | 'paused' | 'won' | 'lost' = 'playing';
  public elapsedSec = 0;
  public time = 0;
  public shakeIntensity = 0;

  private desiredAngle: number | null = null;
  private desiredAngleTime = -1000;
  private lastHudEmit = 0;
  private endedNotified = false;

  constructor(graph: MapGraph, audio: ArcadeAudio, callbacks: EngineCallbacks) {
    this.graph = graph;
    this.audio = audio;
    this.callbacks = callbacks;

    this.nodeMap = new Map(graph.nodes.map((n) => [n.id, n]));
    this.edgeMap = new Map(graph.edges.map((e) => [e.id, e]));
    this.adj = new Map();

    for (const n of graph.nodes) {
      this.adj.set(n.id, []);
      if (n.portalPairId !== null) {
        const list = this.portalPairs.get(n.portalPairId) || [];
        list.push(n);
        this.portalPairs.set(n.portalPairId, list);
      }
    }

    for (const e of graph.edges) {
      this.adj.get(e.a)?.push({
        edge: e,
        otherNodeId: e.b,
        departAngle: edgeSegmentAngle(e, true),
      });
      this.adj.get(e.b)?.push({
        edge: e,
        otherNodeId: e.a,
        departAngle: edgeSegmentAngle(e, false),
      });
    }

    this.pelletsById = new Map(graph.pellets.map((p) => [p.id, p]));
    this.poisById = new Map(graph.pois.map((p) => [p.id, p]));

    this.resetGame();
  }

  public resetGame(): void {
    this.remainingPellets = new Set(this.graph.pellets.map((p) => p.id));
    this.remainingPois = new Set(this.graph.pois.map((p) => p.id));
    this.eatenEdges = new Set();
    this.eatenPoiIds = new Set();
    this.popups = [];
    this.particles = [];

    this.score = 0;
    this.lives = 3;
    this.combo = 1;
    this.comboTimer = 0;
    this.ghostsEaten = 0;
    this.ghostChain = 0;
    this.poisCollected = 0;
    this.frightTimer = 0;
    this.speedTimer = 0;
    this.radarTimer = 0;
    this.comboBoostTimer = 0;
    this.shieldTimer = 2.0;
    this.reviveUsed = false;
    this.status = 'playing';
    this.elapsedSec = 0;
    this.shakeIntensity = 0;
    this.desiredAngle = null;
    this.desiredAngleTime = -1000;
    this.endedNotified = false;

    this.spawnPlayer();
    this.spawnGhosts();
    this.emitHud(true);
  }

  private spawnPlayer(): void {
    const startNode = this.nodeMap.get(this.graph.spawnNodeId) || this.graph.nodes[0];
    this.player = {
      edgeId: null,
      fromNodeId: startNode.id,
      toNodeId: null,
      nodeId: startNode.id,
      dist: 0,
      x: startNode.x,
      y: startNode.y,
      angle: 0,
      mouthPhase: 0,
      baseSpeed: 84,
      portalCooldown: 0,
    };

    // Start gently moving along the first connected edge for instant flow
    const options = this.adj.get(startNode.id) || [];
    if (options.length > 0) {
      const first = options[0];
      this.player.nodeId = null;
      this.enterEdgeFromNode(this.player, startNode.id, first);
    }
  }

  private spawnGhosts(): void {
    this.ghosts = [];
    const spawnIds = this.graph.ghostSpawnNodeIds;
    GHOST_PRESETS.forEach((preset, idx) => {
      const nodeId = spawnIds[idx % spawnIds.length] || this.graph.spawnNodeId;
      const node = this.nodeMap.get(nodeId) || this.graph.nodes[0];
      const inc = this.adj.get(node.id) || [];
      const first = inc[0];
      if (!first) return;
      this.ghosts.push({
        id: preset.id,
        name: preset.name,
        color: preset.color,
        personality: preset.personality,
        edgeId: first.edge.id,
        fromNodeId: node.id,
        toNodeId: first.otherNodeId,
        dist: 0,
        x: node.x,
        y: node.y,
        angle: first.departAngle,
        state: 'chase',
        spawnNodeId: node.id,
        baseSpeed: 58 + idx * 3.5,
      });
    });
  }

  private enterEdgeFromNode(
    entity: { edgeId: string | null; fromNodeId: string; toNodeId: string | null; dist: number; angle: number },
    nodeId: string,
    choice: AdjacencyItem,
  ): void {
    entity.edgeId = choice.edge.id;
    entity.fromNodeId = nodeId;
    entity.toNodeId = choice.otherNodeId;
    entity.dist = 0;
    entity.angle = choice.departAngle;
  }

  private sampleEntityOnEdge(edge: GraphEdge, fromNodeId: string, distFromStartNode: number): EdgeSample {
    const forward = edge.a === fromNodeId;
    const rawDist = forward ? distFromStartNode : edge.length - distFromStartNode;
    const sample = sampleEdgePosition(edge, rawDist);
    return {
      x: sample.x,
      y: sample.y,
      angle: forward ? sample.angle : normalizeAngle(sample.angle + Math.PI),
    };
  }

  public setDesiredAngle(angleRad: number): void {
    this.desiredAngle = normalizeAngle(angleRad);
    this.desiredAngleTime = performance.now();

    if (this.status !== 'playing') return;

    // Instant mid-edge 180° reversal or takeoff from stationary node
    if (this.player.edgeId && this.player.toNodeId) {
      const cosDiff = Math.cos(normalizeAngle(this.desiredAngle - this.player.angle));
      if (cosDiff < -0.55) {
        const edge = this.edgeMap.get(this.player.edgeId);
        if (edge) {
          const prevFrom = this.player.fromNodeId;
          this.player.fromNodeId = this.player.toNodeId;
          this.player.toNodeId = prevFrom;
          this.player.dist = Math.max(0, edge.length - this.player.dist);
          this.player.angle = normalizeAngle(this.player.angle + Math.PI);
          this.desiredAngle = null;
        }
      }
    } else if (this.player.nodeId) {
      const choice = this.pickBestOutgoingEdge(this.player.nodeId, this.desiredAngle, null, true);
      if (choice) {
        const fromId = this.player.nodeId;
        this.player.nodeId = null;
        this.enterEdgeFromNode(this.player, fromId, choice);
        this.desiredAngle = null;
      }
    }
  }

  public setPaused(paused: boolean): void {
    if (this.status === 'won' || this.status === 'lost') return;
    this.status = paused ? 'paused' : 'playing';
    this.emitHud(true);
  }

  public activateRadarBoost(): void {
    this.radarTimer = RADAR_DURATION;
    this.spawnPopup(this.player.x, this.player.y - 18, 'RADAR ACTIF', '12s · Fantômes tracés', '#00E5FF', 1.15);
    this.audio.poiPowerUp();
    this.emitHud(true);
  }

  public reviveInPlace(): void {
    if (this.reviveUsed) return;
    this.reviveUsed = true;
    this.lives = 1;
    this.shieldTimer = SHIELD_DURATION + 0.5;
    this.status = 'playing';
    this.endedNotified = false;
    this.spawnPopup(
      this.player.x,
      this.player.y - 20,
      'REVIVRE !',
      `Score conservé · ${this.score} pts`,
      '#FFE600',
      1.3,
    );
    this.spawnBurst(this.player.x, this.player.y, '#FFE600', 18);

    // Push nearby ghosts back to their spawns so revive is fair
    for (const ghost of this.ghosts) {
      const d = Math.hypot(ghost.x - this.player.x, ghost.y - this.player.y);
      if (d < 160) {
        const spawnNode = this.nodeMap.get(ghost.spawnNodeId);
        const inc = spawnNode ? this.adj.get(spawnNode.id) || [] : [];
        if (spawnNode && inc.length > 0) {
          ghost.edgeId = inc[0].edge.id;
          ghost.fromNodeId = spawnNode.id;
          ghost.toNodeId = inc[0].otherNodeId;
          ghost.dist = 0;
          ghost.x = spawnNode.x;
          ghost.y = spawnNode.y;
          ghost.state = 'chase';
        }
      }
    }

    this.audio.revive();
    this.emitHud(true);
  }

  public getHudState(): GameHudState {
    const totalPellets = this.graph.pellets.length;
    const pelletsEaten = totalPellets - this.remainingPellets.size;
    return {
      score: this.score,
      lives: this.lives,
      combo: this.combo,
      percentEaten: totalPellets > 0 ? Math.round((pelletsEaten / totalPellets) * 100) : 0,
      pelletsEaten,
      totalPellets,
      ghostsEaten: this.ghostsEaten,
      poisCollected: this.poisCollected,
      frightLeft: Math.max(0, this.frightTimer),
      speedLeft: Math.max(0, this.speedTimer),
      radarLeft: Math.max(0, this.radarTimer),
      comboBoostLeft: Math.max(0, this.comboBoostTimer),
      shieldLeft: Math.max(0, this.shieldTimer),
      reviveUsed: this.reviveUsed,
      status: this.status,
      elapsedSec: Math.round(this.elapsedSec),
    };
  }

  private emitHud(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastHudEmit < 90) return;
    this.lastHudEmit = now;
    this.callbacks.onHudUpdate(this.getHudState());
  }

  private getActiveDesiredAngle(): number | null {
    if (this.desiredAngle === null) return null;
    if (performance.now() - this.desiredAngleTime > INPUT_BUFFER_MS) {
      this.desiredAngle = null;
      return null;
    }
    return this.desiredAngle;
  }

  private pickBestOutgoingEdge(
    nodeId: string,
    desired: number | null,
    fromNodeIdToAvoid: string | null,
    strictSnap: boolean,
  ): AdjacencyItem | null {
    const options = this.adj.get(nodeId) || [];
    if (options.length === 0) return null;
    if (options.length === 1) return options[0];

    if (desired !== null) {
      let best: AdjacencyItem | null = null;
      let bestDiff = Infinity;
      for (const opt of options) {
        const diff = Math.abs(normalizeAngle(opt.departAngle - desired));
        if (diff < bestDiff) {
          bestDiff = diff;
          best = opt;
        }
      }
      if (best && bestDiff <= SNAP_MAX_ANGLE) {
        return best;
      }
      if (strictSnap) return null;
    }

    // Continue smoothly along the straightest non-reverse outgoing edge
    const nonReverse = options.filter((o) => o.otherNodeId !== fromNodeIdToAvoid);
    if (nonReverse.length === 1) return nonReverse[0];

    let straightBest: AdjacencyItem | null = null;
    let straightDiff = Infinity;
    for (const opt of nonReverse) {
      const diff = Math.abs(normalizeAngle(opt.departAngle - this.player.angle));
      if (diff < straightDiff) {
        straightDiff = diff;
        straightBest = opt;
      }
    }
    if (straightBest && straightDiff <= AUTO_CONTINUE_ANGLE) {
      return straightBest;
    }

    return null;
  }

  public update(dtRaw: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.time += dt;

    // Animate particles & popups even during pause fade
    this.popups = this.popups.filter((p) => {
      p.age += dt;
      p.y -= 28 * dt;
      return p.age < p.ttl;
    });
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.94;
      p.vy *= 0.94;
      return p.age < p.ttl;
    });
    this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 24);

    if (this.status !== 'playing') return;

    this.elapsedSec += dt;
    this.player.mouthPhase += dt * (this.speedTimer > 0 ? 18 : 12);
    this.player.portalCooldown = Math.max(0, this.player.portalCooldown - dt);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
      }
    }

    if (this.frightTimer > 0) {
      this.frightTimer = Math.max(0, this.frightTimer - dt);
      if (this.frightTimer === 0) {
        this.ghostChain = 0;
        for (const g of this.ghosts) {
          if (g.state === 'frightened') g.state = 'chase';
        }
      }
    }
    this.speedTimer = Math.max(0, this.speedTimer - dt);
    this.radarTimer = Math.max(0, this.radarTimer - dt);
    this.comboBoostTimer = Math.max(0, this.comboBoostTimer - dt);
    this.shieldTimer = Math.max(0, this.shieldTimer - dt);

    this.updatePlayer(dt);
    this.checkPickups();
    this.updateGhosts(dt);
    this.checkGhostCollisions();

    if (this.remainingPellets.size === 0 && !this.endedNotified) {
      this.endedNotified = true;
      this.status = 'won';
      this.score += 1000;
      this.audio.victory();
      this.spawnBurst(this.player.x, this.player.y, '#FFE600', 28);
      this.emitHud(true);
      this.callbacks.onGameEnd('won');
      return;
    }

    this.emitHud(false);
  }

  private updatePlayer(dt: number): void {
    const speedMult = this.speedTimer > 0 ? 1.45 : 1.0;
    let remainingMove = this.player.baseSpeed * speedMult * dt;

    if (!this.player.edgeId && this.player.nodeId) {
      const desired = this.getActiveDesiredAngle();
      if (desired !== null) {
        const choice = this.pickBestOutgoingEdge(this.player.nodeId, desired, null, true);
        if (choice) {
          const fromId = this.player.nodeId;
          this.player.nodeId = null;
          this.enterEdgeFromNode(this.player, fromId, choice);
          this.desiredAngle = null;
        }
      }
      return;
    }

    let safety = 0;
    while (remainingMove > 0 && this.player.edgeId && safety < 5) {
      safety += 1;
      const edge = this.edgeMap.get(this.player.edgeId);
      if (!edge) break;

      const distToNode = edge.length - this.player.dist;
      if (remainingMove < distToNode) {
        this.player.dist += remainingMove;
        const sample = this.sampleEntityOnEdge(edge, this.player.fromNodeId, this.player.dist);
        this.player.x = sample.x;
        this.player.y = sample.y;
        this.player.angle = sample.angle;
        remainingMove = 0;

        if (this.speedTimer > 0 && Math.random() < 0.45) {
          this.particles.push({
            x: this.player.x,
            y: this.player.y,
            vx: -Math.cos(this.player.angle) * (20 + Math.random() * 25),
            vy: -Math.sin(this.player.angle) * (20 + Math.random() * 25),
            color: '#00D67D',
            size: 2.5 + Math.random() * 2,
            age: 0,
            ttl: 0.32,
          });
        }
      } else {
        remainingMove -= distToNode;
        const arrivedNodeId = this.player.toNodeId || this.player.fromNodeId;
        const arrivedNode = this.nodeMap.get(arrivedNodeId);
        const cameFromId = this.player.fromNodeId;
        this.eatenEdges.add(edge.id);

        if (!arrivedNode) break;
        this.player.x = arrivedNode.x;
        this.player.y = arrivedNode.y;

        // Warp Portal teleportation
        if (arrivedNode.portalPairId !== null && this.player.portalCooldown <= 0) {
          const pair = this.portalPairs.get(arrivedNode.portalPairId) || [];
          const targetNode = pair.find((n) => n.id !== arrivedNode.id);
          if (targetNode) {
            this.spawnBurst(arrivedNode.x, arrivedNode.y, arrivedNode.portalColor || '#00E5FF', 16);
            this.player.x = targetNode.x;
            this.player.y = targetNode.y;
            this.player.portalCooldown = 1.25;
            this.audio.portalWarp();
            this.spawnPopup(
              targetNode.x,
              targetNode.y - 16,
              'WARP !',
              'Téléportation',
              targetNode.portalColor || '#00E5FF',
              1.1,
            );
            this.spawnBurst(targetNode.x, targetNode.y, targetNode.portalColor || '#00E5FF', 16);

            const out = this.adj.get(targetNode.id) || [];
            if (out.length > 0) {
              this.player.nodeId = null;
              this.enterEdgeFromNode(this.player, targetNode.id, out[0]);
              continue;
            }
          }
        }

        const desired = this.getActiveDesiredAngle();
        const nextChoice = this.pickBestOutgoingEdge(arrivedNode.id, desired, cameFromId, false);
        if (nextChoice) {
          if (desired !== null) this.desiredAngle = null;
          this.player.nodeId = null;
          this.enterEdgeFromNode(this.player, arrivedNode.id, nextChoice);
        } else {
          this.player.edgeId = null;
          this.player.nodeId = arrivedNode.id;
          this.player.toNodeId = null;
          this.player.dist = 0;
          remainingMove = 0;
        }
      }
    }
  }

  private checkPickups(): void {
    const px = this.player.x;
    const py = this.player.y;

    for (const id of Array.from(this.remainingPellets)) {
      const pellet = this.pelletsById.get(id);
      if (!pellet) continue;
      const hitRadius = pellet.kind === 'mega' ? 16 : 12;
      if (Math.hypot(pellet.x - px, pellet.y - py) <= hitRadius) {
        this.remainingPellets.delete(id);
        if (pellet.edgeId) this.eatenEdges.add(pellet.edgeId);

        const comboMult = this.comboBoostTimer > 0 ? this.combo * 2 : this.combo;
        if (pellet.kind === 'mega') {
          const pts = pellet.points * Math.max(1, Math.min(3, Math.floor(comboMult / 2)));
          this.score += pts;
          this.audio.megaPellet();
          this.spawnPopup(pellet.x, pellet.y - 12, `+${pts}`, 'Impasse Bonus !', '#FFE600', 1.1);
          this.spawnBurst(pellet.x, pellet.y, '#FFE600', 12);
        } else {
          const pts = pellet.points * Math.min(comboMult, 8);
          this.score += pts;
          this.combo = Math.min(8, this.combo + (this.comboBoostTimer > 0 ? 2 : 1));
          this.comboTimer = 2.4;
          this.audio.chomp();
          this.spawnBurst(pellet.x, pellet.y, '#FFE600', 3);
        }
      }
    }

    for (const id of Array.from(this.remainingPois)) {
      const poi = this.poisById.get(id);
      if (!poi) continue;
      if (Math.hypot(poi.x - px, poi.y - py) <= 18) {
        this.remainingPois.delete(id);
        this.eatenPoiIds.add(id);
        this.eatenEdges.add(poi.edgeId);
        this.poisCollected += 1;
        this.score += poi.points;

        if (poi.sponsored) {
          const sp = poi.sponsored;
          if (sp.bonusType === 'speed_fright') {
            this.speedTimer = SPEED_DURATION_SPONSOR;
            this.triggerFrightened(FRIGHT_DURATION_SPONSOR);
          } else if (sp.bonusType === 'combo') {
            this.comboBoostTimer = COMBO_BOOST_DURATION;
            this.triggerFrightened(FRIGHT_DURATION_POI);
          } else {
            this.triggerFrightened(FRIGHT_DURATION_SPONSOR);
          }
          this.audio.sponsoredBoost();
          this.shakeIntensity = 6;
          this.spawnBurst(poi.x, poi.y, sp.color, 20);
          this.spawnPopup(
            poi.x,
            poi.y - 18,
            `+${sp.points}`,
            `${sp.brandName} · ${sp.bonusLabel}`,
            sp.color,
            1.25,
          );
          this.callbacks.onSponsoredPickup({
            id: sp.id,
            brandName: sp.brandName,
            bonusLabel: sp.bonusLabel,
            promoText: sp.promoText,
            promoCode: sp.promoCode,
            color: sp.color,
            points: sp.points,
          });
        } else {
          this.triggerFrightened(FRIGHT_DURATION_POI);
          this.audio.poiPowerUp();
          this.shakeIntensity = 4;
          this.spawnBurst(poi.x, poi.y, '#00E5FF', 16);
          this.spawnPopup(poi.x, poi.y - 16, `+${poi.points}`, poi.name, '#00E5FF', 1.15);
        }
      }
    }
  }

  private triggerFrightened(duration: number): void {
    this.frightTimer = Math.max(this.frightTimer, duration);
    this.ghostChain = 0;
    for (const g of this.ghosts) {
      if (g.state !== 'eaten') {
        g.state = 'frightened';
      }
    }
  }

  private chooseGhostNextNode(ghost: GhostEntity, currentNodeId: string): AdjacencyItem | null {
    const options = this.adj.get(currentNodeId) || [];
    if (options.length === 0) return null;
    if (options.length === 1) return options[0];

    const nonReverse = options.filter((o) => o.otherNodeId !== ghost.fromNodeId);
    const pool = nonReverse.length > 0 ? nonReverse : options;

    if (ghost.state === 'frightened') {
      // Run away from player with mild randomness
      if (Math.random() < 0.35) {
        return pool[Math.floor(Math.random() * pool.length)];
      }
      return pool.reduce((best, opt) => {
        const nOpt = this.nodeMap.get(opt.otherNodeId)!;
        const nBest = this.nodeMap.get(best.otherNodeId)!;
        const dOpt = Math.hypot(nOpt.x - this.player.x, nOpt.y - this.player.y);
        const dBest = Math.hypot(nBest.x - this.player.x, nBest.y - this.player.y);
        return dOpt > dBest ? opt : best;
      });
    }

    const targetNodeId =
      ghost.state === 'eaten'
        ? ghost.spawnNodeId
        : this.resolveGhostTargetNode(ghost);

    // BFS shortest path next step
    const nextStep = this.bfsFirstStep(currentNodeId, targetNodeId);
    if (nextStep) {
      const match = options.find((o) => o.otherNodeId === nextStep);
      if (match) return match;
    }

    return pool[Math.floor(Math.random() * pool.length)];
  }

  private resolveGhostTargetNode(ghost: GhostEntity): string {
    const playerTarget = this.player.toNodeId || this.player.fromNodeId;
    if (ghost.personality === 'direct') return playerTarget;
    if (ghost.personality === 'patrol' && Math.random() < 0.4) {
      const randomNode = this.graph.nodes[Math.floor(Math.random() * this.graph.nodes.length)];
      return randomNode.id;
    }
    // Mild ambush / flank: try neighbor ahead of player if available
    const pNode = this.nodeMap.get(playerTarget);
    const inc = pNode ? this.adj.get(pNode.id) || [] : [];
    if (ghost.personality === 'ambush' && inc.length > 0) {
      const ahead = inc.reduce((best, opt) => {
        const diff = Math.abs(normalizeAngle(opt.departAngle - this.player.angle));
        const bDiff = Math.abs(normalizeAngle(best.departAngle - this.player.angle));
        return diff < bDiff ? opt : best;
      });
      return ahead.otherNodeId;
    }
    return playerTarget;
  }

  private bfsFirstStep(startId: string, goalId: string): string | null {
    if (startId === goalId) return null;
    const visited = new Set<string>([startId]);
    const queue: Array<{ node: string; first: string }> = [];

    for (const item of this.adj.get(startId) || []) {
      if (item.otherNodeId === goalId) return item.otherNodeId;
      visited.add(item.otherNodeId);
      queue.push({ node: item.otherNodeId, first: item.otherNodeId });
    }

    let steps = 0;
    while (queue.length > 0 && steps < 180) {
      steps += 1;
      const curr = queue.shift()!;
      for (const item of this.adj.get(curr.node) || []) {
        if (item.otherNodeId === goalId) return curr.first;
        if (!visited.has(item.otherNodeId)) {
          visited.add(item.otherNodeId);
          queue.push({ node: item.otherNodeId, first: curr.first });
        }
      }
    }
    return null;
  }

  private updateGhosts(dt: number): void {
    for (const ghost of this.ghosts) {
      const speedMult =
        ghost.state === 'eaten' ? 1.85 : ghost.state === 'frightened' ? 0.65 : 1.0;
      let move = ghost.baseSpeed * speedMult * dt;
      let safety = 0;

      while (move > 0 && safety < 5) {
        safety += 1;
        const edge = this.edgeMap.get(ghost.edgeId);
        if (!edge) break;
        const remaining = edge.length - ghost.dist;
        if (move < remaining) {
          ghost.dist += move;
          const sample = this.sampleEntityOnEdge(edge, ghost.fromNodeId, ghost.dist);
          ghost.x = sample.x;
          ghost.y = sample.y;
          ghost.angle = sample.angle;
          move = 0;
        } else {
          move -= remaining;
          const arrivedId = ghost.toNodeId;
          const arrived = this.nodeMap.get(arrivedId);
          if (!arrived) break;
          ghost.x = arrived.x;
          ghost.y = arrived.y;

          if (ghost.state === 'eaten' && arrivedId === ghost.spawnNodeId) {
            ghost.state = this.frightTimer > 0 ? 'frightened' : 'chase';
          }

          const next = this.chooseGhostNextNode(ghost, arrivedId);
          if (!next) {
            move = 0;
            break;
          }
          ghost.edgeId = next.edge.id;
          ghost.fromNodeId = arrivedId;
          ghost.toNodeId = next.otherNodeId;
          ghost.dist = 0;
          ghost.angle = next.departAngle;
        }
      }
    }
  }

  private checkGhostCollisions(): void {
    for (const ghost of this.ghosts) {
      const d = Math.hypot(ghost.x - this.player.x, ghost.y - this.player.y);
      if (d > 15) continue;

      if (ghost.state === 'frightened') {
        ghost.state = 'eaten';
        this.ghostChain = Math.min(4, this.ghostChain + 1);
        const pts = 200 * 2 ** (this.ghostChain - 1);
        this.score += pts;
        this.ghostsEaten += 1;
        this.shakeIntensity = 6;
        this.audio.eatGhost();
        this.spawnBurst(ghost.x, ghost.y, '#00E5FF', 16);
        this.spawnPopup(ghost.x, ghost.y - 16, `+${pts}`, `${ghost.name} croqué !`, '#00E5FF', 1.2);
      } else if (ghost.state === 'chase' && this.shieldTimer <= 0) {
        this.lives -= 1;
        this.combo = 1;
        this.shakeIntensity = 12;
        this.audio.hit();
        this.spawnBurst(this.player.x, this.player.y, '#FF2A85', 22);

        if (this.lives <= 0 && !this.endedNotified) {
          this.endedNotified = true;
          this.status = 'lost';
          this.emitHud(true);
          this.callbacks.onGameEnd('lost');
          return;
        }

        // Respawn cleanly with short invulnerability shield
        this.shieldTimer = SHIELD_DURATION;
        this.spawnPlayer();
        this.spawnGhosts();
        this.spawnPopup(this.player.x, this.player.y - 18, 'AÏE !', `${this.lives} vie(s) restante(s)`, '#FF2A85', 1.2);
        this.emitHud(true);
        return;
      }
    }
  }

  private spawnPopup(
    x: number,
    y: number,
    text: string,
    subtext: string | undefined,
    color: string,
    scale = 1,
  ): void {
    this.popups.push({ x, y, text, subtext, color, age: 0, ttl: 1.55, scale });
  }

  private spawnBurst(x: number, y: number, color: string, count: number): void {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = 28 + Math.random() * 68;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        size: 1.8 + Math.random() * 2.6,
        age: 0,
        ttl: 0.35 + Math.random() * 0.35,
      });
    }
  }
}
