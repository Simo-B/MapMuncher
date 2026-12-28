import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Heart,
  Maximize2,
  Minimize2,
  Play,
  Radar,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ArcadeAudio } from '../game/audio';
import { MapMuncherEngine } from '../game/engine';
import { MapMuncherRenderer } from '../game/renderer';
import { generateShareCardDataUrl } from '../game/shareCard';
import { runLiveRewardedAd, type RewardPlacement } from '../services/adProvider';
import { trackSponsorEvent } from '../services/api';
import type {
  ChallengeConfig,
  GameHudState,
  GameOverSummary,
  LeaderboardEntry,
  MapPayload,
  SponsoredToast,
} from '../types';
import { GameOverModal } from './GameOverModal';

interface GameViewProps {
  payload: MapPayload;
  challenge: ChallengeConfig | null;
  paused: boolean;
  onExitHome: () => void;
  onOpenSponsorModal: () => void;
  onLeaderboardUpdated: (entries: LeaderboardEntry[]) => void;
}

const INITIAL_HUD: GameHudState = {
  score: 0,
  lives: 3,
  combo: 1,
  percentEaten: 0,
  pelletsEaten: 0,
  totalPellets: 0,
  ghostsEaten: 0,
  poisCollected: 0,
  frightLeft: 0,
  speedLeft: 0,
  radarLeft: 0,
  comboBoostLeft: 0,
  shieldLeft: 2,
  reviveUsed: false,
  status: 'playing',
  elapsedSec: 0,
};

