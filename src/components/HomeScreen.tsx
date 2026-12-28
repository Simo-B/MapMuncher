import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Flame,
  Loader2,
  MapPin,
  Play,
  Search,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import { LEGENDARY_CITIES, type LegendaryCity } from '../data/legendaryCities';
import { searchPlaces } from '../services/api';
import type { ChallengeConfig, GeocodeResult } from '../types';

interface HomeScreenProps {
  loading: boolean;
  error: string | null;
  sponsorDemo: boolean;
  challenge: ChallengeConfig | null;
  onToggleSponsorDemo: (next: boolean) => void;
  onStartLocation: (loc: { lat: number; lng: number; name?: string }) => void;
  onOpenSponsorModal: () => void;
  onOpenAdmin: () => void;
  onClearError: () => void;
}

export function HomeScreen({
  loading,
  error,
  sponsorDemo,
  challenge,
  onToggleSponsorDemo,
  onStartLocation,
  onOpenSponsorModal,
  onOpenAdmin,
  onClearError,
}: HomeScreenProps) {
  const [query, setQuery] = useState(challenge?.name || '');
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [geoLoading, setGeoLoading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const list = await searchPlaces(trimmed, controller.signal);
        setResults(list);
        setShowDropdown(true);
      } catch (err) {
        if ((err as { name?: string }).name !== 'AbortError') {
          setResults([]);
        }
      } finally {
        setSearching(false);
      }
    }, 240);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    if (challenge && query.trim() === challenge.name) {
      onStartLocation({ lat: challenge.lat, lng: challenge.lng, name: challenge.name });
      return;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      setLocalError('Tape une rue, un quartier ou clique sur une ville légendaire.');
      return;
    }

    if (results.length > 0) {
      const pick = results[0];
      setShowDropdown(false);
      onStartLocation({ lat: pick.lat, lng: pick.lng, name: pick.name });
      return;
    }

    setSearching(true);
    try {
      const list = await searchPlaces(trimmed);
      if (list.length === 0) {
        setLocalError(`Aucun lieu trouvé pour « ${trimmed} ». Essaie une ville ou une avenue.`);
        return;
      }
      const pick = list[0];
      setShowDropdown(false);
      onStartLocation({ lat: pick.lat, lng: pick.lng, name: pick.name });
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Erreur lors de la recherche de ce lieu.',
      );
    } finally {
      setSearching(false);
    }
  };

  const handleGeolocate = () => {
    setLocalError(null);
    onClearError();
    if (!navigator.geolocation) {
      setLocalError('La géolocalisation n’est pas disponible sur cet appareil.');
      return;
    }
    setGeoLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoLoading(false);
        onStartLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        setGeoLoading(false);
        setLocalError(
          'Position refusée ou indisponible. Tape ta rue ou choisis une ville légendaire.',
        );
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 },
    );
  };

  const handlePickCity = (city: LegendaryCity) => {
    setLocalError(null);
    onClearError();
    setQuery(`${city.label}, ${city.city}`);
    setShowDropdown(false);
    onStartLocation({ lat: city.lat, lng: city.lng, name: `${city.label}, ${city.city}` });
  };

  const displayedError = localError || error;

  return (
    <main className="home-screen">
      <div className="home-radar-bg" aria-hidden="true" />
      <div className="home-content">
        <header className="brand-header">
          <div className="brand-pill">
            <span className="brand-dot" aria-hidden="true" />
            <span>Arcade sur vraies rues · Zéro inscription</span>
          </div>
          <div className="brand-title-row">
            <span className="pac-glyph" aria-hidden="true" />
            <h1 className="brand-title">MapMuncher</h1>
          </div>
          <p className="brand-subtitle">
            Transforme ton quartier en labyrinthe néon jouable en 3 secondes.
          </p>
        </header>

        {challenge && (
          <section className="challenge-banner" aria-label="Défi reçu">
            <Swords size={18} aria-hidden="true" />
            <div className="challenge-banner-text">
              <strong>
                Défi de {challenge.challenger || 'un pote'} sur {challenge.name}
              </strong>
              <span>
                Score à battre : {challenge.target.toLocaleString('fr-FR')} pts
              </span>
            </div>
            <button
              type="button"
              className="challenge-accept-btn"
              disabled={loading}
              onClick={() =>
                onStartLocation({
                  lat: challenge.lat,
                  lng: challenge.lng,
                  name: challenge.name,
                })
              }
            >
              Relever
            </button>
          </section>
        )}

        <form className="search-panel" onSubmit={handleSubmit} noValidate>
          <div className="search-row" ref={searchBoxRef}>
            <div className="search-input-wrap">
              <Search size={18} className="search-icon" aria-hidden="true" />
              <input
                type="search"
                className="search-input"
                placeholder="Tape ta rue ou ta ville (ex. Rue de Rivoli, Lyon…)"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setShowDropdown(true);
                  setLocalError(null);
                  onClearError();
                }}
                onFocus={() => {
                  if (results.length > 0) setShowDropdown(true);
                }}
                aria-label="Rechercher une rue ou une ville"
                autoComplete="off"
              />
              {searching && (
                <Loader2 size={16} className="search-spinner spin" aria-hidden="true" />
              )}
            </div>

            <button
              type="submit"
              className="btn-primary play-btn"
              disabled={loading || geoLoading}
            >
              {loading ? (
                <>
                  <Loader2 size={18} className="spin" aria-hidden="true" />
                  <span>Chargement…</span>
                </>
              ) : (
                <>
                  <Play size={18} fill="currentColor" aria-hidden="true" />
                  <span>JOUER</span>
                </>
              )}
            </button>

            {showDropdown && results.length > 0 && (
              <ul className="autocomplete-list" role="listbox" aria-label="Suggestions de lieux">
                {results.map((item) => (
                  <li key={`${item.lat}_${item.lng}_${item.name}`}>
                    <button
                      type="button"
                      className="autocomplete-item"
                      onClick={() => {
                        setQuery(item.name);
                        setShowDropdown(false);
                        onStartLocation({ lat: item.lat, lng: item.lng, name: item.name });
                      }}
                    >
                      <MapPin size={15} aria-hidden="true" />
                      <span className="autocomplete-text">
                        <strong>{item.name}</strong>
                        {item.subtitle && <small>{item.subtitle}</small>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="quick-actions-row">
            <button
              type="button"
              className="btn-secondary geo-btn"
              disabled={loading || geoLoading}
              onClick={handleGeolocate}
            >
              {geoLoading ? (
                <Loader2 size={16} className="spin" aria-hidden="true" />
              ) : (
                <Crosshair size={16} aria-hidden="true" />
              )}
              <span>Mon quartier</span>
            </button>
            <span className="quick-hint">
              Flèches / ZQSD sur PC · Swipe tactile sur mobile
            </span>
          </div>

          {displayedError && (
            <div className="error-banner" role="alert">
              {displayedError}
            </div>
          )}
        </form>

        <section className="cities-section" aria-labelledby="cities-title">
          <div className="section-label" id="cities-title">
            <Flame size={15} aria-hidden="true" />
            <span>Villes Légendaires (1 clic)</span>
          </div>
          <div className="cities-grid">
            {LEGENDARY_CITIES.map((city) => (
              <button
                key={city.id}
                type="button"
                className="city-chip"
                disabled={loading}
                onClick={() => handlePickCity(city)}
              >
                <span className="city-chip-main">
                  <strong>{city.label}</strong>
                  <small>{city.city}</small>
                </span>
                <span className="city-chip-vibe">{city.vibe}</span>
              </button>
            ))}
          </div>
        </section>

        <footer className="home-footer">
          <label className="demo-toggle">
            <input
              type="checkbox"
              checked={sponsorDemo}
              onChange={(e) => onToggleSponsorDemo(e.target.checked)}
            />
            <Zap size={14} aria-hidden="true" />
            <span>Mode Démo Sponsors (ex. Starbucks)</span>
          </label>

          <div className="footer-right-actions">
            <button
              type="button"
              className="sponsor-link-btn"
              onClick={onOpenSponsorModal}
            >
              <Sparkles size={14} aria-hidden="true" />
              <span>Devenir Sponsor Pionnier · 1er mois offert</span>
            </button>
            <button
              type="button"
              className="founder-link-btn"
              onClick={onOpenAdmin}
            >
              Fondateur
            </button>
          </div>
        </footer>
      </div>
    </main>
  );
}
