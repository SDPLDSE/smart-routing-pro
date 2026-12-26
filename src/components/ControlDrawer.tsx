import React, { useRef } from 'react';
import {
  Building2,
  ChevronLeft,
  Download,
  FileSpreadsheet,
  Flag,
  FolderOpen,
  MessageCircle,
  Pentagon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Trash2,
  Truck,
  Upload,
  X,
} from 'lucide-react';
import { BranchDepot, DeletedStoreEntry, StoreRecord } from '../types';
import {
  downloadSampleBranchTemplate,
  downloadSampleStoreTemplate,
} from '../utils/excel';
import { formatCurrencyINR } from '../utils/geo';

interface ControlDrawerProps {
  open: boolean;
  onClose: () => void;
  branches: BranchDepot[];
  activeBranch: BranchDepot | null;
  onSelectBranch: (id: string) => void;
  onUploadBranchFile: (file: File) => void;
  onUploadStoreFile: (file: File) => void;
  rawStoreCount: number;
  storeFileName: string;
  hasClusters: boolean;
  onOpenOptimizeModal: () => void;
  isDrawingLasso: boolean;
  onToggleLasso: () => void;
  onRecalculateAll: () => void;
  onEqualShareRedistribute: () => void;
  onAddVehicle: () => void;
  flagEnabled: boolean;
  onToggleFlagEnabled: (enabled: boolean) => void;
  flagThreshold: number;
  onChangeFlagThreshold: (val: number) => void;
  onDownloadHighValueStores: () => void;
  onExportResults: () => void;
  onExportSummary: () => void;
  onExportLeap: () => void;
  onExportCombined: () => void;
  onShareWhatsApp: () => void;
  onSaveSessionJson: () => void;
  onLoadSessionJson: (file: File) => void;
  deletedStores: DeletedStoreEntry[];
  onUndoDelete: (idx: number) => void;
  vehicleNames: string[];
  totalAmount: number;
  statusMessage: string;
  onPickDepotOnMap: () => void;
  isPickingDepot: boolean;
  clusters: StoreRecord[][];
}

