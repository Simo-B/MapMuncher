export interface Point {
  x: number;
  y: number;
}

export interface GraphNode {
  id: string;
  x: number;
  y: number;
  degree: number;
  portalPairId: number | null;
  portalColor: string | null;
  isDeadEndBonus: boolean;
}

export interface GraphEdge {
  id: string;
  a: string;
  b: string;
  points: Point[];
  length: number;
  name: string;
  roadClass: string;
}

export interface Pellet {
  id: string;
  kind: 'dot' | 'mega';
  nodeId: string | null;
  edgeId: string | null;
  dist: number;
  x: number;
  y: number;
  points: number;
}

export interface SponsoredMeta {
  id: string;
  brandName: string;
  color: string;
  bonusLabel: string;
  bonusType: 'speed_fright' | 'fright' | 'combo';
  promoText: string;
  promoCode: string;
  points: number;
  isDemo: boolean;
  plan: string;
  poiId?: string | null;
  lat?: number | null;
  lng?: number | null;
  impressions: number;
  pickups: number;
}

export interface MapPoi {
  id: string;
  name: string;
  brand: string;
  category: string;
  lat: number;
  lng: number;
  x: number;
  y: number;
  edgeId: string;
  dist: number;
  sponsored: SponsoredMeta | null;
  points: number;
}

export interface MapBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface MapStats {
  nodes: number;
  edges: number;
  pellets: number;
  pois: number;
  sponsoredPois: number;
  portalPairs: number;
  deadEndBonuses: number;
  totalRoadMeters: number;
}

export interface MapGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
  pellets: Pellet[];
  pois: MapPoi[];
  bounds: MapBounds;
  spawnNodeId: string;
  ghostSpawnNodeIds: string[];
  stats: MapStats;
}

export interface ZoneInfo {
  zoneName: string;
  city: string;
  postcode: string;
  country: string;
  zoneKey: string;
  lat: number;
  lng: number;
  radius: number;
}

export interface GeocodeResult {
  name: string;
  subtitle: string;
  city: string;
  postcode: string;
  country: string;
  lat: number;
  lng: number;
  zoneKey: string;
}

export interface LeaderboardEntry {
  id: string;
  zoneKey: string;
  zoneName: string;
  nickname: string;
  score: number;
  percentEaten: number;
  ghostsEaten: number;
  ts: number;
}

export interface MapPayload {
  zone: ZoneInfo;
  cached: boolean;
  graph: MapGraph;
  leaderboard: LeaderboardEntry[];
}

export interface ChallengeConfig {
  lat: number;
  lng: number;
  name: string;
  target: number;
  challenger?: string;
}

export interface SponsoredToast {
  id: string;
  brandName: string;
  bonusLabel: string;
  promoText: string;
  promoCode: string;
  color: string;
  points: number;
}

export interface GameHudState {
  score: number;
  lives: number;
  combo: number;
  percentEaten: number;
  pelletsEaten: number;
  totalPellets: number;
  ghostsEaten: number;
  poisCollected: number;
  frightLeft: number;
  speedLeft: number;
  radarLeft: number;
  comboBoostLeft: number;
  shieldLeft: number;
  reviveUsed: boolean;
  status: 'playing' | 'paused' | 'won' | 'lost';
  elapsedSec: number;
}

export interface GameOverSummary {
  status: 'won' | 'lost';
  score: number;
  percentEaten: number;
  pelletsEaten: number;
  totalPellets: number;
  ghostsEaten: number;
  poisCollected: number;
  elapsedSec: number;
  eatenEdgeIds: string[];
  eatenPoiIds: string[];
  reviveUsed: boolean;
  zone: ZoneInfo;
  shareCardDataUrl: string;
}

export interface SponsorLeadStats {
  totalWaitlist: number;
  zoneWaitlist: number;
}

export interface SponsorLeadRecord {
  id: string;
  brandName: string;
  contact: string;
  zoneKey: string;
  zoneName: string;
  city: string;
  lat: number;
  lng: number;
  poiId: string | null;
  matchName: string | null;
  color: string;
  bonusType: 'speed_fright' | 'fright' | 'combo';
  bonusLabel: string;
  promoText: string;
  promoCode: string;
  status: 'waitlist' | 'approved';
  sponsorId: string | null;
  createdAt: number;
}
