import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, Lock, LogOut, RefreshCw, Trash2, X } from 'lucide-react';
import { approveAdminLead, deleteAdminLead, fetchAdminLeads } from '../services/api';
import type { SponsorLeadRecord } from '../types';

interface AdminLeadsModalProps {
  open: boolean;
  onClose: () => void;
  onApproved: () => void;
}

const SESSION_KEY = 'mm_founder_key';

export function AdminLeadsModal({ open, onClose, onApproved }: AdminLeadsModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [adminKeyInput, setAdminKeyInput] = useState('');
  const [activeKey, setActiveKey] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem(SESSION_KEY) || '';
    } catch {
      return '';
    }
  });
  const [leads, setLeads] = useState<SponsorLeadRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const loadLeads = useCallback(async (key: string) => {
    setLoading(true);
    setError(null);
    try {
      const rows = await fetchAdminLeads(key);
      setLeads(rows);
      setActiveKey(key);
      try {
        window.sessionStorage.setItem(SESSION_KEY, key);
      } catch {
        // ignore sessionStorage restrictions
      }
    } catch (err) {
      setLeads([]);
      setError(err instanceof Error ? err.message : 'Accès refusé.');
      if ((err instanceof Error && /401|invalide/i.test(err.message))) {
        setActiveKey('');
        try {
          window.sessionStorage.removeItem(SESSION_KEY);
        } catch {
          // ignore
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      if (activeKey) {
        loadLeads(activeKey);
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, activeKey, loadLeads]);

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

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = adminKeyInput.trim();
    if (!trimmed) {
      setError('Entre ta clé fondateur.');
      return;
    }
    loadLeads(trimmed);
  };

  const handleLogout = () => {
    setActiveKey('');
    setAdminKeyInput('');
    setLeads([]);
    setError(null);
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  };

  const handleApprove = async (leadId: string) => {
    setActionBusy(leadId);
    setError(null);
    try {
      await approveAdminLead(activeKey, leadId);
      await loadLeads(activeKey);
      onApproved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Activation impossible.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleDelete = async (leadId: string) => {
    setActionBusy(leadId);
    setError(null);
    try {
      await deleteAdminLead(activeKey, leadId);
      setLeads((prev) => prev.filter((l) => l.id !== leadId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleExportCsv = () => {
    const header = ['Date', 'Marque', 'Quartier', 'Contact', 'Promo', 'Code', 'Statut'];
    const escapeCell = (v: string) => `"${String(v || '').replace(/"/g, '""')}"`;
    const rows = leads.map((l) =>
      [
        new Date(l.createdAt).toISOString(),
        l.brandName,
        l.zoneName,
        l.contact,
        l.promoText,
        l.promoCode,
        l.status,
      ]
        .map(escapeCell)
        .join(','),
    );
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `mapmuncher-pionniers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const waitingCount = leads.filter((l) => l.status !== 'approved').length;
  const approvedCount = leads.filter((l) => l.status === 'approved').length;

  return (
    <dialog
      ref={dialogRef}
      className="arcade-dialog admin-dialog"
      aria-labelledby="admin-modal-title"
      onClose={() => onClose()}
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="sponsor-modal-inner">
        <header className="sponsor-modal-head">
          <div>
            <span className="sponsor-tier-pill">
              <Lock size={13} aria-hidden="true" />
              <span>Espace Fondateur · Privé</span>
            </span>
            <h1 id="admin-modal-title">Liste d’attente Sponsors Pionniers</h1>
            <p>Consulte les commerces inscrits, exporte en CSV ou active-les en 1 clic.</p>
          </div>
          <button
            type="button"
            className="hud-icon-btn"
            aria-label="Fermer l'espace fondateur"
            onClick={() => dialogRef.current?.close()}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {error && (
          <div className="error-banner" role="alert">
            {error}
          </div>
        )}

        {!activeKey ? (
          <form className="sponsor-form" onSubmit={handleLogin}>
            <label className="field-block">
              <span>Clé fondateur</span>
              <input
                type="password"
                value={adminKeyInput}
                onChange={(e) => setAdminKeyInput(e.target.value)}
                placeholder="Entre ta clé d’accès privée"
                autoComplete="current-password"
              />
            </label>
            <div className="sponsor-submit-row">
              <button type="submit" className="btn-primary" disabled={loading}>
                <Lock size={15} aria-hidden="true" />
                <span>{loading ? 'Vérification…' : 'Ouvrir la liste d’attente'}</span>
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
        ) : (
          <div className="admin-body">
            <div className="admin-toolbar">
              <div className="admin-counts">
                <strong>{leads.length}</strong> total ·{' '}
                <span>{waitingCount} en attente</span> ·{' '}
                <span className="text-green">{approvedCount} actifs</span>
              </div>
              <div className="admin-actions">
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  disabled={loading}
                  onClick={() => loadLeads(activeKey)}
                >
                  <RefreshCw size={14} aria-hidden="true" />
                  <span>Actualiser</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary btn-compact"
                  disabled={leads.length === 0}
                  onClick={handleExportCsv}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>Exporter CSV</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost btn-compact"
                  onClick={handleLogout}
                >
                  <LogOut size={14} aria-hidden="true" />
                  <span>Déconnexion</span>
                </button>
              </div>
            </div>

            {loading && leads.length === 0 ? (
              <p className="lb-empty">Chargement de la liste d’attente…</p>
            ) : leads.length === 0 ? (
              <p className="lb-empty">
                Aucune demande pour le moment. Partage MapMuncher à tes commerces locaux !
              </p>
            ) : (
              <div className="lead-list">
                {leads.map((lead) => (
                  <article key={lead.id} className="lead-card">
                    <div className="lead-card-top">
                      <span
                        className="roi-dot"
                        style={{ backgroundColor: lead.color }}
                        aria-hidden="true"
                      />
                      <strong>{lead.brandName}</strong>
                      <span
                        className={`lead-status-pill ${
                          lead.status === 'approved' ? 'lead-approved' : 'lead-waiting'
                        }`}
                      >
                        {lead.status === 'approved' ? 'Actif' : 'En attente'}
                      </span>
                      <small className="lead-date">
                        {new Date(lead.createdAt).toLocaleDateString('fr-FR')}
                      </small>
                    </div>
                    <div className="lead-meta">
                      <span>{lead.zoneName}</span>
                      <span>·</span>
                      <strong>{lead.contact}</strong>
                    </div>
                    <div className="lead-promo">
                      <span>{lead.promoText}</span>
                      <code>{lead.promoCode}</code>
                    </div>
                    <div className="lead-card-actions">
                      {lead.status !== 'approved' && (
                        <button
                          type="button"
                          className="btn-primary btn-compact"
                          disabled={actionBusy === lead.id}
                          onClick={() => handleApprove(lead.id)}
                        >
                          <CheckCircle2 size={14} aria-hidden="true" />
                          <span>Activer en live</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-ghost btn-compact"
                        aria-label={`Supprimer ${lead.brandName}`}
                        disabled={actionBusy === lead.id}
                        onClick={() => handleDelete(lead.id)}
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>Supprimer</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </dialog>
  );
}
