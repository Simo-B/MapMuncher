import { useState } from 'react';
import {
  Check,
  Crown,
  Download,
  Film,
  MapPin,
  RotateCcw,
  Swords,
  Trophy,
} from 'lucide-react';
import { submitLeaderboardScore } from '../services/api';
import type { GameOverSummary, LeaderboardEntry } from '../types';

interface GameOverModalProps {
  summary: GameOverSummary;
  leaderboard: LeaderboardEntry[];
  onRevive: () => void;
  onReplay: () => void;
  onChangeZone: () => void;
  onLeaderboardUpdated: (entries: LeaderboardEntry[]) => void;
}

export function GameOverModal({
  summary,
  leaderboard,
  onRevive,
  onReplay,
  onChangeZone,
  onLeaderboardUpdated,
}: GameOverModalProps) {
  const [nickname, setNickname] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRank, setSubmittedRank] = useState<number | null>(null);
  const [lbError, setLbError] = useState<string | null>(null);
  const [copiedChallenge, setCopiedChallenge] = useState(false);

  const topScore = leaderboard[0]?.score ?? 0;
  const gapToKing = Math.max(0, topScore - summary.score + 10);

  const buildChallengeUrl = () => {
    const url = new URL(window.location.href);
    url.search = '';
    url.searchParams.set('lat', summary.zone.lat.toFixed(5));
    url.searchParams.set('lng', summary.zone.lng.toFixed(5));
    url.searchParams.set('name', summary.zone.zoneName);
    url.searchParams.set('target', String(summary.score));
    if (nickname.trim().length >= 2) {
      url.searchParams.set('challenger', nickname.trim().slice(0, 16));
    }
    return url.toString();
  };

  const handleChallengeShare = async () => {
    const shareUrl = buildChallengeUrl();
    const text = `J'ai fait ${summary.score.toLocaleString('fr-FR')} pts (${summary.percentEaten}% mangé) sur ${summary.zone.zoneName} ! Tu peux battre mon score ?`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Défi MapMuncher', text, url: shareUrl });
        return;
      } catch {
        // User cancelled or unsupported; fallback to clipboard copy
      }
    }
    try {
      await navigator.clipboard.writeText(`${text}\n${shareUrl}`);
      setCopiedChallenge(true);
      window.setTimeout(() => setCopiedChallenge(false), 2400);
    } catch {
      window.prompt('Copie ce lien de défi :', shareUrl);
    }
  };

  const handleDownloadCard = () => {
    if (!summary.shareCardDataUrl) return;
    const link = document.createElement('a');
    link.href = summary.shareCardDataUrl;
    const slug = summary.zone.zoneName
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-');
    link.download = `mapmuncher-${slug}-${summary.score}.png`;
    link.click();
  };

  const handleSubmitScore = async (e: React.FormEvent) => {
    e.preventDefault();
    setLbError(null);
    const clean = nickname.trim();
    if (clean.length < 2) {
      setLbError('Entre un pseudo (2 à 16 caractères) sans inscription.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await submitLeaderboardScore({
        zoneKey: summary.zone.zoneKey,
        zoneName: summary.zone.zoneName,
        nickname: clean,
        score: summary.score,
        percentEaten: summary.percentEaten,
        ghostsEaten: summary.ghostsEaten,
      });
      setSubmittedRank(res.rank);
      onLeaderboardUpdated(res.entries);
    } catch (err) {
      setLbError(err instanceof Error ? err.message : 'Erreur d’envoi du score.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="gameover-backdrop">
      <div className="gameover-card">
        <div className="gameover-preview">
          {summary.shareCardDataUrl && (
            <img
              src={summary.shareCardDataUrl}
              alt={`Carte récapitulative de votre partie sur ${summary.zone.zoneName}`}
              className="share-card-img"
            />
          )}
        </div>

        <div className="gameover-panel">
          <div className="gameover-head">
            <span className={`status-pill ${summary.status === 'won' ? 'pill-win' : 'pill-loss'}`}>
              {summary.status === 'won' ? 'Quartier dévoré !' : 'Fin de partie'}
            </span>
            <h2>{summary.zone.zoneName}</h2>
            <p className="gameover-score-line">
              <strong>{summary.score.toLocaleString('fr-FR')} pts</strong>
              <span>· {summary.percentEaten}% mangé · {summary.ghostsEaten} fantômes</span>
            </p>
          </div>

          {summary.status === 'lost' && !summary.reviveUsed && (
            <button
              type="button"
              className="btn-reward-revive"
              onClick={onRevive}
            >
              <Film size={18} aria-hidden="true" />
              <span>
                <strong>Revivre ici &amp; garder {summary.score.toLocaleString('fr-FR')} pts</strong>
                <small>
                  {topScore > summary.score
                    ? `À ${gapToKing.toLocaleString('fr-FR')} pts du Roi du quartier · Pub courte`
                    : 'Seconde chance immédiate · Pub courte'}
                </small>
              </span>
            </button>
          )}

          <div className="gameover-share-actions">
            <button
              type="button"
              className="btn-primary"
              onClick={handleChallengeShare}
            >
              {copiedChallenge ? <Check size={17} aria-hidden="true" /> : <Swords size={17} aria-hidden="true" />}
              <span>
                {copiedChallenge ? 'Lien de défi copié !' : 'Défier un pote sur cette rue'}
              </span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={handleDownloadCard}
            >
              <Download size={16} aria-hidden="true" />
              <span>Télécharger ma carte</span>
            </button>
          </div>

          {/* 1-field local leaderboard (no sign-up!) */}
          <section className="leaderboard-box" aria-labelledby="lb-title">
            <div className="lb-title-row">
              <Crown size={15} className="crown-icon" aria-hidden="true" />
              <h3 id="lb-title">Roi de {summary.zone.zoneName} (72h)</h3>
            </div>

            {submittedRank === null ? (
              <form className="lb-form" onSubmit={handleSubmitScore}>
                <input
                  type="text"
                  maxLength={16}
                  placeholder="Ton pseudo (sans compte)"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value);
                    setLbError(null);
                  }}
                  aria-label="Pseudo pour le classement du quartier"
                />
                <button type="submit" className="btn-secondary" disabled={submitting}>
                  <Trophy size={14} aria-hidden="true" />
                  <span>{submitting ? '…' : 'Graver'}</span>
                </button>
              </form>
            ) : (
              <div className="lb-confirmed" role="status">
                Score enregistré · Tu es #{submittedRank} dans ce quartier !
              </div>
            )}

            {lbError && (
              <p className="inline-error" role="alert">
                {lbError}
              </p>
            )}

            {leaderboard.length > 0 ? (
              <ol className="lb-list">
                {leaderboard.slice(0, 5).map((entry, idx) => (
                  <li key={entry.id}>
                    <span className="lb-rank">#{idx + 1}</span>
                    <span className="lb-nick">{entry.nickname}</span>
                    <span className="lb-pct">{entry.percentEaten}%</span>
                    <strong className="lb-pts">{entry.score.toLocaleString('fr-FR')}</strong>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="lb-empty">
                Aucun roi encore sur ce quartier. Sois le premier à graver ton score !
              </p>
            )}
          </section>

          <div className="gameover-footer-actions">
            <button type="button" className="btn-secondary" onClick={onReplay}>
              <RotateCcw size={15} aria-hidden="true" />
              <span>Rejouer</span>
            </button>
            <button type="button" className="btn-ghost" onClick={onChangeZone}>
              <MapPin size={15} aria-hidden="true" />
              <span>Changer de quartier</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