export const ControlDrawer: React.FC<ControlDrawerProps> = ({
  open,
  onClose,
  branches,
  activeBranch,
  onSelectBranch,
  onUploadBranchFile,
  onUploadStoreFile,
  rawStoreCount,
  storeFileName,
  hasClusters,
  onOpenOptimizeModal,
  isDrawingLasso,
  onToggleLasso,
  onRecalculateAll,
  onEqualShareRedistribute,
  onAddVehicle,
  flagEnabled,
  onToggleFlagEnabled,
  flagThreshold,
  onChangeFlagThreshold,
  onDownloadHighValueStores,
  onExportResults,
  onExportSummary,
  onExportLeap,
  onExportCombined,
  onShareWhatsApp,
  onSaveSessionJson,
  onLoadSessionJson,
  deletedStores,
  onUndoDelete,
  vehicleNames,
  totalAmount,
  statusMessage,
  onPickDepotOnMap,
  isPickingDepot,
}) => {
  const brnInputRef = useRef<HTMLInputElement>(null);
  const storeInputRef = useRef<HTMLInputElement>(null);
  const sessionInputRef = useRef<HTMLInputElement>(null);

  return (
    <aside className={`left-drawer ${open ? '' : 'collapsed'}`}>
      <div className="panel-header">
        <h3>
          <SlidersHorizontal size={15} color="#38bdf8" />
          Routing Controls
        </h3>
        <button className="btn-icon" onClick={onClose} title="Collapse panel">
          <ChevronLeft size={16} />
        </button>
      </div>

      <div className="panel-scroll">
        {/* 1. Separate Branch (BRN) Upload & Selector */}
        <div className="section-card">
          <div className="section-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Building2 size={12} color="#38bdf8" /> 1. Branch (BRN) Depot Sheet
            </span>
            <button
              className="btn-icon"
              onClick={downloadSampleBranchTemplate}
              title="Download Sample BRN Template"
              style={{ padding: 2 }}
            >
              <Download size={12} />
            </button>
          </div>

          <input
            ref={brnInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadBranchFile(f);
              e.target.value = '';
            }}
          />

          <div className="grid-2">
            <button
              className="btn btn-primary btn-sm"
              onClick={() => brnInputRef.current?.click()}
            >
              <Upload size={12} /> Upload BRN
            </button>
            <button
              className={`btn btn-sm ${isPickingDepot ? 'btn-amber' : 'btn-ghost'}`}
              onClick={onPickDepotOnMap}
              title="Click anywhere on map to set depot coordinates"
            >
              {isPickingDepot ? <X size={12} /> : <Building2 size={12} />}
              {isPickingDepot ? 'Cancel' : 'Pin Depot'}
            </button>
          </div>

          {branches.length > 0 && (
            <div>
              <label className="field-label">Active Round-Trip Depot</label>
              <select
                className="select"
                value={activeBranch?.id ?? ''}
                onChange={(e) => onSelectBranch(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.code ? ` (${b.code})` : ''}
                  </option>
                ))}
              </select>
              {activeBranch && (
                <div className="mono" style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                  {activeBranch.lat.toFixed(6)}, {activeBranch.lng.toFixed(6)}
                </div>
              )}
            </div>
          )}

          {branches.length === 0 && (
            <div style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.35 }}>
              Upload a separate BRN Excel with Branch Name & GPS (or Pin Depot on the map).
            </div>
          )}
        </div>

        {/* 2. Stores Excel Upload */}
        <div className="section-card">
          <div className="section-label">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <FileSpreadsheet size={12} color="#10b981" /> 2. Stores / Invoices Excel
            </span>
            <button
              className="btn-icon"
              onClick={downloadSampleStoreTemplate}
              title="Download Sample Store Template"
              style={{ padding: 2 }}
            >
              <Download size={12} />
            </button>
          </div>

          <input
            ref={storeInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadStoreFile(f);
              e.target.value = '';
            }}
          />

          <button
            className="btn btn-emerald"
            onClick={() => storeInputRef.current?.click()}
          >
            <Upload size={14} /> Upload Store GPS Sheet
          </button>

          {rawStoreCount > 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-main)', lineHeight: 1.4 }}>
              <strong style={{ color: 'var(--emerald)' }}>{rawStoreCount}</strong> bills loaded · ₹
              {formatCurrencyINR(totalAmount)}
              {storeFileName && (
                <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>
                  {storeFileName}
                </div>
              )}
            </div>
          )}

          {rawStoreCount > 0 && (
            <button className="btn btn-primary btn-sm" onClick={onOpenOptimizeModal}>
              <Settings2 size={13} /> Configure Fleet & Optimize
            </button>
          )}
        </div>

        {/* 3. Live Map Editing Tools */}
        {hasClusters && (
          <div className="section-card">
            <div className="section-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Truck size={12} color="#a855f7" /> Fleet Edit Tools
              </span>
            </div>

            <div className="grid-2">
              <button
                className={`btn btn-sm ${isDrawingLasso ? 'btn-rose' : 'btn-amber'}`}
                onClick={onToggleLasso}
              >
                <Pentagon size={12} /> {isDrawingLasso ? 'Cancel Lasso' : 'Polygon Lasso'}
              </button>
              <button className="btn btn-sm btn-violet" onClick={onAddVehicle}>
                <Plus size={12} /> Add Vehicle
              </button>
            </div>

            <button className="btn btn-sm btn-ghost" onClick={onRecalculateAll}>
              <RefreshCw size={12} /> Recalculate All Round-Trips
            </button>

            <button
              className="btn btn-sm btn-primary"
              onClick={onEqualShareRedistribute}
              title="Divide all loaded stores equally across active vehicles"
            >
              ⚖️ Equal Share Across Vehicles
            </button>
          </div>
        )}

        {/* 4. Flag Amount Threshold */}
        <div className="section-card">
          <div className="section-label">
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
              }}
              title="Tick to display waving flags on stores above threshold"
            >
              <input
                type="checkbox"
                checked={flagEnabled}
                onChange={(e) => onToggleFlagEnabled(e.target.checked)}
              />
              <Flag size={12} color="#f59e0b" /> High-Value Flag
            </label>
            <button
              className="btn-icon"
              onClick={onDownloadHighValueStores}
              disabled={!hasClusters}
              title="Download High-Value Stores above threshold (with Vehicle & full details)"
            >
              <Download size={13} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="number"
              className="input mono"
              min={0}
              step={1000}
              value={flagThreshold}
              onChange={(e) => onChangeFlagThreshold(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {flagEnabled
              ? `Showing ONLY flagged stores > ₹${formatCurrencyINR(flagThreshold)} on map.`
              : `OFF — Tick above to show only stores > ₹${formatCurrencyINR(flagThreshold)}.`}
          </div>
        </div>

        {/* 5. Exports & Sharing */}
        {hasClusters && (
          <div className="section-card">
            <div className="section-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Download size={12} color="#38bdf8" /> Exports & Sharing
              </span>
            </div>

            <div className="grid-2">
              <button className="btn btn-sm btn-violet" onClick={onExportResults}>
                <FileSpreadsheet size={12} /> Results
              </button>
              <button className="btn btn-sm btn-emerald" onClick={onExportSummary}>
                <FileSpreadsheet size={12} /> Summary
              </button>
              <button className="btn btn-sm btn-primary" onClick={onExportLeap}>
                <Truck size={12} /> LEAP Import
              </button>
              <button className="btn btn-sm btn-ghost" onClick={onExportCombined}>
                <Download size={12} /> All 3 Sheets
              </button>
            </div>

            <button className="btn btn-sm btn-whatsapp" onClick={onShareWhatsApp}>
              <MessageCircle size={13} /> Share Summary to WhatsApp
            </button>

            <div className="grid-2">
              <button className="btn btn-sm btn-ghost" onClick={onSaveSessionJson}>
                <Save size={12} /> Save JSON
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => sessionInputRef.current?.click()}
              >
                <FolderOpen size={12} /> Load JSON
              </button>
            </div>
            <input
              ref={sessionInputRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onLoadSessionJson(f);
                e.target.value = '';
              }}
            />
          </div>
        )}

        {/* 6. Deleted Stores Recovery */}
        {deletedStores.length > 0 && (
          <div className="section-card" style={{ borderColor: 'rgba(244, 63, 94, 0.45)' }}>
            <div className="section-label" style={{ color: 'var(--rose)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Trash2 size={12} /> Deleted Stores ({deletedStores.length})
              </span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 160, overflowY: 'auto' }}>
              {deletedStores.map((entry, idx) => (
                <div
                  key={`${entry.store.uid}_${entry.deletedAt}`}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    padding: '5px 7px',
                    borderRadius: 7,
                    background: 'var(--bg-panel-solid)',
                    border: '1px solid var(--border)',
                    color: 'var(--text-main)',
                    fontSize: 10.5,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        fontWeight: 600,
                      }}
                    >
                      {entry.store.customerName}
                    </div>
                    <div style={{ fontSize: 9.5, color: 'var(--text-muted)' }}>
                      {vehicleNames[entry.originalVehicleIdx] ?? `V${entry.originalVehicleIdx + 1}`} · ₹
                      {formatCurrencyINR(entry.store.netAmount)}
                    </div>
                  </div>
                  <button
                    className="btn btn-sm btn-emerald"
                    style={{ padding: '3px 7px', fontSize: 10 }}
                    onClick={() => onUndoDelete(idx)}
                  >
                    <RotateCcw size={10} /> Undo
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {statusMessage && (
          <div
            style={{
              fontSize: 10.5,
              color: 'var(--text-muted)',
              padding: '6px 8px',
              borderRadius: 8,
              background: 'var(--bg-card)',
              border: '1px solid var(--border)',
              lineHeight: 1.4,
            }}
          >
            {statusMessage}
          </div>
        )}
      </div>
    </aside>
  );
};