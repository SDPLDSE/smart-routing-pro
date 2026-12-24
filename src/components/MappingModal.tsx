import React, { useEffect, useState } from 'react';
import { Columns3, Truck, X, Zap } from 'lucide-react';
import {
  ALL_CHANNELS,
  CHANNEL_DESCRIPTIONS,
  DEFAULT_BILLS_PER_VEHICLE,
  DEFAULT_VEHICLE_COUNT,
} from '../constants';
import {
  BranchColumnMapping,
  BranchDepot,
  ChannelGroup,
  StoreColumnMapping,
  VehicleConfig,
} from '../types';

interface MappingModalProps {
  open: boolean;
  onClose: () => void;
  columns: string[];
  columnMapping: StoreColumnMapping;
  onChangeColumnMapping: (m: StoreColumnMapping) => void;
  branches: BranchDepot[];
  activeBranchId: string;
  onSelectBranchId: (id: string) => void;
  inlineBrnFallback: BranchDepot | null;
  onStartOptimize: (configs: VehicleConfig[], mapping: StoreColumnMapping) => void;
  initialVehicleCount?: number;
}

export const MappingModal: React.FC<MappingModalProps> = ({
  open,
  onClose,
  columns,
  columnMapping,
  onChangeColumnMapping,
  branches,
  activeBranchId,
  onSelectBranchId,
  inlineBrnFallback,
  onStartOptimize,
  initialVehicleCount = DEFAULT_VEHICLE_COUNT,
}) => {
  const [tab, setTab] = useState<'fleet' | 'columns'>('fleet');
  const [vehicleCount, setVehicleCount] = useState<number>(initialVehicleCount);
  const [defaultMaxBills, setDefaultMaxBills] = useState<number>(DEFAULT_BILLS_PER_VEHICLE);
  const [configs, setConfigs] = useState<VehicleConfig[]>([]);

  useEffect(() => {
    if (!open) return;
    setConfigs((prev) => {
      const next: VehicleConfig[] = [];
      for (let i = 0; i < vehicleCount; i++) {
        next.push(
          prev[i] ?? {
            id: `veh_${i}_${Date.now()}`,
            name: `V${i + 1}`,
            maxBills: defaultMaxBills,
            allowedChannels: [...ALL_CHANNELS],
          }
        );
      }
      return next;
    });
  }, [vehicleCount, open]);

  if (!open) return null;

  const applyDefaultMaxToAll = (val: number) => {
    setDefaultMaxBills(val);
    setConfigs((prev) => prev.map((c) => ({ ...c, maxBills: val })));
  };

  const toggleChannel = (idx: number, ch: ChannelGroup) => {
    setConfigs((prev) =>
      prev.map((c, i) => {
        if (i !== idx) return c;
        const exists = c.allowedChannels.includes(ch);
        return {
          ...c,
          allowedChannels: exists
            ? c.allowedChannels.filter((x) => x !== ch)
            : [...c.allowedChannels, ch],
        };
      })
    );
  };

  const setAllChannelsForRow = (idx: number, enable: boolean) => {
    setConfigs((prev) =>
      prev.map((c, i) =>
        i === idx ? { ...c, allowedChannels: enable ? [...ALL_CHANNELS] : [] } : c
      )
    );
  };

  const setAllChannelsColumn = (ch: ChannelGroup, enable: boolean) => {
    setConfigs((prev) =>
      prev.map((c) => {
        const has = c.allowedChannels.includes(ch);
        if (enable && !has) return { ...c, allowedChannels: [...c.allowedChannels, ch] };
        if (!enable && has) {
          return { ...c, allowedChannels: c.allowedChannels.filter((x) => x !== ch) };
        }
        return c;
      })
    );
  };

  const handleNameSelect = (idx: number, newName: string) => {
    if (newName === '__CUSTOM__') {
      const entered = window.prompt('Enter custom vehicle name:', configs[idx].name);
      if (!entered || !entered.trim()) return;
      const trimmed = entered.trim();
      setConfigs((prev) => prev.map((c, i) => (i === idx ? { ...c, name: trimmed } : c)));
      return;
    }
    // Swap names if another row holds newName (matching smart_routing.html UX)
    setConfigs((prev) => {
      const oldName = prev[idx].name;
      return prev.map((c, i) => {
        if (i === idx) return { ...c, name: newName };
        if (c.name === newName) return { ...c, name: oldName };
        return c;
      });
    });
  };

  const presetNames = Array.from({ length: vehicleCount }, (_, i) => `V${i + 1}`);
  const hasDepot = branches.length > 0 || inlineBrnFallback !== null;

  return (
    <div className="modal-backdrop">
      <div className="modal-box">
        <div className="modal-head">
          <h2>
            <Truck size={18} color="#38bdf8" /> Optimization Settings & Channel Matrix
          </h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="route-tabs" style={{ paddingLeft: 18 }}>
          <button
            className={`tab-btn ${tab === 'fleet' ? 'active' : ''}`}
            onClick={() => setTab('fleet')}
          >
            <Truck size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
            Fleet & Channels ({vehicleCount} Vehicles)
          </button>
          <button
            className={`tab-btn ${tab === 'columns' ? 'active' : ''}`}
            onClick={() => setTab('columns')}
          >
            <Columns3 size={12} style={{ verticalAlign: -2, marginRight: 5 }} />
            Column Mapping
          </button>
        </div>

        <div className="modal-body">
          {tab === 'fleet' ? (
            <>
              <div className="grid-2" style={{ gridTemplateColumns: '1fr 1fr 1.2fr' }}>
                <div>
                  <label className="field-label">Number of Vehicles (Default: 15)</label>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={60}
                    value={vehicleCount}
                    onChange={(e) =>
                      setVehicleCount(Math.max(1, Math.min(60, Number(e.target.value) || 1)))
                    }
                  />
                </div>
                <div>
                  <label className="field-label">Max Bills / Vehicle (Default: 35)</label>
                  <input
                    type="number"
                    className="input mono"
                    min={1}
                    max={500}
                    value={defaultMaxBills}
                    onChange={(e) =>
                      applyDefaultMaxToAll(Math.max(1, Number(e.target.value) || 1))
                    }
                  />
                </div>
                <div>
                  <label className="field-label">Round-Trip Start/End Depot (BRN)</label>
                  {branches.length > 0 ? (
                    <select
                      className="select"
                      value={activeBranchId}
                      onChange={(e) => onSelectBranchId(e.target.value)}
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.lat.toFixed(4)}, {b.lng.toFixed(4)})
                        </option>
                      ))}
                    </select>
                  ) : inlineBrnFallback ? (
                    <div
                      className="input"
                      style={{ color: 'var(--amber)', fontSize: 11 }}
                      title="No separate BRN sheet uploaded; using BRN row from store sheet"
                    >
                      Using sheet BRN ({inlineBrnFallback.lat.toFixed(4)},{' '}
                      {inlineBrnFallback.lng.toFixed(4)})
                    </div>
                  ) : (
                    <div className="input" style={{ color: '#fda4af', fontSize: 11 }}>
                      Upload a BRN sheet first or pin depot on map
                    </div>
                  )}
                </div>
              </div>

              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                {ALL_CHANNELS.map((ch) => (
                  <span key={ch} style={{ marginRight: 12 }}>
                    <strong style={{ color: 'var(--text-main)' }}>{ch}:</strong> {CHANNEL_DESCRIPTIONS[ch]}
                  </span>
                ))}
              </div>

              <div className="table-wrap" style={{ maxHeight: 370 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th style={{ width: 120 }}>Vehicle ID</th>
                      <th style={{ width: 90 }}>Max Bills</th>
                      {ALL_CHANNELS.map((ch) => (
                        <th key={ch} style={{ textAlign: 'center' }}>
                          <div>{ch}</div>
                          <div style={{ display: 'flex', justifyContent: 'center', gap: 4, marginTop: 2 }}>
                            <button
                              type="button"
                              onClick={() => setAllChannelsColumn(ch, true)}
                              style={{
                                fontSize: 9,
                                padding: '1px 4px',
                                background: '#1e293b',
                                color: '#38bdf8',
                                border: '1px solid #334155',
                                borderRadius: 4,
                                cursor: 'pointer',
                              }}
                            >
                              All
                            </button>
                            <button
                              type="button"
                              onClick={() => setAllChannelsColumn(ch, false)}
                              style={{
                                fontSize: 9,
                                padding: '1px 4px',
                                background: '#1e293b',
                                color: '#94a3b8',
                                border: '1px solid #334155',
                                borderRadius: 4,
                                cursor: 'pointer',
                              }}
                            >
                              0
                            </button>
                          </div>
                        </th>
                      ))}
                      <th style={{ textAlign: 'center' }}>Quick</th>
                    </tr>
                  </thead>
                  <tbody>
                    {configs.map((cfg, idx) => {
                      const opts = Array.from(new Set([...presetNames, cfg.name]));
                      return (
                        <tr key={cfg.id}>
                          <td>
                            <select
                              className="select"
                              style={{ padding: '4px 6px', fontSize: 11.5 }}
                              value={cfg.name}
                              onChange={(e) => handleNameSelect(idx, e.target.value)}
                            >
                              {opts.map((o) => (
                                <option key={o} value={o}>
                                  {o}
                                </option>
                              ))}
                              <option value="__CUSTOM__">Custom...</option>
                            </select>
                          </td>
                          <td>
                            <input
                              type="number"
                              className="input mono"
                              min={1}
                              max={500}
                              style={{ padding: '4px 6px', fontSize: 11.5, width: 70 }}
                              value={cfg.maxBills}
                              onChange={(e) => {
                                const val = Math.max(1, Number(e.target.value) || 1);
                                setConfigs((prev) =>
                                  prev.map((c, i) => (i === idx ? { ...c, maxBills: val } : c))
                                );
                              }}
                            />
                          </td>
                          {ALL_CHANNELS.map((ch) => (
                            <td key={ch} style={{ textAlign: 'center' }}>
                              <input
                                type="checkbox"
                                checked={cfg.allowedChannels.includes(ch)}
                                onChange={() => toggleChannel(idx, ch)}
                                style={{ width: 15, height: 15, accentColor: '#38bdf8', cursor: 'pointer' }}
                              />
                            </td>
                          ))}
                          <td style={{ textAlign: 'center' }}>
                            <div style={{ display: 'inline-flex', gap: 4 }}>
                              <button
                                className="btn btn-sm btn-ghost"
                                style={{ padding: '2px 6px', fontSize: 10 }}
                                onClick={() => setAllChannelsForRow(idx, true)}
                              >
                                All
                              </button>
                              <button
                                className="btn btn-sm btn-ghost"
                                style={{ padding: '2px 6px', fontSize: 10 }}
                                onClick={() => setAllChannelsForRow(idx, false)}
                              >
                                None
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="grid-2" style={{ gap: 12 }}>
              {(
                [
                  ['customerCode', 'Customer Code'],
                  ['customerName', 'Customer / Store Name'],
                  ['invoiceNo', 'Invoice No'],
                  ['invoiceDate', 'Invoice Date'],
                  ['netAmount', 'Net Amount'],
                  ['lat', 'Latitude *'],
                  ['lng', 'Longitude *'],
                  ['category', 'Category / Channel'],
                ] as Array<[keyof StoreColumnMapping, string]>
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="field-label">{label}</label>
                  <select
                    className="select"
                    value={columnMapping[key]}
                    onChange={(e) =>
                      onChangeColumnMapping({ ...columnMapping, [key]: e.target.value })
                    }
                  >
                    <option value="">-- Skip --</option>
                    {columns.map((col) => (
                      <option key={col} value={col}>
                        {col}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!hasDepot || !columnMapping.lat || !columnMapping.lng}
            onClick={() => onStartOptimize(configs, columnMapping)}
          >
            <Zap size={15} /> Optimize Round-Trip Routes
          </button>
        </div>
      </div>
    </div>
  );
};

interface BranchMappingModalProps {
  open: boolean;
  onClose: () => void;
  columns: string[];
  fileName: string;
  mapping: BranchColumnMapping;
  onChangeMapping: (m: BranchColumnMapping) => void;
  onConfirm: () => void;
}

export const BranchMappingModal: React.FC<BranchMappingModalProps> = ({
  open,
  onClose,
  columns,
  fileName,
  mapping,
  onChangeMapping,
  onConfirm,
}) => {
  if (!open) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal-box sm">
        <div className="modal-head">
          <h2>Map Branch (BRN) Sheet</h2>
          <button className="btn-icon" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div style={{ fontSize: 12, color: '#94a3b8' }}>
            File: <strong style={{ color: 'var(--text-main)' }}>{fileName}</strong>
          </div>
          {(
            [
              ['branchName', 'Branch Name *'],
              ['branchCode', 'Branch Code (optional)'],
              ['lat', 'Latitude *'],
              ['lng', 'Longitude *'],
            ] as Array<[keyof BranchColumnMapping, string]>
          ).map(([key, label]) => (
            <div key={key}>
              <label className="field-label">{label}</label>
              <select
                className="select"
                value={mapping[key]}
                onChange={(e) => onChangeMapping({ ...mapping, [key]: e.target.value })}
              >
                <option value="">-- Skip --</option>
                {columns.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
        <div className="modal-foot">
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn btn-primary"
            disabled={!mapping.lat || !mapping.lng}
            onClick={onConfirm}
          >
            Load Branches
          </button>
        </div>
      </div>
    </div>
  );
};