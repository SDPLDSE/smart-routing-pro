import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Layers,
  Plus,
  Rocket,
  Square,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { DEFAULT_BILLS_PER_VEHICLE, DEFAULT_VEHICLE_COUNT } from '../constants';
import {
  EnhancedLeapRow,
  VehicleAssignMode,
  VehicleSelection,
} from '../types';
import { formatCurrencyINR } from '../utils/geo';

export interface GeneratePlanPayload {
  equalShare: boolean;
  selections: VehicleSelection[];
}

interface VehicleSelectorModalProps {
  open: boolean;
  rows: EnhancedLeapRow[];
  onClose: () => void;
  onGeneratePlan: (payload: GeneratePlanPayload) => void;
}

function createInitialVehicles(count: number, allDseKeys: string[]): VehicleSelection[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `v_${i + 1}`,
    name: `V${i + 1}`,
    enabled: i < 3, // V1, V2, V3 ticked by default
    mode: 'dse',
    selectedDses: [...allDseKeys],
    selectedChannels: [],
    maxBills: DEFAULT_BILLS_PER_VEHICLE,
  }));
}

export function getVehicleSelectionSignature(v: VehicleSelection): string {
  const dses = [...v.selectedDses].sort().join('|');
  if (v.mode === 'channel') {
    const chs = [...v.selectedChannels].sort().join('|');
    return `ch:${chs}::dse:${dses}`;
  }
  return `dse:${dses}`;
}

