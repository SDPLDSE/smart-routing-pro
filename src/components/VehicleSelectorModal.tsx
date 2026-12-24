import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Layers,
  Plus,
  Rocket,
  Share2,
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
  distributionMode: 'distribute' | 'dedicated';
  equalShare: boolean;
  selections: VehicleSelection[];
  poolMode: VehicleAssignMode;
  poolSelectedDses: string[];
  poolSelectedChannels: string[];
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

  const [distributionMode, setDistributionMode] = useState<'distribute' | 'dedicated'>('distribute');
  const [equalShare, setEqualShare] = useState<boolean>(false);
  const [poolMode, setPoolMode] = useState<VehicleAssignMode>('dse');
  const [poolDses, setPoolDses] = useState<string[]>(allDseKeys);
  const [poolChannels, setPoolChannels] = useState<string[]>([]);

  const [vehicles, setVehicles] = useState<VehicleSelection[]>(() =>
    createInitialVehicles(DEFAULT_VEHICLE_COUNT, allDseKeys)
  );
  const [focusedIdx, setFocusedIdx] = useState<number>(0);

  useEffect(() => {
    setPoolDses(allDseKeys);
    setPoolChannels([]);
    setVehicles((prev) =>
      prev.map((v) => ({
        ...v,
        selectedDses: [...allDseKeys],
        selectedChannels: [],
      }))
    );
  }, [allDseKeys]);

  const poolMatched = useMemo(() => {
    const dseSet = new Set(poolDses);
    const chSet = new Set(poolChannels);
    const matched = rows.filter((r) => {
      const dKey = (r.dseCode || r.dseName || 'UNASSIGNED_DSE').trim();
      const cKey = (r.channel || 'Other').trim();
      return poolMode === 'dse' ? dseSet.has(dKey) : chSet.has(cKey) && dseSet.has(dKey);
    });
    const totalAmt = matched.reduce((s, r) => s + r.invoiceAmt, 0);
    return { count: matched.length, amt: totalAmt };
  }, [rows, poolMode, poolDses, poolChannels]);

  const dedicatedStats = useMemo(() => {
    const claimedRowUids = new Set<string>();
    const perVehicle = vehicles.map((v) => {
      if (!v.enabled) return { bills: 0, amt: 0 };
      const dseSet = new Set(v.selectedDses);
      const chSet = new Set(v.selectedChannels);
      let bills = 0;
      let amt = 0;
      rows.forEach((r) => {
        const dKey = (r.dseCode || r.dseName || 'UNASSIGNED_DSE').trim();
        const cKey = (r.channel || 'Other').trim();
        const match =
          v.mode === 'dse' ? dseSet.has(dKey) : chSet.has(cKey) && dseSet.has(dKey);
        if (match && !claimedRowUids.has(r.uid)) {
          claimedRowUids.add(r.uid);
          bills += 1;
          amt += r.invoiceAmt;
        }
      });
      return { bills, amt };
    });

    return {
      perVehicle,
      totalAssigned: claimedRowUids.size,
      unassigned: rows.length - claimedRowUids.size,
    };
  }, [vehicles, rows]);

  if (!open) return null;

  const enabledVehicles = vehicles.filter((v) => v.enabled);
  const enabledCount = enabledVehicles.length;
  const focusedVehicle = vehicles[focusedIdx] ?? vehicles[0];

  const activeMode = distributionMode === 'distribute' ? poolMode : focusedVehicle.mode;
  const activeDses = distributionMode === 'distribute' ? poolDses : focusedVehicle.selectedDses;
  const activeChannels =
    distributionMode === 'distribute' ? poolChannels : focusedVehicle.selectedChannels;

  const updateVehicle = (idx: number, patch: Partial<VehicleSelection>) => {
    setVehicles((prev) => prev.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const toggleVehicleEnabled = (idx: number) => {
    setVehicles((prev) =>
      prev.map((v, i) => (i === idx ? { ...v, enabled: !v.enabled } : v))
    );
    setFocusedIdx(idx);
  };

  const switchAssignMode = (mode: VehicleAssignMode) => {
    if (distributionMode === 'distribute') {
      setPoolMode(mode);
      if (mode === 'dse' && poolDses.length === 0) {
        setPoolDses([...allDseKeys]);
      }
    } else {
      updateVehicle(focusedIdx, { mode });
    }
  };

  const toggleDse = (dseKey: string) => {
    const cur = new Set(activeDses);
    if (cur.has(dseKey)) cur.delete(dseKey);
    else cur.add(dseKey);
    const next = Array.from(cur);

    if (distributionMode === 'distribute') {
      setPoolDses(next);
    } else {
      updateVehicle(focusedIdx, { enabled: true, selectedDses: next });
    }
  };

  const selectAllDses = () => {
    if (distributionMode === 'distribute') setPoolDses([...allDseKeys]);
    else updateVehicle(focusedIdx, { enabled: true, selectedDses: [...allDseKeys] });
  };

  const clearAllDses = () => {
    if (distributionMode === 'distribute') setPoolDses([]);
    else updateVehicle(focusedIdx, { selectedDses: [] });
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

    if (distributionMode === 'distribute') {
      setPoolMode('channel');
      setPoolChannels(nextCh);
      setPoolDses(nextDse);
    } else {
      updateVehicle(focusedIdx, {
        enabled: true,
        mode: 'channel',
        selectedChannels: nextCh,
        selectedDses: nextDse,
      });
    }
  };

  const addVehicle = () => {
    setVehicles((prev) => [
      ...prev,
      {
        id: `v_${prev.length + 1}`,
        name: `V${prev.length + 1}`,
        enabled: true,
        mode: 'dse',
        selectedDses: [...allDseKeys],
        selectedChannels: [],
        maxBills: DEFAULT_BILLS_PER_VEHICLE,
      },
    ]);
    setFocusedIdx(vehicles.length);
  };

  const quickTickRange = (count: number) => {
    setVehicles((prev) => prev.map((v, i) => ({ ...v, enabled: i < count })));
  };

  const assignedBillsTotal =
    distributionMode === 'distribute' ? poolMatched.count : dedicatedStats.totalAssigned;
  const unassignedTotal = rows.length - assignedBillsTotal;
  const canGenerate = enabledCount > 0 && assignedBillsTotal > 0;

  const triggerGenerate = () => {
    onGeneratePlan({
      distributionMode,
      equalShare,
      selections: vehicles,
      poolMode,
      poolSelectedDses: poolDses,
      poolSelectedChannels: poolChannels,
    });
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box xl">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Truck size={18} color="#38bdf8" />
            <div>
              <h2 style={{ margin: 0, fontSize: 15 }}>
                Vehicle Selection & DSE / Channel Assignment (20 Vehicles Default)
              </h2>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                All DSEs are ticked by default · Tick multiple vehicles (V1–V20) to distribute routes across them, then click Generate Plan.
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              className="btn btn-emerald"
              disabled={!canGenerate}
              onClick={triggerGenerate}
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

            <div className="vsel-mode-pills" title="Choose how ticked vehicles receive stores">
              <button
                type="button"
                className={distributionMode === 'distribute' ? 'active' : ''}
                onClick={() => setDistributionMode('distribute')}
              >
                <Share2 size={11} /> Distribute Across Ticked Vehicles
              </button>
              <button
                type="button"
                className={distributionMode === 'dedicated' ? 'active' : ''}
                onClick={() => setDistributionMode('dedicated')}
              >
                Per-Vehicle Dedicated
              </button>
            </div>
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
              const isFocused = idx === focusedIdx;
              const estBills =
                distributionMode === 'distribute'
                  ? v.enabled && enabledCount > 0
                    ? Math.round(poolMatched.count / enabledCount)
                    : 0
                  : dedicatedStats.perVehicle[idx].bills;
              const estAmt =
                distributionMode === 'distribute'
                  ? v.enabled && enabledCount > 0
                    ? Math.round(poolMatched.amt / enabledCount)
                    : 0
                  : dedicatedStats.perVehicle[idx].amt;

              return (
                <div
                  key={v.id}
                  className={`vsel-vcard ${v.enabled ? 'enabled' : ''} ${
                    distributionMode === 'dedicated' && isFocused ? 'focused' : ''
                  }`}
                  onClick={() => {
                    if (distributionMode === 'distribute') toggleVehicleEnabled(idx);
                    else setFocusedIdx(idx);
                  }}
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

                    {distributionMode === 'dedicated' && (
                      <div className="vsel-mode-pills" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className={v.mode === 'dse' ? 'active' : ''}
                          onClick={() => updateVehicle(idx, { mode: 'dse' })}
                        >
                          DSE
                        </button>
                        <button
                          type="button"
                          className={v.mode === 'channel' ? 'active' : ''}
                          onClick={() => updateVehicle(idx, { mode: 'channel' })}
                        >
                          Ch
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="vsel-vcard-meta">
                    <span>
                      {distributionMode === 'distribute'
                        ? v.enabled
                          ? 'Shared Fleet Pool'
                          : 'Not selected'
                        : v.mode === 'channel'
                        ? `${v.selectedChannels.length} Ch · ${v.selectedDses.length} DSE`
                        : `${v.selectedDses.length} DSE(s)`}
                    </span>
                    <span style={{ color: estBills > 0 ? 'var(--emerald)' : '#64748b', fontWeight: 700 }}>
                      {distributionMode === 'distribute' && v.enabled ? `~${estBills}` : estBills} bills · ₹
                      {formatCurrencyINR(estAmt)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="vsel-picker">
            <div className="vsel-picker-head">
              <div>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>
                  {distributionMode === 'distribute' ? (
                    <>
                      Distributing across{' '}
                      <span style={{ color: '#38bdf8' }}>
                        {enabledCount} Ticked Vehicle{enabledCount === 1 ? '' : 's'}
                      </span>{' '}
                      ({enabledVehicles.map((v) => v.name).join(', ') || 'None'})
                    </>
                  ) : (
                    <>
                      Configuring Vehicle:{' '}
                      <span style={{ color: '#38bdf8' }}>{focusedVehicle.name}</span>
                    </>
                  )}
                </div>
                <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                  {activeMode === 'channel'
                    ? 'Channel-Wise: Tick channels below — associated DSEs auto-tick underneath so you can untick overlapping DSEs.'
                    : 'DSE-Wise: All DSEs are ticked by default. Untick any DSE you want to exclude.'}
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
            title="Divides stores equally across ticked vehicles without territory scattering"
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
              onClick={triggerGenerate}
            >
              <Rocket size={15} /> Generate Plan & Map Routes →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
