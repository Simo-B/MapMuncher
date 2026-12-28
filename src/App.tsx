import { useCallback, useEffect, useState } from 'react';
import { AdminLeadsModal } from './components/AdminLeadsModal';
import { GameView } from './components/GameView';
import { HomeScreen } from './components/HomeScreen';
import { SponsorModal } from './components/SponsorModal';
import { fetchNeighborhoodMap } from './services/api';
import type { ChallengeConfig, LeaderboardEntry, MapPayload } from './types';

function readChallengeFromUrl(): ChallengeConfig | null {
  const params = new URLSearchParams(window.location.search);
  const lat = Number(params.get('lat'));
  const lng = Number(params.get('lng'));
  const target = Number(params.get('target'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  if (!Number.isFinite(target) || target <= 0) {
    return null;
  }
  return {
    lat,
    lng,
    name: (params.get('name') || 'Quartier défié').slice(0, 60),
    target: Math.round(target),
    challenger: params.get('challenger')?.slice(0, 16) || undefined,
  };
}

export function App() {
  const [challenge] = useState<ChallengeConfig | null>(() => readChallengeFromUrl());
  const [payload, setPayload] = useState<MapPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sponsorDemo, setSponsorDemo] = useState(true);
  const [sponsorModalOpen, setSponsorModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);

  const loadZone = useCallback(
    async (loc: { lat: number; lng: number; name?: string }, overrideSponsorDemo?: boolean) => {
      setLoading(true);
      setError(null);
      try {
        const data = await fetchNeighborhoodMap({
          lat: loc.lat,
          lng: loc.lng,
          name: loc.name,
          sponsorDemo: overrideSponsorDemo ?? sponsorDemo,
        });
        setPayload(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de charger les rues de ce quartier.',
        );
      } finally {
        setLoading(false);
      }
    },
    [sponsorDemo],
  );

  const handleSponsorUpdated = () => {
    if (payload) {
      loadZone({
        lat: payload.zone.lat,
        lng: payload.zone.lng,
        name: payload.zone.zoneName,
      });
    }
  };

  const handleLeaderboardUpdated = (entries: LeaderboardEntry[]) => {
    setPayload((prev) => (prev ? { ...prev, leaderboard: entries } : prev));
  };

  useEffect(() => {
    if (!payload) return;
    document.title = `MapMuncher · ${payload.zone.zoneName}`;
    return () => {
      document.title = 'MapMuncher — Mange les rues de ton quartier';
    };
  }, [payload]);

  return (
    <>
      {payload ? (
        <GameView
          payload={payload}
          challenge={challenge}
          paused={sponsorModalOpen || adminModalOpen}
          onExitHome={() => setPayload(null)}
          onOpenSponsorModal={() => setSponsorModalOpen(true)}
          onLeaderboardUpdated={handleLeaderboardUpdated}
        />
      ) : (
        <HomeScreen
          loading={loading}
          error={error}
          sponsorDemo={sponsorDemo}
          challenge={challenge}
          onToggleSponsorDemo={(next) => setSponsorDemo(next)}
          onStartLocation={(loc) => loadZone(loc)}
          onOpenSponsorModal={() => setSponsorModalOpen(true)}
          onOpenAdmin={() => setAdminModalOpen(true)}
          onClearError={() => setError(null)}
        />
      )}

      <SponsorModal
        open={sponsorModalOpen}
        zone={payload?.zone || null}
        pois={payload?.graph.pois || []}
        onClose={() => setSponsorModalOpen(false)}
        onCreated={handleSponsorUpdated}
        onOpenAdmin={() => setAdminModalOpen(true)}
      />

      <AdminLeadsModal
        open={adminModalOpen}
        onClose={() => setAdminModalOpen(false)}
        onApproved={handleSponsorUpdated}
      />
    </>
  );
}

export default App;