export const VehicleSelectorModal: React.FC<VehicleSelectorModalProps> = ({
  open,
  rows,
  onClose,
  onGeneratePlan,
}) => {
  const { dseList, channelList, channelToDses, allDseKeys } = useMemo(() => {
    const dseMap = new Map<
      string,
      { key: string; code: string; name: string; bills: number; amt: number; channels: Set<string> }
    >();
    const chMap = new Map<
      string,
      { name: string; bills: number; amt: number; dses: Set<string> }
    >();
    const chToDse = new Map<string, Set<string>>();

    rows.forEach((r) => {
      const dseKey = (r.dseCode || r.dseName || 'UNASSIGNED_DSE').trim();
      const dseName = (r.dseName || r.dseCode || 'Unassigned DSE').trim();
      const chName = (r.channel || 'Other').trim();

      if (!dseMap.has(dseKey)) {
        dseMap.set(dseKey, {
          key: dseKey,
          code: r.dseCode,
          name: dseName,
          bills: 0,
          amt: 0,
          channels: new Set(),
        });
      }
      const dEntry = dseMap.get(dseKey)!;
      dEntry.bills += 1;
      dEntry.amt += r.invoiceAmt;
      dEntry.channels.add(chName);

      if (!chMap.has(chName)) {
        chMap.set(chName, { name: chName, bills: 0, amt: 0, dses: new Set() });
      }
      const cEntry = chMap.get(chName)!;
      cEntry.bills += 1;
      cEntry.amt += r.invoiceAmt;
      cEntry.dses.add(dseKey);

      if (!chToDse.has(chName)) chToDse.set(chName, new Set());
      chToDse.get(chName)!.add(dseKey);
    });

    const dses = Array.from(dseMap.values()).sort((a, b) => a.name.localeCompare(b.name));
    return {
      dseList: dses,
      channelList: Array.from(chMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
      channelToDses: chToDse,
      allDseKeys: dses.map((d) => d.key),
    };
  }, [rows]);

  const [equalShare, setEqualShare] = useState<boolean>(false);
  const [vehicles, setVehicles] = useState<VehicleSelection[]>(() =>
    createInitialVehicles(DEFAULT_VEHICLE_COUNT, allDseKeys)
  );
  // Which vehicle indices are currently targeted by the right-hand DSE/Channel picker
  // Default: all initially ticked vehicles (V1, V2, V3) so user can edit together or click a single vehicle
  const [targetIndices, setTargetIndices] = useState<number[]>([0, 1, 2]);

  useEffect(() => {
    setVehicles((prev) =>
      prev.map((v) => ({
        ...v,
        selectedDses: [...allDseKeys],
        selectedChannels: [],
      }))
    );
  }, [allDseKeys]);

  // Compute per-vehicle estimated bills & amount with automatic group splitting
  const unifiedStats = useMemo(() => {
    const claimedRowUids = new Set<string>();
    const perVehicle = vehicles.map(() => ({ bills: 0, amt: 0, sharedWith: 1 }));

    const groups = new Map<string, number[]>();
    vehicles.forEach((v, idx) => {
      if (!v.enabled) return;
      const sig = getVehicleSelectionSignature(v);
      const list = groups.get(sig) ?? [];
      list.push(idx);
      groups.set(sig, list);
    });

    groups.forEach((memberIndices) => {
      const rep = vehicles[memberIndices[0]];
      const dseSet = new Set(rep.selectedDses);
      const chSet = new Set(rep.selectedChannels);
      let groupBills = 0;
      let groupAmt = 0;

      rows.forEach((r) => {
        if (claimedRowUids.has(r.uid)) return;
        const dKey = (r.dseCode || r.dseName || 'UNASSIGNED_DSE').trim();
        const cKey = (r.channel || 'Other').trim();
        const match =
          rep.mode === 'dse' ? dseSet.has(dKey) : chSet.has(cKey) && dseSet.has(dKey);
        if (match) {
          claimedRowUids.add(r.uid);
          groupBills += 1;
          groupAmt += r.invoiceAmt;
        }
      });

      const k = memberIndices.length;
      memberIndices.forEach((vIdx, pos) => {
        const shareBills = Math.floor(groupBills / k) + (pos < groupBills % k ? 1 : 0);
        const shareAmt = k > 0 ? Math.round(groupAmt / k) : 0;
        perVehicle[vIdx] = { bills: shareBills, amt: shareAmt, sharedWith: k };
      });
    });

    return {
      perVehicle,
      totalAssigned: claimedRowUids.size,
      unassigned: rows.length - claimedRowUids.size,
    };
  }, [vehicles, rows]);

  if (!open) return null;

  const enabledCount = vehicles.filter((v) => v.enabled).length;
  const primaryIdx = targetIndices[0] ?? 0;
  const primaryVehicle = vehicles[primaryIdx] ?? vehicles[0];
  const activeMode = primaryVehicle.mode;
  const activeDses = primaryVehicle.selectedDses;
  const activeChannels = primaryVehicle.selectedChannels;

  const updateVehicle = (idx: number, patch: Partial<VehicleSelection>) => {
    setVehicles((prev) => prev.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const updateTargetedVehicles = (patchFn: (v: VehicleSelection) => Partial<VehicleSelection>) => {
    const targetSet = new Set(targetIndices);
    setVehicles((prev) =>
      prev.map((v, i) => (targetSet.has(i) ? { ...v, enabled: true, ...patchFn(v) } : v))
    );
  };

  const handleCardClick = (idx: number, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      setTargetIndices((prev) => {
        const exists = prev.includes(idx);
        if (exists) {
          const next = prev.filter((i) => i !== idx);
          return next.length > 0 ? next : [idx];
        }
        return [...prev, idx].sort((a, b) => a - b);
      });
    } else {
      setTargetIndices([idx]);
    }
  };

  const toggleVehicleEnabled = (idx: number) => {
    const willEnable = !vehicles[idx].enabled;
    updateVehicle(idx, { enabled: willEnable });
    if (willEnable) {
      setTargetIndices([idx]);
    }
  };

  const selectAllTickedTargets = () => {
    const ticked = vehicles
      .map((v, i) => (v.enabled ? i : -1))
      .filter((i) => i !== -1);
    if (ticked.length > 0) setTargetIndices(ticked);
  };

  const switchAssignMode = (mode: VehicleAssignMode) => {
    updateTargetedVehicles((v) => ({
      mode,
      selectedDses: mode === 'dse' && v.selectedDses.length === 0 ? [...allDseKeys] : v.selectedDses,
    }));
  };

  const toggleDse = (dseKey: string) => {
    const cur = new Set(activeDses);
    if (cur.has(dseKey)) cur.delete(dseKey);
    else cur.add(dseKey);
    const next = Array.from(cur);
    updateTargetedVehicles(() => ({ selectedDses: next }));
  };

  const selectAllDses = () => {
    updateTargetedVehicles(() => ({ selectedDses: [...allDseKeys] }));
  };

  const clearAllDses = () => {
    updateTargetedVehicles(() => ({ selectedDses: [] }));
  };

  const toggleChannel = (chName: string) => {
    const curCh = new Set(activeChannels);
    const curDses = new Set(activeDses);
    const assocDses = channelToDses.get(chName) ?? new Set<string>();

    if (curCh.has(chName)) {
      curCh.delete(chName);
      const stillCovered = new Set<string>();
      curCh.forEach((c) => {
        (channelToDses.get(c) ?? new Set<string>()).forEach((d) => stillCovered.add(d));
      });
      assocDses.forEach((d) => {
        if (!stillCovered.has(d)) curDses.delete(d);
      });
    } else {
      if (curCh.size === 0) {
        curDses.clear();
      }
      curCh.add(chName);
      assocDses.forEach((d) => curDses.add(d));
    }

    const nextCh = Array.from(curCh);
    const nextDse = Array.from(curDses);
    updateTargetedVehicles(() => ({
      mode: 'channel',
      selectedChannels: nextCh,
      selectedDses: nextDse,
    }));
  };

  const addVehicle = () => {
    const newIdx = vehicles.length;
    setVehicles((prev) => [
      ...prev,
      {
        id: `v_${newIdx + 1}`,
        name: `V${newIdx + 1}`,
        enabled: true,
        mode: 'dse',
        selectedDses: [...allDseKeys],
        selectedChannels: [],
        maxBills: DEFAULT_BILLS_PER_VEHICLE,
      },
    ]);
    setTargetIndices([newIdx]);
  };

  const quickTickRange = (count: number) => {
    setVehicles((prev) => prev.map((v, i) => ({ ...v, enabled: i < count })));
    if (count > 0) {
      setTargetIndices(Array.from({ length: count }, (_, i) => i));
    }
  };

  const assignedBillsTotal = unifiedStats.totalAssigned;
  const unassignedTotal = unifiedStats.unassigned;
  const canGenerate = enabledCount > 0 && assignedBillsTotal > 0;
  const targetNames = targetIndices.map((i) => vehicles[i]?.name).filter(Boolean).join(', ');

  return (
    <div className="modal-backdrop">
      <div className="modal-box xl">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Truck size={18} color="#38bdf8" />
            <div>
              <h2 style={{ margin: 0, fontSize: 15 }}>
                Vehicle Selection & DSE / Channel Assignment
              </h2>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                Tick vehicles on the left, pick which vehicle(s) to edit below, then tick their DSEs or Channels. Vehicles with the same selection split bills automatically.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              className="btn btn-emerald"
              disabled={!canGenerate}
              onClick={() => onGeneratePlan({ equalShare, selections: vehicles })}
              title="Optimize routes and launch map"
            >
              <Rocket size={15} /> Generate Plan ({assignedBillsTotal} bills → {enabledCount} veh)
            </button>
            <button className="btn-icon" onClick={onClose}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="leap-toolbar">
          <div className="leap-stats">
            <span className="pill-stat">
              <strong>{enabledCount}</strong> / {vehicles.length} Vehicles Ticked
            </span>
            <span className="pill-stat" style={{ color: '#38bdf8' }}>
              <strong>{assignedBillsTotal}</strong> Selected Bills
            </span>
            <span
              className="pill-stat"
              style={{ color: unassignedTotal > 0 ? 'var(--amber)' : 'var(--emerald)' }}
            >
              <strong>{unassignedTotal}</strong> Excluded
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-sm btn-ghost" onClick={() => quickTickRange(3)}>
              V1–V3
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => quickTickRange(5)}>
              V1–V5
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => quickTickRange(10)}>
              V1–V10
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => quickTickRange(0)}>
              Clear
            </button>
            <button className="btn btn-sm btn-primary" onClick={addVehicle}>
              <Plus size={13} /> Add Vehicle
            </button>
          </div>
        </div>

        <div className="vsel-grid">
          <div className="vsel-vehicles">
            {vehicles.map((v, idx) => {
              const isFocused = targetIndices.includes(idx);
              const stat = unifiedStats.perVehicle[idx];
              const estBills = stat.bills;
              const estAmt = stat.amt;

              return (
                <div
                  key={v.id}
                  className={`vsel-vcard ${v.enabled ? 'enabled' : ''} ${
                    isFocused ? 'focused' : ''
                  }`}
                  onClick={(e) => handleCardClick(idx, e)}
                  title="Click to edit this vehicle, or Ctrl+Click to edit multiple vehicles together"
                >
                  <div className="vsel-vcard-top">
                    <button
                      type="button"
                      className="vsel-check-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleVehicleEnabled(idx);
                      }}
                      title={v.enabled ? 'Untick vehicle' : 'Tick vehicle'}
                    >
                      {v.enabled ? (
                        <CheckSquare size={17} color="#38bdf8" />
                      ) : (
                        <Square size={17} color="#64748b" />
                      )}
                    </button>

                    <input
                      type="text"
                      className="vsel-vname"
                      value={v.name}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => updateVehicle(idx, { name: e.target.value })}
                    />

                    {stat.sharedWith > 1 && v.enabled && (
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 999,
                          background: 'rgba(56, 189, 248, 0.16)',
                          color: '#0284c7',
                        }}
                      >
                        Split ÷{stat.sharedWith}
                      </span>
                    )}
                  </div>

                  <div className="vsel-vcard-meta">
                    <span>
                      {!v.enabled
                        ? 'Not selected'
                        : v.mode === 'channel'
                        ? `${v.selectedChannels.length} Ch · ${v.selectedDses.length} DSE`
                        : `${v.selectedDses.length} DSE(s)`}
                    </span>
                    <span style={{ color: estBills > 0 ? 'var(--emerald)' : '#64748b', fontWeight: 700 }}>
                      {stat.sharedWith > 1 && v.enabled ? `~${estBills}` : estBills} bills · ₹
                      {formatCurrencyINR(estAmt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="vsel-picker">
            <div className="vsel-picker-head" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>
                    Assigning to:{' '}
                    <span style={{ color: '#0284c7' }}>{targetNames || 'None'}</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                    {activeMode === 'channel'
                      ? 'Channel-Wise: Tick channels below — associated DSEs auto-tick underneath.'
                      : 'DSE-Wise: Click vehicle pills below to select 1 or more vehicles, then tick their DSEs.'}
                  </div>
                </div>

                <div className="vsel-mode-pills">
                  <button
                    type="button"
                    className={activeMode === 'dse' ? 'active' : ''}
                    onClick={() => switchAssignMode('dse')}
                  >
                    <Users size={12} /> DSE-Wise
                  </button>
                  <button
                    type="button"
                    className={activeMode === 'channel' ? 'active' : ''}
                    onClick={() => switchAssignMode('channel')}
                  >
                    <Layers size={12} /> Channel-Wise
                  </button>
                </div>
              </div>

              {/* Plain-click Vehicle Target Pills (no Ctrl key needed) */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  flexWrap: 'wrap',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border)',
                }}
              >
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', marginRight: 2 }}>
                  Edit Vehicles:
                </span>
                {vehicles.map((v, idx) => {
                  if (!v.enabled) return null;
                  const isSelected = targetIndices.includes(idx);
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setTargetIndices((prev) =>
                          prev.includes(idx)
                            ? prev.filter((i) => i !== idx)
                            : [...prev, idx].sort((a, b) => a - b)
                        );
                      }}
                      style={{
                        border: isSelected ? '1.5px solid #0284c7' : '1px solid var(--border)',
                        background: isSelected ? '#0284c7' : 'transparent',
                        color: isSelected ? '#ffffff' : 'var(--text-main)',
                        borderRadius: 999,
                        padding: '3px 10px',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {v.name}
                    </button>
                  );
                })}
                <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                  <button type="button" className="efp-link" onClick={selectAllTickedTargets}>
                    All ({enabledCount})
                  </button>
                  <button
                    type="button"
                    className="efp-link"
                    onClick={() => setTargetIndices([])}
                  >
                    Clear
                  </button>
                </div>
              </div>
            </div>

            {activeMode === 'channel' && (
              <div className="vsel-section">
                <div className="vsel-section-title">
                  1. Select Channels (auto-ticks associated DSEs below)
                </div>
                <div className="vsel-chip-grid">
                  {channelList.map((ch) => {
                    const checked = activeChannels.includes(ch.name);
                    return (
                      <label
                        key={ch.name}
                        className={`vsel-option-card ${checked ? 'checked' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChannel(ch.name)}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-main)' }}>
                            {ch.name}
                          </div>
                          <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                            {ch.bills} bills · ₹{formatCurrencyINR(ch.amt)} · {ch.dses.size} DSE(s)
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="vsel-section">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 8,
                }}
              >
                <div className="vsel-section-title" style={{ marginBottom: 0 }}>
                  {activeMode === 'channel'
                    ? '2. Associated DSEs (Auto-ticked — untick any overlapping DSE)'
                    : `Select DSEs (${activeDses.length}/${dseList.length} ticked)`}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="efp-link" onClick={selectAllDses}>
                    Tick All DSEs
                  </button>
                  <button type="button" className="efp-link" onClick={clearAllDses}>
                    Untick All
                  </button>
                </div>
              </div>

              <div className="vsel-chip-grid">
                {dseList.map((d) => {
                  const checked = activeDses.includes(d.key);
                  return (
                    <label
                      key={d.key}
                      className={`vsel-option-card ${checked ? 'checked' : ''}`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleDse(d.key)}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div
                          style={{ fontWeight: 700, fontSize: 12, color: 'var(--text-main)' }}
                          className="truncate"
                        >
                          {d.name}
                        </div>
                        <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                          {d.code} · {d.bills} bills · ₹{formatCurrencyINR(d.amt)}
                        </div>
                        <div style={{ fontSize: 10, color: '#64748b' }} className="truncate">
                          Channels: {Array.from(d.channels).join(', ')}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-foot">
          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 7,
              fontSize: 12,
              color: 'var(--text-main)',
              cursor: 'pointer',
              fontWeight: 600,
            }}
            title="Divides stores equally across vehicles sharing the same selection"
          >
            <input
              type="checkbox"
              checked={equalShare}
              onChange={(e) => setEqualShare(e.target.checked)}
            />
            ⚖️ Equal Share ({enabledCount > 0 ? `~${Math.ceil(assignedBillsTotal / enabledCount)} bills/veh` : '0'})
          </label>

          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onClose}>
              ← Back to Preview
            </button>
            <button
              className="btn btn-emerald"
              disabled={!canGenerate}
              onClick={() => onGeneratePlan({ equalShare, selections: vehicles })}
            >
              <Rocket size={15} /> Generate Plan & Map Routes →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