export function GameView({
  payload,
  challenge,
  paused,
  onExitHome,
  onOpenSponsorModal,
  onLeaderboardUpdated,
}: GameViewProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<MapMuncherEngine | null>(null);
  const audioRef = useRef<ArcadeAudio | null>(null);
  const overviewRef = useRef(false);
  const adDialogRef = useRef<HTMLDialogElement>(null);

  const [hud, setHud] = useState<GameHudState>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);
  const [overview, setOverview] = useState(false);
  const [sponsorToast, setSponsorToast] = useState<SponsoredToast | null>(null);
  const [copiedPromo, setCopiedPromo] = useState(false);
  const [gameOver, setGameOver] = useState<GameOverSummary | null>(null);
  const [adState, setAdState] = useState<{
    placement: RewardPlacement;
    secondsLeft: number;
  } | null>(null);
  const [isCoarsePointer, setIsCoarsePointer] = useState(false);

  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const impressionTrackedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    overviewRef.current = overview;
  }, [overview]);

  useEffect(() => {
    if (!engineRef.current || gameOver) return;
    engineRef.current.setPaused(paused || Boolean(adState));
  }, [paused, adState, gameOver]);

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)');
    const sync = () => setIsCoarsePointer(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  // Track Sponsored POI impressions once per map load
  useEffect(() => {
    for (const poi of payload.graph.pois) {
      if (poi.sponsored && !impressionTrackedRef.current.has(poi.sponsored.id)) {
        impressionTrackedRef.current.add(poi.sponsored.id);
        trackSponsorEvent(poi.sponsored.id, 'impression');
      }
    }
  }, [payload]);

  // Initialize game loop & engine whenever payload changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const audio = new ArcadeAudio();
    audio.unlock();
    audioRef.current = audio;

    const renderer = new MapMuncherRenderer();
    const engine = new MapMuncherEngine(payload.graph, audio, {
      onHudUpdate: (nextHud) => setHud(nextHud),
      onSponsoredPickup: (toast) => {
        trackSponsorEvent(toast.id, 'pickup');
        setCopiedPromo(false);
        setSponsorToast(toast);
      },
      onGameEnd: (status) => {
        const snap = engine.getHudState();
        const eatenEdgeIds = Array.from(engine.eatenEdges);
        const eatenPoiIds = Array.from(engine.eatenPoiIds);
        const shareCardDataUrl = generateShareCardDataUrl({
          graph: payload.graph,
          zone: payload.zone,
          score: snap.score,
          percentEaten: snap.percentEaten,
          ghostsEaten: snap.ghostsEaten,
          eatenEdgeIds,
          eatenPoiIds,
          status,
        });
        setGameOver({
          status,
          score: snap.score,
          percentEaten: snap.percentEaten,
          pelletsEaten: snap.pelletsEaten,
          totalPellets: snap.totalPellets,
          ghostsEaten: snap.ghostsEaten,
          poisCollected: snap.poisCollected,
          elapsedSec: snap.elapsedSec,
          eatenEdgeIds,
          eatenPoiIds,
          reviveUsed: snap.reviveUsed,
          zone: payload.zone,
          shareCardDataUrl,
        });
      },
    });
    engineRef.current = engine;
    setGameOver(null);
    setSponsorToast(null);
    setHud(engine.getHudState());

    const handleResize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    let rafId = 0;
    let lastTs = performance.now();
    const frame = (ts: number) => {
      const dt = (ts - lastTs) / 1000;
      lastTs = ts;
      engine.update(dt);
      const rect = canvas.getBoundingClientRect();
      renderer.render(ctx, engine, rect.width, rect.height, overviewRef.current);
      rafId = window.requestAnimationFrame(frame);
    };
    rafId = window.requestAnimationFrame(frame);

    const handleKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      audio.unlock();
      const k = e.key.toLowerCase();
      let angle: number | null = null;
      if (e.key === 'ArrowRight' || k === 'd') angle = 0;
      else if (e.key === 'ArrowDown' || k === 's') angle = Math.PI / 2;
      else if (e.key === 'ArrowLeft' || k === 'a' || k === 'q') angle = Math.PI;
      else if (e.key === 'ArrowUp' || k === 'w' || k === 'z') angle = -Math.PI / 2;
      else if (k === 'm') {
        const nextMuted = audio.toggleMute();
        setMuted(nextMuted);
        return;
      }

      if (angle !== null) {
        e.preventDefault();
        engine.setDesiredAngle(angle);
      }
    };
    window.addEventListener('keydown', handleKey);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKey);
    };
  }, [payload]);

  // Auto-hide Sponsored Bonus Toast after 6s
  useEffect(() => {
    if (!sponsorToast) return;
    const t = window.setTimeout(() => setSponsorToast(null), 6500);
    return () => window.clearTimeout(t);
  }, [sponsorToast]);

  // Countdown for built-in 5s Rewarded Video demo overlay
  useEffect(() => {
    if (!adState) return;
    const dialog = adDialogRef.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
    if (adState.secondsLeft <= 0) return;

    const timer = window.setTimeout(() => {
      setAdState((prev) =>
        prev ? { ...prev, secondsLeft: Math.max(0, prev.secondsLeft - 1) } : null,
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [adState]);

  const finishReward = (placement: RewardPlacement) => {
    adDialogRef.current?.close();
    setAdState(null);
    const engine = engineRef.current;
    if (!engine) return;
    if (placement === 'revive') {
      setGameOver(null);
      engine.reviveInPlace();
    } else {
      engine.setPaused(false);
      engine.activateRadarBoost();
    }
  };

  const cancelReward = () => {
    adDialogRef.current?.close();
    const wasRadar = adState?.placement === 'radar';
    setAdState(null);
    if (wasRadar) {
      engineRef.current?.setPaused(false);
    }
  };

  const triggerRewardedAd = async (placement: RewardPlacement) => {
    if (placement === 'radar') {
      engineRef.current?.setPaused(true);
    }
    const liveResult = await runLiveRewardedAd(placement);
    if (liveResult) {
      if (liveResult.completed) {
        finishReward(placement);
      } else if (placement === 'radar') {
        engineRef.current?.setPaused(false);
      }
      return;
    }
    setAdState({ placement, secondsLeft: 5 });
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLCanvasElement>) => {
    audioRef.current?.unlock();
    const t = e.touches[0];
    if (!t) return;
    swipeStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (!swipeStartRef.current) return;
    const t = e.touches[0];
    if (!t) return;
    const dx = t.clientX - swipeStartRef.current.x;
    const dy = t.clientY - swipeStartRef.current.y;
    const dist = Math.hypot(dx, dy);
    if (dist >= 18) {
      engineRef.current?.setDesiredAngle(Math.atan2(dy, dx));
      swipeStartRef.current = { x: t.clientX, y: t.clientY };
    }
  };

  const handleTouchEnd = () => {
    swipeStartRef.current = null;
  };

  const handleReplay = () => {
    setGameOver(null);
    setSponsorToast(null);
    engineRef.current?.resetGame();
  };

  const handleCopyPromo = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedPromo(true);
      window.setTimeout(() => setCopiedPromo(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const challengePct = challenge
    ? Math.min(100, Math.round((hud.score / Math.max(1, challenge.target)) * 100))
    : 0;

  return (
    <div className="game-shell">
      <canvas
        ref={canvasRef}
        className="game-canvas"
        aria-label={`Carte interactive jouable de ${payload.zone.zoneName}`}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      />

      {/* Top HUD */}
      <header className="hud-top">
        <div className="hud-group">
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Retour à l'accueil"
            onClick={onExitHome}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>

          <div className="hud-zone">
            <strong>{payload.zone.zoneName}</strong>
            <small>
              {hud.percentEaten}% mangé
              {payload.graph.stats.sponsoredPois > 0
                ? ` · ${payload.graph.stats.sponsoredPois} sponsor${payload.graph.stats.sponsoredPois > 1 ? 's' : ''}`
                : ''}
            </small>
          </div>
        </div>

        <div className="hud-metrics">
          <div className="hud-stat">
            <span className="hud-label">SCORE</span>
            <strong className="hud-score">{hud.score.toLocaleString('fr-FR')}</strong>
          </div>
          {hud.combo > 1 && (
            <div className="hud-badge hud-badge-combo">x{hud.combo}</div>
          )}
          <div className="hud-lives" aria-label={`${hud.lives} vies restantes`}>
            {Array.from({ length: 3 }).map((_, idx) => (
              <Heart
                key={idx}
                size={15}
                className={idx < hud.lives ? 'heart-on' : 'heart-off'}
                fill={idx < hud.lives ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
            ))}
          </div>
        </div>

        <div className="hud-group hud-actions">
          <button
            type="button"
            className="hud-icon-btn"
            aria-label={overview ? 'Zoom joueur' : 'Vue globale du quartier'}
            title={overview ? 'Zoom joueur' : 'Vue globale'}
            onClick={() => setOverview((v) => !v)}
          >
            {overview ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Activer le Radar (pub récompensée)"
            title="Radar Fantômes (12s)"
            disabled={hud.radarLeft > 0 || Boolean(gameOver)}
            onClick={() => triggerRewardedAd('radar')}
          >
            <Radar size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Sponsoriser un commerce dans ce quartier"
            title="Sponsoriser un lieu"
            onClick={() => {
              engineRef.current?.setPaused(true);
              onOpenSponsorModal();
            }}
          >
            <Sparkles size={17} aria-hidden="true" />
          </button>

          <button
            type="button"
            className="hud-icon-btn"
            aria-label={muted ? 'Activer le son' : 'Couper le son'}
            onClick={() => {
              const next = audioRef.current?.toggleMute() ?? !muted;
              setMuted(next);
            }}
          >
            {muted ? <VolumeX size={17} aria-hidden="true" /> : <Volume2 size={17} aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Active Power-Up / Challenge Bar */}
      <div className="hud-subbar">
        {challenge && (
          <div className="challenge-progress-pill">
            <Swords size={13} aria-hidden="true" />
            <span>
              Objectif {challenge.challenger || 'ami'} : {challenge.target.toLocaleString('fr-FR')}
            </span>
            <div className="challenge-bar">
              <div className="challenge-bar-fill" style={{ width: `${challengePct}%` }} />
            </div>
          </div>
        )}

        {hud.speedLeft > 0 && (
          <div className="buff-pill buff-green">
            ⚡ Turbo {Math.ceil(hud.speedLeft)}s
          </div>
        )}
        {hud.frightLeft > 0 && (
          <div className="buff-pill buff-blue">
            👻 Chasse {Math.ceil(hud.frightLeft)}s
          </div>
        )}
        {hud.radarLeft > 0 && (
          <div className="buff-pill buff-cyan">
            📡 Radar {Math.ceil(hud.radarLeft)}s
          </div>
        )}
        {hud.comboBoostLeft > 0 && (
          <div className="buff-pill buff-gold">
            🔥 Combo x2 {Math.ceil(hud.comboBoostLeft)}s
          </div>
        )}
      </div>

      {/* Sponsored Bonus Toast */}
      {sponsorToast && (
        <aside
          className="sponsor-toast"
          style={{ borderColor: sponsorToast.color }}
          role="status"
        >
          <div className="sponsor-toast-head">
            <span
              className="sponsor-toast-badge"
              style={{ backgroundColor: sponsorToast.color }}
            >
              SPONSOR
            </span>
            <strong>
              {sponsorToast.brandName} · +{sponsorToast.points} pts
            </strong>
            <button
              type="button"
              className="toast-close-btn"
              aria-label="Fermer l'offre"
              onClick={() => setSponsorToast(null)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          <p className="sponsor-toast-label">{sponsorToast.bonusLabel}</p>
          <div className="sponsor-toast-promo">
            <span>{sponsorToast.promoText}</span>
            <button
              type="button"
              className="promo-copy-btn"
              onClick={() => handleCopyPromo(sponsorToast.promoCode)}
            >
              {copiedPromo ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
              <span>{copiedPromo ? 'Copié' : sponsorToast.promoCode}</span>
            </button>
          </div>
        </aside>
      )}

      {/* Touch D-Pad on coarse pointers */}
      {isCoarsePointer && !gameOver && (
        <div className="mobile-dpad" aria-label="Pavé directionnel">
          <button
            type="button"
            className="dpad-btn dpad-up"
            aria-label="Haut"
            onPointerDown={() => engineRef.current?.setDesiredAngle(-Math.PI / 2)}
          >
            ▲
          </button>
          <button
            type="button"
            className="dpad-btn dpad-left"
            aria-label="Gauche"
            onPointerDown={() => engineRef.current?.setDesiredAngle(Math.PI)}
          >
            ◄
          </button>
          <button
            type="button"
            className="dpad-btn dpad-right"
            aria-label="Droite"
            onPointerDown={() => engineRef.current?.setDesiredAngle(0)}
          >
            ►
          </button>
          <button
            type="button"
            className="dpad-btn dpad-down"
            aria-label="Bas"
            onPointerDown={() => engineRef.current?.setDesiredAngle(Math.PI / 2)}
          >
            ▼
          </button>
        </div>
      )}

      {/* Discreet OSM attribution */}
      <div className="map-attribution">
        © OpenStreetMap · {payload.cached ? 'Cache instantané' : 'Temps réel'}
      </div>

      {/* Rewarded Video Demo Dialog */}
      <dialog
        ref={adDialogRef}
        className="arcade-dialog ad-dialog"
        aria-labelledby="reward-ad-title"
        onCancel={(e) => {
          e.preventDefault();
          cancelReward();
        }}
      >
        {adState && (
          <div className="ad-dialog-body">
            <span className="ad-pill">PUB RÉCOMPENSÉE · APERÇU JOUR 1</span>
            <h1 id="reward-ad-title">
              {adState.placement === 'revive'
                ? 'Seconde chance en cours…'
                : 'Calibration du Radar Fantômes…'}
            </h1>
            <p>
              Emplacement prêt pour régie vidéo récompensée (format H5 / portails web) :
              zéro bannière intrusive, récompense activée à la fin.
            </p>
            <div className="ad-countdown">
              {adState.secondsLeft > 0 ? (
                <span>{adState.secondsLeft}s</span>
              ) : (
                <Check size={32} aria-hidden="true" />
              )}
            </div>
            <div className="ad-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={cancelReward}
              >
                Fermer
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={adState.secondsLeft > 0}
                onClick={() => finishReward(adState.placement)}
              >
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>
                  {adState.placement === 'revive'
                    ? 'Revivre ici'
                    : 'Activer le Radar'}
                </span>
              </button>
            </div>
          </div>
        )}
      </dialog>

      {/* Viral End-of-Game Overlay */}
      {gameOver && (
        <GameOverModal
          summary={gameOver}
          leaderboard={payload.leaderboard}
          onRevive={() => triggerRewardedAd('revive')}
          onReplay={handleReplay}
          onChangeZone={onExitHome}
          onLeaderboardUpdated={onLeaderboardUpdated}
        />
      )}
    </div>
  );
}
