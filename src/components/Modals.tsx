import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, ExternalLink, QrCode, Server, X } from 'lucide-react';
import { OsrmHealthStatus, OsrmSettings, StoreRecord, VehicleConfig } from '../types';

/* ── Vehicle Selector Modal (Polygon Lasso & Single Store Reassign) ── */
interface TransferModalProps {
  open: boolean;
  onClose: () => void;
  storeCount: number;
  label?: string;
  clusters: StoreRecord[][];
  vehicleConfigs: VehicleConfig[];
  vehicleColors: string[];
  excludeVehicleIdx?: number | null;
  onSelectTarget: (targetIdx: number) => void;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  open,
  onClose,
  storeCount,
  label,
  clusters,
  vehicleConfigs,
  vehicleColors,
  excludeVehicleIdx,
  onSelectTarget,
}) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal-box sm">
        <div className="modal-head">
          <h2>Transfer {storeCount > 1 ? `${storeCount} Stores` : 'Store'}</h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          {label && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.4 }}>{label}</div>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 340, overflowY: 'auto' }}>
            {clusters.map((c, idx) => {
              if (excludeVehicleIdx === idx) return null;
              const color = vehicleColors[idx] ?? '#38bdf8';
              const vName = vehicleConfigs[idx]?.name ?? `V${idx + 1}`;
              return (
                <button
                  key={idx}
                  className="btn"
                  style={{
                    justifyContent: 'space-between',
                    background: 'var(--bg-card)',
                    border: `1.5px solid ${color}`,
                    color: 'var(--text-main)',
                    padding: '10px 12px',
                  }}
                  onClick={() => onSelectTarget(idx)}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <span
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        background: color,
                        display: 'inline-block',
                      }}
                    />
                    <strong>{vName}</strong>
                  </span>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                    {c.length} bills
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
};

/* ── Local / Self-Hosted OSRM Server Settings Modal ── */
interface ServerSettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: OsrmSettings;
  health: OsrmHealthStatus;
  onSaveAndTest: (next: OsrmSettings) => void;
}

export const ServerSettingsModal: React.FC<ServerSettingsModalProps> = ({
  open,
  onClose,
  settings,
  health,
  onSaveAndTest,
}) => {
  const [url, setUrl] = useState(settings.url);
  const [allowFallback, setAllowFallback] = useState(settings.allowOfflineFallback);
  const [avgSpeed, setAvgSpeed] = useState(settings.avgSpeedKmh);
  const [winding, setWinding] = useState(settings.roadWindingFactor);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setUrl(settings.url);
      setAllowFallback(settings.allowOfflineFallback);
      setAvgSpeed(settings.avgSpeedKmh);
      setWinding(settings.roadWindingFactor);
      setError('');
    }
  }, [open, settings]);

  if (!open) return null;

  const handleSave = () => {
    if (/project-osrm\.org/i.test(url)) {
      setError('Public OSRM is blocked by design. Enter your Local / Self-Hosted OSRM URL.');
      return;
    }
    onSaveAndTest({
      url: url.trim().replace(/\/+$/, ''),
      strictLocalOnly: true,
      allowOfflineFallback: allowFallback,
      avgSpeedKmh: Math.max(5, Number(avgSpeed) || 28),
      roadWindingFactor: Math.max(1, Number(winding) || 1.3),
    });
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box sm">
        <div className="modal-head">
          <h2>
            <Server size={17} color="#38bdf8" /> Local OSRM Server Settings
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div
            style={{
              padding: 10,
              borderRadius: 10,
              background:
                health.state === 'online'
                  ? 'rgba(16, 185, 129, 0.14)'
                  : 'rgba(245, 158, 11, 0.14)',
              border: `1px solid ${
                health.state === 'online' ? 'rgba(16, 185, 129, 0.45)' : 'rgba(245, 158, 11, 0.45)'
              }`,
              fontSize: 11.5,
              color: health.state === 'online' ? 'var(--emerald)' : 'var(--amber)',
            }}
          >
            <strong>Status:</strong> {health.message}
          </div>

          <div>
            <label className="field-label">Local / Self-Hosted OSRM URL (No Public OSRM)</label>
            <input
              type="text"
              className="input mono"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError('');
              }}
              placeholder="http://127.0.0.1:5001"
            />
            {error && (
              <div style={{ fontSize: 11, color: '#fda4af', marginTop: 4 }}>{error}</div>
            )}
            <div style={{ fontSize: 10.5, color: '#94a3b8', marginTop: 4, lineHeight: 1.4 }}>
              Use <code className="mono">http://127.0.0.1:5001</code> when running Docker on this
              PC, or your Cloudflare Tunnel / VPS HTTPS URL for GitHub Pages mobile access.
            </div>
          </div>

          <div className="grid-2">
            <div>
              <label className="field-label">Offline Avg Speed (km/h)</label>
              <input
                type="number"
                className="input mono"
                min={5}
                max={100}
                value={avgSpeed}
                onChange={(e) => setAvgSpeed(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="field-label">Road Winding Factor</label>
              <input
                type="number"
                className="input mono"
                step={0.05}
                min={1}
                max={2.5}
                value={winding}
                onChange={(e) => setWinding(Number(e.target.value))}
              />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={allowFallback}
              onChange={(e) => setAllowFallback(e.target.checked)}
              style={{ accentColor: '#38bdf8' }}
            />
            Use Haversine × {winding} fallback estimate if Local OSRM is unreachable
          </label>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
          <button className="btn btn-primary" onClick={handleSave}>
            Save & Test Connection
          </button>
        </div>
      </div>
    </div>
  );
};

