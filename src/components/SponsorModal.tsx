import { useEffect, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, Sparkles, X } from 'lucide-react';
import { createSponsoredPoi, fetchSponsoredPois } from '../services/api';
import type { MapPoi, SponsoredMeta, ZoneInfo } from '../types';

interface SponsorModalProps {
  open: boolean;
  zone: ZoneInfo | null;
  pois: MapPoi[];
  onClose: () => void;
  onCreated: () => void;
}

const NEON_COLORS = [
  { hex: '#00D67D', label: 'Vert Café' },
  { hex: '#FFC72C', label: 'Or Arcade' },
  { hex: '#FF2E63', label: 'Rose Turbo' },
  { hex: '#00E5FF', label: 'Cyan Néon' },
  { hex: '#C77DFF', label: 'Violet Flash' },
];

export function SponsorModal({ open, zone, pois, onClose, onCreated }: SponsorModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string>('custom');
  const [brandName, setBrandName] = useState('Boulangerie du Coin');
  const [color, setColor] = useState('#00D67D');
  const [bonusType, setBonusType] = useState<'speed_fright' | 'fright' | 'combo'>('speed_fright');
  const [bonusLabel, setBonusLabel] = useState('Super-Bonus Caféine x2');
  const [promoText, setPromoText] = useState('-10% sur ton espresso · Code : MUNCHLOCAL');
  const [promoCode, setPromoCode] = useState('MUNCHLOCAL');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sponsors, setSponsors] = useState<SponsoredMeta[]>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      setError(null);
      setSuccessMsg(null);
      fetchSponsoredPois()
        .then(setSponsors)
        .catch(() => {});
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Safari fallback for declarative light-dismiss <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const handleSelectPoi = (poiId: string) => {
    setSelectedPoiId(poiId);
    const hit = pois.find((p) => p.id === poiId);
    if (hit) {
      setBrandName(hit.name.slice(0, 32));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const chosenPoi = pois.find((p) => p.id === selectedPoiId);
    const targetLat = chosenPoi?.lat ?? zone?.lat ?? 48.8698;
    const targetLng = chosenPoi?.lng ?? zone?.lng ?? 2.3078;

    setSaving(true);
    try {
      const res = await createSponsoredPoi({
        brandName,
        color,
        bonusLabel,
        bonusType,
        promoText,
        promoCode,
        lat: targetLat,
        lng: targetLng,
        poiId: chosenPoi?.id || null,
        matchName: chosenPoi ? chosenPoi.name : null,
      });
      setSponsors(res.sponsors);
      setSuccessMsg(`« ${res.sponsor.brandName} » brille maintenant sur la carte !`);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’activer ce sponsor.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="arcade-dialog sponsor-dialog"
      aria-labelledby="sponsor-modal-title"
      onClose={() => onClose()}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="sponsor-modal-inner">
        <header className="sponsor-modal-head">
          <div>
            <span className="sponsor-tier-pill">
              <Sparkles size={13} aria-hidden="true" />
              <span>Self-Serve 19 €/mois · Zéro commercial</span>
            </span>
            <h1 id="sponsor-modal-title">Sponsoriser un lieu sur la carte</h1>
            <p>
              Transforme ton commerce local en Super-Bonus néon avec code promo interactif
              {zone ? ` à ${zone.zoneName}` : ''}.
            </p>
          </div>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Fermer la fenêtre de sponsorisation"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <form className="sponsor-form" onSubmit={handleSubmit}>
          {pois.length > 0 && (
            <label className="field-block">
              <span>Choisir un commerce réel du quartier</span>
              <select
                value={selectedPoiId}
                onChange={(e) => handleSelectPoi(e.target.value)}
              >
                <option value="custom">Nouveau lieu / centre du quartier</option>
                {pois.map((poi) => (
                  <option key={poi.id} value={poi.id}>
                    {poi.name} ({poi.category})
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="field-grid-2">
            <label className="field-block">
              <span>Nom de la marque / boutique</span>
              <input
                type="text"
                required
                maxLength={32}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ex. Café de la Gare"
              />
            </label>

            <label className="field-block">
              <span>Pouvoir déclenché</span>
              <select
                value={bonusType}
                onChange={(e) => {
                  const val = e.target.value as 'speed_fright' | 'fright' | 'combo';
                  setBonusType(val);
                  if (val === 'speed_fright') setBonusLabel('Super-Bonus Caféine x2');
                  if (val === 'fright') setBonusLabel('Mode Chasseur Néon');
                  if (val === 'combo') setBonusLabel('Super Combo x3');
                }}
              >
                <option value="speed_fright">Vitesse x1.45 + Chasse (9s)</option>
                <option value="fright">Fantômes mangeables (9s)</option>
                <option value="combo">Double Combo points (10s)</option>
              </select>
            </label>
          </div>

          <label className="field-block">
            <span>Nom affiché du bonus</span>
            <input
              type="text"
              maxLength={38}
              value={bonusLabel}
              onChange={(e) => setBonusLabel(e.target.value)}
            />
          </label>

          <div className="field-grid-2">
            <label className="field-block">
              <span>Message promo (pop-up joueur)</span>
              <input
                type="text"
                maxLength={90}
                value={promoText}
                onChange={(e) => setPromoText(e.target.value)}
              />
            </label>

            <label className="field-block">
              <span>Code promo</span>
              <input
                type="text"
                maxLength={20}
                value={promoCode}
                onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              />
            </label>
          </div>

          <div className="field-block">
            <span>Couleur néon sur la carte</span>
            <div className="swatch-row">
              {NEON_COLORS.map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  className={`color-swatch ${color === swatch.hex ? 'swatch-active' : ''}`}
                  style={{ backgroundColor: swatch.hex }}
                  aria-label={swatch.label}
                  onClick={() => setColor(swatch.hex)}
                />
              ))}
            </div>
          </div>

          {error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

          {successMsg && (
            <div className="success-banner" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{successMsg}</span>
            </div>
          )}

          <div className="sponsor-submit-row">
            <button type="submit" className="btn-primary" disabled={saving}>
              <Sparkles size={16} aria-hidden="true" />
              <span>{saving ? 'Activation…' : 'Activer en démo sur la carte'}</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => dialogRef.current?.close()}
            >
              Fermer
            </button>
          </div>
        </form>

        <section className="roi-section" aria-labelledby="roi-title">
          <div className="lb-title-row">
            <BarChart3 size={15} aria-hidden="true" />
            <h2 id="roi-title">Spots sponsorisés actifs &amp; stats ROI</h2>
          </div>
          <div className="roi-list">
            {sponsors.slice(0, 6).map((sp) => (
              <div key={sp.id} className="roi-row">
                <span className="roi-dot" style={{ backgroundColor: sp.color }} aria-hidden="true" />
                <div className="roi-info">
                  <strong>{sp.brandName}</strong>
                  <small>{sp.bonusLabel} · {sp.plan}</small>
                </div>
                <div className="roi-stats">
                  <span>{sp.impressions} vues</span>
                  <strong>{sp.pickups} récup.</strong>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </dialog>
  );
}
