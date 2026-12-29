import React, { useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Camera,
  ChevronRight,
  ExternalLink,
  ListOrdered,
  Navigation,
  QrCode,
  Repeat2,
  Trash2,
} from 'lucide-react';
import { CHANNEL_CAPACITY_AMOUNT } from '../constants';
import { BranchDepot, StoreRecord, VehicleConfig, VehicleMetrics } from '../types';
import { getContrastColor } from '../utils/color';
import { formatCompactINR, formatCurrencyINR, formatDurationHMS } from '../utils/geo';
import { buildGoogleMapsMultiStopUrl } from '../utils/share';

interface SummaryPanelProps {
  open: boolean;
  onClose: () => void;
  clusters: StoreRecord[][];
  vehicleConfigs: VehicleConfig[];
  vehicleColors: string[];
  vehicleMetrics: VehicleMetrics[];
  vehicleVisibility: boolean[];
  hoveredVehicleIdx: number | null;
  onHoverVehicle: (idx: number | null) => void;
  onToggleVehicleVisibility: (idx: number, visible: boolean) => void;
  onToggleAllVisibility: (visible: boolean) => void;
  onOpenDriverShare: (idx: number) => void;
  onFocusStore: (lat: number, lng: number) => void;
  onMoveStop: (vIdx: number, sIdx: number, dir: -1 | 1) => void;
  onReassignSingleStore: (vIdx: number, sIdx: number) => void;
  onDeleteStore: (vIdx: number, sIdx: number) => void;
  onDeleteVehicles: (indices: number[]) => void;
  depot: BranchDepot | null;
  flagThreshold: number;
  customerTotals: Record<string, number>;
}

