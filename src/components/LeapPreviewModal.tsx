import React, { useMemo, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { EnhancedLeapRow } from '../types';
import { exportEnhancedLeapExcel } from '../utils/excel';
import { formatCurrencyINR } from '../utils/geo';

interface LeapPreviewModalProps {
  open: boolean;
  fileName: string;
  rows: EnhancedLeapRow[];
  neonStatusMsg: string;
  onClose: () => void;
  onProceedToVehicles: (filteredRows: EnhancedLeapRow[]) => void;
}

type ColumnKey =
  | 'code'
  | 'name'
  | 'dseCode'
  | 'invoiceNo'
  | 'shipDate'
  | 'invoiceAmt'
  | 'type'
  | 'qty'
  | 'pcode'
  | 'dseName'
  | 'channel'
  | 'gps';

const COLUMNS: Array<{ key: ColumnKey; label: string; numeric?: boolean }> = [
  { key: 'code', label: 'CODE' },
  { key: 'name', label: 'NAME' },
  { key: 'dseCode', label: 'DSECODE' },
  { key: 'invoiceNo', label: 'INVOICENO' },
  { key: 'shipDate', label: 'SHIPDATE' },
  { key: 'invoiceAmt', label: 'INVOICEAMT', numeric: true },
  { key: 'type', label: 'TYPE' },
  { key: 'qty', label: 'QTY', numeric: true },
  { key: 'pcode', label: 'PCODE' },
  { key: 'dseName', label: 'DSE_NAME' },
  { key: 'channel', label: 'CHANNEL' },
  { key: 'gps', label: 'GPS' },
];

function getCellDisplay(row: EnhancedLeapRow, key: ColumnKey): string {
  switch (key) {
    case 'invoiceAmt':
      return row.invoiceAmt.toFixed(2);
    case 'qty':
      return String(row.qty);
    case 'gps':
      return row.lat !== null && row.lng !== null ? 'GPS OK' : 'NO GPS';
    default:
      return String(row[key] ?? '');
  }
}

export const LeapPreviewModal: React.FC<LeapPreviewModalProps> = ({
  open,
  fileName,
  rows,
  neonStatusMsg,
  onClose,
  onProceedToVehicles,
}) => {
  // Active filters per column: Map<ColumnKey, Set<string>> (if key absent, all allowed)
  const [colFilters, setColFilters] = useState<Partial<Record<ColumnKey, Set<string>>>>({});
  const [openFilterCol, setOpenFilterCol] = useState<ColumnKey | null>(null);
  const [filterSearch, setFilterSearch] = useState('');
  const [sortCol, setSortCol] = useState<ColumnKey | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [globalSearch, setGlobalSearch] = useState('');

  const filteredRows = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (q) {
        const hay = `${row.code} ${row.name} ${row.dseCode} ${row.dseName} ${row.invoiceNo} ${row.channel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      for (const [col, allowedSet] of Object.entries(colFilters) as Array<[ColumnKey, Set<string> | undefined]>) {
        if (!allowedSet) continue;
        const val = getCellDisplay(row, col);
        if (!allowedSet.has(val)) return false;
      }
      return true;
    });

    if (sortCol) {
      const colMeta = COLUMNS.find((c) => c.key === sortCol);
      list.sort((a, b) => {
        if (colMeta?.numeric) {
          const av = sortCol === 'invoiceAmt' ? a.invoiceAmt : a.qty;
          const bv = sortCol === 'invoiceAmt' ? b.invoiceAmt : b.qty;
          return sortDir === 'asc' ? av - bv : bv - av;
        }
        const av = getCellDisplay(a, sortCol);
        const bv = getCellDisplay(b, sortCol);
        return sortDir === 'asc' ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    return list;
  }, [rows, colFilters, sortCol, sortDir, globalSearch]);

  // Unique values for the currently open column filter (with counts)
  const openColValues = useMemo(() => {
    if (!openFilterCol) return [];
    const counts = new Map<string, number>();
    // Compute counts from rows matching all OTHER filters (Excel-like behavior)
    rows.forEach((row) => {
      for (const [col, allowedSet] of Object.entries(colFilters) as Array<[ColumnKey, Set<string> | undefined]>) {
        if (col === openFilterCol || !allowedSet) continue;
        if (!allowedSet.has(getCellDisplay(row, col))) return;
      }
      const val = getCellDisplay(row, openFilterCol);
      counts.set(val, (counts.get(val) ?? 0) + 1);
    });
    const q = filterSearch.trim().toLowerCase();
    return Array.from(counts.entries())
      .filter(([val]) => !q || val.toLowerCase().includes(q))
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [openFilterCol, rows, colFilters, filterSearch]);

  const stats = useMemo(() => {
    const stores = new Set<string>();
    const gpsOk = new Set<string>();
    const dses = new Set<string>();
    const channels = new Set<string>();
    let totalAmt = 0;
    filteredRows.forEach((r) => {
      stores.add(r.code);
      if (r.lat !== null && r.lng !== null) gpsOk.add(r.code);
      if (r.dseName || r.dseCode) dses.add(r.dseName || r.dseCode);
      if (r.channel) channels.add(r.channel);
      totalAmt += r.invoiceAmt;
    });
    return {
      invoices: filteredRows.length,
      stores: stores.size,
      gpsOk: gpsOk.size,
      dses: dses.size,
      channels: channels.size,
      totalAmt,
    };
  }, [filteredRows]);

  if (!open) return null;

  const activeFilterCount = Object.values(colFilters).filter(Boolean).length;

  const toggleFilterValue = (col: ColumnKey, val: string) => {
    setColFilters((prev) => {
      const allVals = new Set(rows.map((r) => getCellDisplay(r, col)));
      const current = prev[col] ? new Set(prev[col]) : new Set(allVals);
      if (current.has(val)) {
        current.delete(val);
      } else {
        current.add(val);
      }
      if (current.size === allVals.size) {
        const next = { ...prev };
        delete next[col];
        return next;
      }
      return { ...prev, [col]: current };
    });
  };

  const selectAllForCol = (col: ColumnKey) => {
    setColFilters((prev) => {
      const next = { ...prev };
      delete next[col];
      return next;
    });
  };

  const clearAllForCol = (col: ColumnKey) => {
    setColFilters((prev) => ({ ...prev, [col]: new Set<string>() }));
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-box xl">
        <div className="modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <FileSpreadsheet size={18} color="#38bdf8" />
            <div>
              <h2 style={{ margin: 0, fontSize: 15 }}>
                Enhanced LEAP Report Preview — {fileName}
              </h2>
              <div style={{ fontSize: 11, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                <Database size={11} color="#22c55e" />
                <span>{neonStatusMsg}</span>
              </div>
            </div>
          </div>
          <button className="btn-icon" onClick={onClose} title="Close">
            <X size={18} />
          </button>
        </div>

        {/* Summary & Filter Toolbar */}
        <div className="leap-toolbar">
          <div className="leap-stats">
            <span className="pill-stat">
              <strong>{stats.invoices}</strong> / {rows.length} Invoices
            </span>
            <span className="pill-stat">
              <strong>{stats.stores}</strong> Stores ({stats.gpsOk} GPS)
            </span>
            <span className="pill-stat">
              <strong>{stats.dses}</strong> DSEs · <strong>{stats.channels}</strong> Channels
            </span>
            <span className="pill-stat" style={{ color: 'var(--emerald)', fontWeight: 700 }}>
              ₹{formatCurrencyINR(stats.totalAmt)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div className="input-with-icon" style={{ width: 210 }}>
              <Search size={13} className="input-icon" />
              <input
                type="text"
                placeholder="Quick search table..."
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                style={{ padding: '6px 10px 6px 28px', fontSize: 12 }}
              />
            </div>

            {activeFilterCount > 0 && (
              <button
                className="btn btn-sm btn-amber"
                onClick={() => setColFilters({})}
              >
                <X size={12} /> Clear Filters ({activeFilterCount})
              </button>
            )}

            <button
              className="btn btn-sm btn-ghost"
              onClick={() => exportEnhancedLeapExcel(filteredRows, 'xlsx')}
              disabled={filteredRows.length === 0}
              title="Download filtered rows as Excel (.xlsx)"
            >
              <Download size={13} /> Excel (.xlsx)
            </button>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => exportEnhancedLeapExcel(filteredRows, 'csv')}
              disabled={filteredRows.length === 0}
              title="Download filtered rows as CSV"
            >
              <Download size={13} /> CSV
            </button>
          </div>
        </div>

        {/* Excel-like Filterable Table */}
        <div className="leap-table-wrap" onClick={() => openFilterCol && setOpenFilterCol(null)}>
          <table className="leap-table">
            <thead>
              <tr>
                <th style={{ width: 38 }}>#</th>
                {COLUMNS.map((col) => {
                  const isFiltered = Boolean(colFilters[col.key]);
                  const isSorted = sortCol === col.key;
                  const isOpen = openFilterCol === col.key;
                  return (
                    <th key={col.key} style={{ position: 'relative' }}>
                      <div className="th-inner">
                        <span
                          className="th-label"
                          onClick={() => {
                            if (sortCol === col.key) {
                              setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                            } else {
                              setSortCol(col.key);
                              setSortDir('asc');
                            }
                          }}
                        >
                          {col.label}
                          {isSorted && (sortDir === 'asc' ? ' ↑' : ' ↓')}
                        </span>
                        <button
                          className={`th-filter-btn ${isFiltered ? 'active' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setFilterSearch('');
                            setOpenFilterCol(isOpen ? null : col.key);
                          }}
                          title={`Filter ${col.label}`}
                        >
                          <Filter size={11} />
                        </button>
                      </div>

                      {isOpen && (
                        <div
                          className="excel-filter-popover"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="efp-sort-row">
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setSortCol(col.key);
                                setSortDir('asc');
                              }}
                            >
                              <ArrowDownAZ size={12} /> Sort A→Z
                            </button>
                            <button
                              className="btn btn-sm btn-ghost"
                              onClick={() => {
                                setSortCol(col.key);
                                setSortDir('desc');
                              }}
                            >
                              <ArrowUpAZ size={12} /> Sort Z→A
                            </button>
                          </div>

                          <input
                            type="text"
                            className="efp-search"
                            placeholder={`Search ${col.label}...`}
                            value={filterSearch}
                            onChange={(e) => setFilterSearch(e.target.value)}
                            autoFocus
                          />

                          <div className="efp-actions">
                            <button
                              type="button"
                              className="efp-link"
                              onClick={() => selectAllForCol(col.key)}
                            >
                              Select All
                            </button>
                            <button
                              type="button"
                              className="efp-link"
                              onClick={() => clearAllForCol(col.key)}
                            >
                              Clear All
                            </button>
                          </div>

                          <div className="efp-list">
                            {openColValues.map(([val, count]) => {
                              const checked = !colFilters[col.key] || colFilters[col.key]!.has(val);
                              return (
                                <label key={val} className="efp-item">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleFilterValue(col.key, val)}
                                  />
                                  <span className="efp-val" title={val}>
                                    {val || '(Blank)'}
                                  </span>
                                  <span className="efp-cnt">{count}</span>
                                </label>
                              );
                            })}
                          </div>

                          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                            <button
                              className="btn btn-sm btn-primary"
                              onClick={() => setOpenFilterCol(null)}
                            >
                              <Check size={12} /> Done
                            </button>
                          </div>
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((row, idx) => (
                <tr key={row.uid}>
                  <td className="mono" style={{ color: '#64748b' }}>
                    {idx + 1}
                  </td>
                  <td className="mono">{row.code}</td>
                  <td style={{ fontWeight: 600, maxWidth: 200 }} className="truncate">
                    {row.name}
                  </td>
                  <td className="mono">{row.dseCode}</td>
                  <td className="mono">{row.invoiceNo}</td>
                  <td className="mono">{row.shipDate}</td>
                  <td className="mono" style={{ textAlign: 'right', color: 'var(--emerald)', fontWeight: 600 }}>
                    {row.invoiceAmt.toFixed(2)}
                  </td>
                  <td>{row.type}</td>
                  <td className="mono" style={{ textAlign: 'right' }}>
                    {row.qty}
                  </td>
                  <td className="mono">{row.pcode}</td>
                  <td>{row.dseName || <span style={{ color: '#f59e0b' }}>—</span>}</td>
                  <td>{row.channel || <span style={{ color: '#f59e0b' }}>—</span>}</td>
                  <td>
                    {row.lat !== null && row.lng !== null ? (
                      <span className="gps-badge ok">✓ GPS</span>
                    ) : (
                      <span className="gps-badge miss">Missing</span>
                    )}
                  </td>
                </tr>
              ))}
              {filteredRows.length === 0 && (
                <tr>
                  <td colSpan={COLUMNS.length + 1} style={{ textAlign: 'center', padding: 30, color: '#94a3b8' }}>
                    No rows match the active column filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="modal-foot">
          <div style={{ fontSize: 12, color: '#94a3b8' }}>
            Only the <strong>{filteredRows.length}</strong> filtered rows ({stats.gpsOk} stores with GPS) will be uploaded to Vehicle Selection.
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn-primary"
              disabled={filteredRows.length === 0 || stats.gpsOk === 0}
              onClick={() => onProceedToVehicles(filteredRows)}
            >
              <Sparkles size={15} /> Select Vehicles & Generate Plan ({filteredRows.length}) →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