/* ── Serverless Driver Share QR Modal (Offline QRCode generation!) ── */
interface ShareQrModalProps {
  open: boolean;
  onClose: () => void;
  vehicleName: string;
  driverUrl: string;
  stopCount: number;
}

export const ShareQrModal: React.FC<ShareQrModalProps> = ({
  open,
  onClose,
  vehicleName,
  driverUrl,
  stopCount,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !driverUrl) return;
    QRCode.toDataURL(driverUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'L',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [open, driverUrl]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(driverUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = driverUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box sm">
        <div className="modal-head">
          <h2>
            <QrCode size={17} color="#38bdf8" /> Driver Link — {vehicleName}
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body" style={{ alignItems: 'center', textAlign: 'center' }}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Short route link for <strong>{stopCount} stops</strong>. Scan on the driver&apos;s phone
            for live GPS tracking and Green/Red visit status.
          </div>

          {qrDataUrl ? (
            <div style={{ background: '#fff', padding: 10, borderRadius: 12 }}>
              <img src={qrDataUrl} alt="Driver QR" style={{ width: 220, height: 220, display: 'block' }} />
            </div>
          ) : (
            <div style={{ fontSize: 11, color: 'var(--amber)', padding: 14 }}>
              Route URL is too long for a single QR code — share the link via Copy / WhatsApp below.
            </div>
          )}

          <div
            className="mono"
            style={{
              width: '100%',
              padding: 8,
              background: 'var(--bg-card)',
              border: '1px dashed rgba(56, 189, 248, 0.5)',
              borderRadius: 8,
              fontSize: 9.5,
              color: 'var(--text-main)',
              maxHeight: 72,
              overflowY: 'auto',
              wordBreak: 'break-all',
              textAlign: 'left',
            }}
          >
            {driverUrl}
          </div>

          <div className="grid-2" style={{ width: '100%' }}>
            <button className="btn btn-primary" onClick={handleCopy}>
              <Copy size={13} /> {copied ? 'Copied!' : 'Copy Link'}
            </button>
            <a
              href={driverUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-emerald"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={13} /> Open Tracker
            </a>
          </div>
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
};