import { useEffect, useRef, useState } from 'react';
import { BarChart3, CheckCircle2, Lock, Sparkles, Users, X } from 'lucide-react';
import {
  fetchSponsoredPois,
  fetchSponsorLeadStats,
  submitSponsorLead,
} from '../services/api';
import type { MapPoi, SponsoredMeta, SponsorLeadStats, ZoneInfo } from '../types';

interface SponsorModalProps {
  open: boolean;
  zone: ZoneInfo | null;
  pois: MapPoi[];
  onClose: () => void;
  onCreated: () => void;
  onOpenAdmin: () => void;
}

const NEON_COLORS = [
  { hex: '#00D67D', label: 'Vert Café' },
  { hex: '#FFC72C', label: 'Or Arcade' },
  { hex: '#FF2E63', label: 'Rose Turbo' },
  { hex: '#00E5FF', label: 'Cyan Néon' },
  { hex: '#C77DFF', label: 'Violet Flash' },
];

export function SponsorModal({
  open,
  zone,
  pois,
  onClose,
  onCreated,
  onOpenAdmin,
}: SponsorModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string>('custom');
  const [brandName, setBrandName] = useState('');
  const [contact, setContact] = useState('');
  const [zoneInput, setZoneInput] = useState(zone?.zoneName || 'Paris');
  const [color, setColor] = useState('#00D67D');
  const [bonusType, setBonusType] = useState<'speed_fright' | 'fright' | 'combo'>('speed_fright');
  const [bonusLabel, setBonusLabel] = useState('Super-Bonus Caféine x2');
  const [promoText, setPromoText] = useState('-10% sur ton espresso · Code : PIONNIER');
  const [promoCode, setPromoCode] = useState('PIONNIER');
  const [activatePreview, setActivatePreview] = useState(true);
  const [honeypot, setHoneypot] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [sponsors, setSponsors] = useState<SponsoredMeta[]>([]);
  const [leadStats, setLeadStats] = useState<SponsorLeadStats | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) dialog.showModal();
      setError(null);
      setSuccessMsg(null);
      if (zone?.zoneName) setZoneInput(zone.zoneName);
      fetchSponsoredPois()
        .then(setSponsors)
        .catch(() => {});
      fetchSponsorLeadStats(zone?.zoneKey)
        .then(setLeadStats)
        .catch(() => {});
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, zone?.zoneKey, zone?.zoneName]);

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

    if (brandName.trim().length < 2) {
      setError('Indique le nom de ton commerce ou de ta marque.');
      return;
    }
    if (contact.trim().length < 3) {
      setError('Ajoute un email, un @Instagram ou un numéro pour te recontacter.');
      return;
    }

    const chosenPoi = pois.find((p) => p.id === selectedPoiId);
    const targetLat = chosenPoi?.lat ?? zone?.lat ?? 48.8698;
    const targetLng = chosenPoi?.lng ?? zone?.lng ?? 2.3078;
    const cleanZone = zoneInput.trim() || zone?.zoneName || 'Quartier';
    const zoneKey =
      zone?.zoneKey ||
      `q_${cleanZone
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .slice(0, 36)}`;

    setSaving(true);
    try {
      const res = await submitSponsorLead({
        brandName: brandName.trim(),
        contact: contact.trim(),
        zoneName: cleanZone,
        zoneKey,
        city: zone?.city || '',
        color,
        bonusLabel,
        bonusType,
        promoText,
        promoCode,
        lat: targetLat,
        lng: targetLng,
        poiId: chosenPoi?.id || null,
        matchName: chosenPoi ? chosenPoi.name : null,
        activatePreview: Boolean(zone) && activatePreview,
        website: honeypot,
      });
      setLeadStats({
        totalWaitlist: res.totalWaitlist,
        zoneWaitlist: res.zoneWaitlist,
      });
      setSuccessMsg(
        `Place réservée pour « ${res.lead.brandName} » ! (${res.totalWaitlist} commerce${res.totalWaitlist > 1 ? 's' : ''} sur la liste d’attente). On te recontacte très vite pour activer ton mois offert.`,
      );
      setBrandName('');
      setContact('');
      fetchSponsoredPois()
        .then(setSponsors)
        .catch(() => {});
      if (zone && activatePreview && res.previewSponsor) {
        onCreated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer ta demande.');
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
              <span>Offre Pionnier · 1er mois offert · 1 sponsor par rue</span>
            </span>
            <h1 id="sponsor-modal-title">Devenir Sponsor Pionnier</h1>
            <p>
              Teste ton spot néon en direct sur ta rue et réserve ta place sur la liste
              d’attente — zéro carte bancaire, zéro inscription.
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

        <div className="waitlist-pill">
          <Users size={14} aria-hidden="true" />
          <span>
            {leadStats && leadStats.totalWaitlist > 0
              ? `${leadStats.totalWaitlist} commerce${leadStats.totalWaitlist > 1 ? 's' : ''} en liste d’attente`
              : 'Places Pionniers ouvertes — sois le premier sur ta rue'}
            {leadStats && zone && leadStats.zoneWaitlist > 0
              ? ` · ${leadStats.zoneWaitlist} sur ${zone.zoneName}`
              : ''}
          </span>
        </div>

        <form className="sponsor-form" onSubmit={handleSubmit}>
          {/* Anti-spam honeypot */}
          <label className="sr-only" aria-hidden="true">
            Site web
            <input
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={honeypot}
              onChange={(e) => setHoneypot(e.target.value)}
            />
          </label>

          {pois.length > 0 && (
            <label className="field-block">
              <span>Choisir un commerce réel du quartier</span>
              <select
                value={selectedPoiId}
                onChange={(e) => handleSelectPoi(e.target.value)}
              >
                <option value="custom">Autre lieu / mon adresse</option>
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
              <span>Nom du commerce / marque *</span>
              <input
                type="text"
                required
                maxLength={36}
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="Ex. Café de la Gare"
              />
            </label>

            <label className="field-block">
              <span>Email, @Instagram ou Téléphone *</span>
              <input
                type="text"
                required
                maxLength={120}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="contact@cafedelagare.fr ou @moncafe"
              />
            </label>
          </div>

          <div className="field-grid-2">
            <label className="field-block">
              <span>Ville / Quartier visé</span>
              <input
                type="text"
                maxLength={60}
                value={zoneInput}
                onChange={(e) => setZoneInput(e.target.value)}
                placeholder="Ex. Le Marais, Paris"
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

          {zone && (
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={activatePreview}
                onChange={(e) => setActivatePreview(e.target.checked)}
              />
              <span>Tester aussi l’aperçu néon sur la carte tout de suite</span>
            </label>
          )}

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
              <span>
                {saving ? 'Envoi…' : 'Réserver mon mois offert (Liste d’attente)'}
              </span>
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
          <div className="roi-head-row">
            <div className="lb-title-row">
              <BarChart3 size={15} aria-hidden="true" />
              <h2 id="roi-title">Spots sponsorisés actifs &amp; stats ROI</h2>
            </div>
            <button
              type="button"
              className="founder-link-btn"
              onClick={() => {
                dialogRef.current?.close();
                onOpenAdmin();
              }}
            >
              <Lock size={12} aria-hidden="true" />
              <span>Accès fondateur</span>
            </button>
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