export const SummaryPanel: React.FC<SummaryPanelProps> = ({
  open,
  onClose,
  clusters,
  vehicleConfigs,
  vehicleColors,
  vehicleMetrics,
  vehicleVisibility,
  hoveredVehicleIdx,
  onHoverVehicle,
  onToggleVehicleVisibility,
  onToggleAllVisibility,
  onOpenDriverShare,
  onFocusStore,
  onMoveStop,
  onReassignSingleStore,
  onDeleteStore,
  onDeleteVehicles,
  depot,
  flagThreshold,
  customerTotals,
}) => {
  const [tab, setTab] = useState<'summary' | 'stops'>('summary');
  const [selectedStopVehicle, setSelectedStopVehicle] = useState<number>(0);
  const [panelSize, setPanelSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [deleteMode, setDeleteMode] = useState(false);
  const [selectedToDelete, setSelectedToDelete] = useState<number[]>([]);
  const captureRef = useRef<HTMLDivElement>(null);

  const panelWidth = panelSize === 'sm' ? 310 : panelSize === 'lg' ? 450 : 365;

  const totalBills = clusters.reduce((s, c) => s + c.length, 0);
  const totalAmount = clusters.reduce(
    (s, c) => s + c.reduce((a, x) => a + x.netAmount, 0),
    0
  );
  const totalKm = vehicleMetrics.reduce((s, m) => s + (m?.distKm ?? 0), 0);
  const totalDurSec = vehicleMetrics.reduce((s, m) => s + (m?.durationSec ?? 0), 0);
  const activeVehicleCount = clusters.filter((c) => c.length > 0).length;
  const allVisible = vehicleVisibility.length > 0 && vehicleVisibility.every(Boolean);

  const handleCapturePng = async () => {
    if (!captureRef.current) return;
    const canvas = await html2canvas(captureRef.current, {
      backgroundColor: '#0f172a',
      scale: 2,
      useCORS: true,
    });
    canvas.toBlob((blob) => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Smart_Routing_Summary_${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      URL.revokeObjectURL(url);
    });
  };

  const activeStopCluster = clusters[selectedStopVehicle] ?? [];

  return (
    <aside
      className={`right-panel ${open ? '' : 'collapsed'}`}
      style={{ width: panelWidth }}
    >
      <div className="panel-header">
        <h3>
          <BarChart3 size={14} color="var(--accent)" />
          Fleet ({activeVehicleCount}/{clusters.length})
        </h3>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <div className="vsel-mode-pills" title="Adjust Summary Table Size">
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                className={panelSize === sz ? 'active' : ''}
                onClick={() => setPanelSize(sz)}
                style={{ padding: '2px 5px', fontSize: 9.5 }}
              >
                {sz === 'sm' ? 'S' : sz === 'md' ? 'M' : 'L'}
              </button>
            ))}
          </div>
          {clusters.length > 1 && (
            <button
              className="btn-icon"
              onClick={() => {
                setDeleteMode((d) => !d);
                setSelectedToDelete([]);
              }}
              title={deleteMode ? 'Cancel Multi-Vehicle Delete' : 'Select Multiple Vehicles to Delete'}
              style={deleteMode ? { color: '#ef4444' } : undefined}
            >
              <Trash2 size={14} />
            </button>
          )}
          {clusters.length > 0 && (
            <button
              className="btn-icon"
              onClick={handleCapturePng}
              title="Export Summary as PNG Image"
            >
              <Camera size={14} />
            </button>
          )}
          <button className="btn-icon" onClick={onClose} title="Collapse panel">
            <ChevronRight size={15} />
          </button>
        </div>
      </div>

      <div className="route-tabs">
        <button
          className={`tab-btn ${tab === 'summary' ? 'active' : ''}`}
          onClick={() => setTab('summary')}
        >
          <BarChart3 size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
          Vehicle Summary
        </button>
        <button
          className={`tab-btn ${tab === 'stops' ? 'active' : ''}`}
          onClick={() => setTab('stops')}
        >
          <ListOrdered size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
          Stop Sequence
        </button>
      </div>

      <div className="panel-scroll">
        {/* Global KPI Strip */}
        <div className="kpi-strip" style={{ fontVariantNumeric: 'tabular-nums' }}>
          <div className="kpi-card">
            <span className="kpi-lbl">Bills</span>
            <span className="kpi-val">{totalBills}</span>
          </div>
          <div className="kpi-card">
            <span className="kpi-lbl">Value</span>
            <span className="kpi-val" style={{ color: 'var(--amber)' }}>
              {formatCompactINR(totalAmount)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-lbl">Loop KM</span>
            <span className="kpi-val" style={{ color: 'var(--emerald)' }}>
              {totalKm.toFixed(1)}
            </span>
          </div>
          <div className="kpi-card">
            <span className="kpi-lbl">Time</span>
            <span className="kpi-val" style={{ fontSize: 11 }}>
              {formatDurationHMS(totalDurSec)}
            </span>
          </div>
        </div>

        {clusters.length === 0 ? (
          <div
            style={{
              textAlign: 'center',
              color: '#94a3b8',
              fontSize: 12,
              padding: '40px 16px',
              border: '1px dashed var(--border)',
              borderRadius: 12,
            }}
          >
            Upload your <strong>Branch (BRN) sheet</strong> & <strong>Stores Excel</strong>,
            then click <strong>Configure Fleet & Optimize</strong> to generate 3D Round-Trip
            routes.
          </div>
        ) : tab === 'summary' ? (
          <>
            {deleteMode && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 6,
                  padding: '6px 8px',
                  marginBottom: 6,
                  borderRadius: 8,
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  fontSize: 11,
                }}
              >
                <span style={{ color: '#dc2626', fontWeight: 700 }}>
                  Tick vehicles to delete ({selectedToDelete.length} selected)
                </span>
                <div style={{ display: 'flex', gap: 5 }}>
                  <button
                    type="button"
                    className="btn btn-rose btn-sm"
                    disabled={
                      selectedToDelete.length === 0 ||
                      selectedToDelete.length >= clusters.length
                    }
                    onClick={() => {
                      onDeleteVehicles(selectedToDelete);
                      setSelectedToDelete([]);
                      setDeleteMode(false);
                    }}
                    style={{ padding: '3px 8px', fontSize: 10.5 }}
                  >
                    Delete ({selectedToDelete.length})
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setSelectedToDelete([]);
                      setDeleteMode(false);
                    }}
                    style={{ padding: '3px 8px', fontSize: 10.5 }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
            <div ref={captureRef} className="table-wrap" style={{ flex: '0 1 auto', overflowX: 'hidden' }}>
              <table
                className="data-table"
                style={{ tableLayout: 'fixed', width: '100%', fontVariantNumeric: 'tabular-nums' }}
              >
                <thead>
                  <tr>
                    <th style={{ textAlign: 'center', width: 24 }}>
                      {deleteMode ? (
                        <span title="Select to delete">🗑</span>
                      ) : (
                        <input
                          type="checkbox"
                          checked={allVisible}
                          onChange={(e) => onToggleAllVisibility(e.target.checked)}
                          style={{ accentColor: 'var(--accent)', cursor: 'pointer' }}
                        />
                      )}
                    </th>
                  <th style={{ width: '15%' }}>Veh</th>
                  <th style={{ textAlign: 'right', width: '10%' }}>Bills</th>
                  <th style={{ textAlign: 'right', width: '25%' }}>Amt</th>
                  <th style={{ textAlign: 'right', width: '12%' }}>KM</th>
                  <th style={{ textAlign: 'right', width: '22%' }}>Time</th>
                  <th style={{ textAlign: 'center', width: '16%' }}>Drv</th>
                </tr>
              </thead>
              <tbody>
                {clusters.map((cluster, idx) => {
                  const color = vehicleColors[idx] ?? '#38bdf8';
                  const textColor = getContrastColor(color);
                  const groups = Array.from(new Set(cluster.map((s) => s.channel)));
                  const vName = vehicleConfigs[idx]?.name ?? `V${idx + 1}`;
                  const amt = cluster.reduce((s, x) => s + x.netAmount, 0);
                  let cap = CHANNEL_CAPACITY_AMOUNT.Other;
                  if (groups.includes('W')) cap = CHANNEL_CAPACITY_AMOUNT.W;
                  else if (groups.includes('LM')) cap = CHANNEL_CAPACITY_AMOUNT.LM;
                  else if (groups.includes('S')) cap = CHANNEL_CAPACITY_AMOUNT.S;
                  const occ = cap > 0 ? Math.round((amt / cap) * 100) : 0;
                  const m = vehicleMetrics[idx];
                  const isVis = vehicleVisibility[idx] ?? true;
                  const isDimmed = hoveredVehicleIdx !== null && hoveredVehicleIdx !== idx;

                  return (
                    <tr
                      key={idx}
                      className={`vehicle-row ${isDimmed ? 'dimmed' : ''}`}
                      style={{
                        backgroundColor: color,
                        color: textColor,
                      }}
                      onMouseEnter={() => onHoverVehicle(idx)}
                      onMouseLeave={() => onHoverVehicle(null)}
                      onClick={() => {
                        setSelectedStopVehicle(idx);
                        setTab('stops');
                      }}
                    >
                      <td
                        style={{ textAlign: 'center' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {deleteMode ? (
                          <input
                            type="checkbox"
                            checked={selectedToDelete.includes(idx)}
                            onChange={(e) => {
                              setSelectedToDelete((prev) =>
                                e.target.checked
                                  ? [...prev, idx]
                                  : prev.filter((i) => i !== idx)
                              );
                            }}
                            style={{ accentColor: '#ef4444', cursor: 'pointer' }}
                          />
                        ) : (
                          <input
                            type="checkbox"
                            checked={isVis}
                            onChange={(e) => onToggleVehicleVisibility(idx, e.target.checked)}
                            style={{ cursor: 'pointer' }}
                          />
                        )}
                      </td>
                      <td style={{ fontWeight: 700 }}>
                        <div>{vName}</div>
                        <div style={{ fontSize: 9.5, opacity: 0.85 }}>
                          {groups.length > 0 ? groups.join(', ') : 'Empty'}
                        </div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        {cluster.length}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700 }}>{formatCompactINR(amt)}</div>
                        <div style={{ fontSize: 9.5, opacity: 0.85 }}>{occ}% cap</div>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>
                        {m?.status === 'calculating' ? '...' : (m?.distKm ?? 0).toFixed(1)}
                      </td>
                      <td style={{ textAlign: 'right', fontSize: 10.5 }}>
                        {m?.status === 'calculating' ? '...' : m?.timeStr ?? '00:00:00'}
                      </td>
                      <td
                        style={{ textAlign: 'center' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                          <button
                            style={{
                              border: 'none',
                              borderRadius: 6,
                              padding: '4px 6px',
                              background:
                                textColor === '#0f172a'
                                  ? 'rgba(15,23,42,0.88)'
                                  : 'rgba(255,255,255,0.92)',
                              color: textColor === '#0f172a' ? '#fff' : '#0f172a',
                              fontWeight: 700,
                              fontSize: 10,
                              cursor: cluster.length > 0 ? 'pointer' : 'not-allowed',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                              opacity: cluster.length > 0 ? 1 : 0.45,
                            }}
                            disabled={cluster.length === 0}
                            onClick={() => onOpenDriverShare(idx)}
                            title="Generate Driver Link & QR Code"
                          >
                            <QrCode size={10} /> Go
                          </button>
                          {clusters.length > 1 && !deleteMode && (
                            <button
                              style={{
                                border: 'none',
                                borderRadius: 5,
                                padding: '4px 5px',
                                background: 'rgba(220, 38, 38, 0.85)',
                                color: '#fff',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                              }}
                              onClick={() => onDeleteVehicles([idx])}
                              title={`Delete ${vName} & redistribute stores into locked group`}
                            >
                              <Trash2 size={10} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ background: 'var(--bg-card)', color: 'var(--text-main)', fontWeight: 800 }}>
                  <td />
                  <td style={{ fontSize: 10 }}>TOTAL</td>
                  <td style={{ textAlign: 'right', fontSize: 10 }}>
                    {totalBills}
                  </td>
                  <td style={{ textAlign: 'right', color: 'var(--amber)', fontSize: 10 }}>
                    {formatCompactINR(totalAmount)}
                  </td>
                  <td style={{ textAlign: 'right', color: 'var(--emerald)', fontSize: 10 }}>
                    {totalKm.toFixed(1)}
                  </td>
                  <td style={{ textAlign: 'right', fontSize: 10 }}>
                    {formatDurationHMS(totalDurSec)}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          </>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0 }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <select
                className="select"
                value={selectedStopVehicle}
                onChange={(e) => setSelectedStopVehicle(Number(e.target.value))}
              >
                {clusters.map((c, idx) => (
                  <option key={idx} value={idx}>
                    {vehicleConfigs[idx]?.name ?? `V${idx + 1}`} — {c.length} bills (
                    {(vehicleMetrics[idx]?.distKm ?? 0).toFixed(1)} km)
                  </option>
                ))}
              </select>
              {depot && activeStopCluster.length > 0 && (
                <a
                  href={buildGoogleMapsMultiStopUrl(depot, activeStopCluster, true)}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-sm btn-primary"
                  style={{ textDecoration: 'none', flexShrink: 0 }}
                  title="Open first 9 stops + return leg in Google Maps"
                >
                  <Navigation size={12} /> GMaps
                </a>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto', flex: 1 }}>
              {activeStopCluster.length === 0 ? (
                <div style={{ textAlign: 'center', padding: 24, color: '#94a3b8', fontSize: 12 }}>
                  No stops assigned to this vehicle.
                </div>
              ) : (
                activeStopCluster.map((store, sIdx) => {
                  const color = vehicleColors[selectedStopVehicle] ?? '#38bdf8';
                  const custTotal = customerTotals[store.customerCode] ?? store.netAmount;
                  const isHv = custTotal > flagThreshold;
                  return (
                    <div key={store.uid} className="stop-item">
                      <div
                        className="stop-badge"
                        style={{ backgroundColor: color, color: getContrastColor(color) }}
                      >
                        {sIdx + 1}
                      </div>
                      <div
                        className="stop-meta"
                        onClick={() => onFocusStore(store.lat, store.lng)}
                      >
                        <div className="stop-name">
                          {isHv ? '🚩 ' : ''}
                          {store.customerName}
                        </div>
                        <div className="stop-sub">
                          {store.customerCode} · ₹{formatCurrencyINR(store.netAmount)} ·{' '}
                          {store.channel}
                        </div>
                      </div>
                      <div style={{ display: 'inline-flex', gap: 2 }}>
                        <button
                          className="btn-icon"
                          disabled={sIdx === 0}
                          onClick={() => onMoveStop(selectedStopVehicle, sIdx, -1)}
                          title="Move earlier"
                        >
                          <ArrowUp size={13} />
                        </button>
                        <button
                          className="btn-icon"
                          disabled={sIdx === activeStopCluster.length - 1}
                          onClick={() => onMoveStop(selectedStopVehicle, sIdx, 1)}
                          title="Move later"
                        >
                          <ArrowDown size={13} />
                        </button>
                        <button
                          className="btn-icon"
                          onClick={() => onReassignSingleStore(selectedStopVehicle, sIdx)}
                          title="Move to another vehicle"
                        >
                          <Repeat2 size={13} />
                        </button>
                        <a
                          href={`https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lng}&travelmode=driving`}
                          target="_blank"
                          rel="noreferrer"
                          className="btn-icon"
                          title="Navigate in Google Maps"
                        >
                          <ExternalLink size={12} />
                        </a>
                        <button
                          className="btn-icon"
                          onClick={() => onDeleteStore(selectedStopVehicle, sIdx)}
                          title="Delete store"
                          style={{ color: '#fda4af' }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};