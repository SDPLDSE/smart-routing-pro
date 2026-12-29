import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckSquare, SlidersHorizontal, Trash2, Truck, X } from 'lucide-react';
import { ControlDrawer } from './components/ControlDrawer';
import { DriverView } from './components/DriverView';
import { LeapPreviewModal } from './components/LeapPreviewModal';
import { LoginPage } from './components/LoginPage';
import { BranchMappingModal, MappingModal } from './components/MappingModal';
import { ServerSettingsModal, ShareQrModal, TransferModal } from './components/Modals';
import { RouteMap } from './components/RouteMap';
import { SummaryPanel } from './components/SummaryPanel';
import { TopBar } from './components/TopBar';
import {
  GeneratePlanPayload,
  getVehicleSelectionSignature,
  VehicleSelectorModal,
} from './components/VehicleSelectorModal';
import {
  ALL_CHANNELS,
  COLOR_PALETTE,
  DEFAULT_BILLS_PER_VEHICLE,
  DEFAULT_FLAG_THRESHOLD,
  DEFAULT_NEON_CONNECTION_STRING,
  DEFAULT_OSRM_SETTINGS,
  DEFAULT_VEHICLE_COUNT,
  PRELOADED_BRANCHES,
  STORAGE_KEYS,
} from './constants';
import { enrichLeapRowsFromNeon, saveDriverRouteToNeon } from './services/neon';
import {
  checkLocalOsrmHealth,
  fetchLocalRoundTripRoute,
  geometryToMetrics,
} from './services/osrm';
import {
  clusterStores,
  clusterStoresEqualShare,
  optimizeVehicleRouteAsync,
} from './solver/optimizer';
import {
  BranchColumnMapping,
  BranchDepot,
  DeletedStoreEntry,
  EnhancedLeapRow,
  MapStyleKey,
  OsrmHealthStatus,
  OsrmSettings,
  RouteGeometry,
  SessionSnapshot,
  StoreColumnMapping,
  StoreRecord,
  VehicleConfig,
  VehicleMetrics,
  VehicleSelection,
} from './types';
import {
  autoDetectBranchMapping,
  autoDetectStoreMapping,
  buildBranchesFromRaw,
  buildStoresFromRaw,
  enhancedRowsToStoreRecords,
  exportCombinedExcel,
  exportHighValueStoresExcel,
  exportLeapExcel,
  exportResultsExcel,
  exportSummaryExcel,
  isLeapFormat,
  parseAndDeduplicateLeap,
  ParsedSheetRaw,
  readSpreadsheet,
} from './utils/excel';
import { isPointInPolygon } from './utils/geo';
import {
  buildDriverPayload,
  buildWhatsAppSummaryText,
  encodeDriverUrl,
} from './utils/share';

function readStoredJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [hashRoute, setHashRoute] = useState(window.location.hash);

  useEffect(() => {
    const onHash = () => setHashRoute(window.location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (hashRoute.startsWith('#/driver')) {
    return <DriverView />;
  }

  return <PlannerApp />;
}

function PlannerApp() {
  // ── Branch Login State ──
  const [loggedInBranchAbbr, setLoggedInBranchAbbr] = useState<string>(() =>
    sessionStorage.getItem(STORAGE_KEYS.authBranchAbbr) || ''
  );

  // ── Persistent Settings & Branches ──
  const [osrmSettings, setOsrmSettings] = useState<OsrmSettings>(() =>
    readStoredJson(STORAGE_KEYS.osrmSettings, DEFAULT_OSRM_SETTINGS)
  );
  const [osrmHealth, setOsrmHealth] = useState<OsrmHealthStatus>({
    state: 'checking',
    message: 'Checking Local OSRM...',
  });
  const [mapStyle, setMapStyle] = useState<MapStyleKey>(() =>
    readStoredJson(STORAGE_KEYS.mapStyle, 'positron')
  );
  const [flagEnabled, setFlagEnabled] = useState<boolean>(false);
  const [flagThreshold, setFlagThreshold] = useState<number>(() =>
    readStoredJson(STORAGE_KEYS.flagThreshold, DEFAULT_FLAG_THRESHOLD)
  );
  const [branches, setBranches] = useState<BranchDepot[]>(() => {
    const stored = readStoredJson<BranchDepot[]>(STORAGE_KEYS.branches, []);
    return stored.length > 0 ? stored : PRELOADED_BRANCHES;
  });
  const [activeBranchId, setActiveBranchId] = useState<string>(() =>
    localStorage.getItem(STORAGE_KEYS.activeBranchId) || ''
  );

  // ── LEAP + Neon + Vehicle Selector Workflow State ──
  const [leapPreviewOpen, setLeapPreviewOpen] = useState(false);
  const [leapFileName, setLeapFileName] = useState('');
  const [leapRows, setLeapRows] = useState<EnhancedLeapRow[]>([]);
  const [leapNeonStatus, setLeapNeonStatus] = useState('');
  const [filteredLeapRows, setFilteredLeapRows] = useState<EnhancedLeapRow[]>([]);
  const [vehicleSelectorOpen, setVehicleSelectorOpen] = useState(false);
  const [lockedGroupKeys, setLockedGroupKeys] = useState<string[]>([]);

  // ── Visual Map State ──
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    readStoredJson(STORAGE_KEYS.darkMode, false)
  );
  const [is3D, setIs3D] = useState(false);
  const [showExtrusions, setShowExtrusions] = useState(false);
  const [showReturnLegs, setShowReturnLegs] = useState(true);
  const [animatePulses, setAnimatePulses] = useState(true);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', darkMode ? 'dark' : 'light');
    localStorage.setItem(STORAGE_KEYS.darkMode, JSON.stringify(darkMode));
  }, [darkMode]);
  const [leftOpen, setLeftOpen] = useState(() => window.innerWidth > 960);
  const [rightOpen, setRightOpen] = useState(() => window.innerWidth > 960);
  const [focusTarget, setFocusTarget] = useState<{ lat: number; lng: number; ts: number } | null>(
    null
  );

  // ── Raw Excel Upload State ──
  const [storeRawSheet, setStoreRawSheet] = useState<ParsedSheetRaw | null>(null);
  const [storeColumnMapping, setStoreColumnMapping] = useState<StoreColumnMapping>({
    customerCode: '',
    customerName: '',
    invoiceNo: '',
    invoiceDate: '',
    netAmount: '',
    lat: '',
    lng: '',
    category: '',
  });
  const [rawStoreCount, setRawStoreCount] = useState(0);
  const [rawTotalAmount, setRawTotalAmount] = useState(0);
  const [inlineBrnFallback, setInlineBrnFallback] = useState<BranchDepot | null>(null);

  const [branchRawSheet, setBranchRawSheet] = useState<ParsedSheetRaw | null>(null);
  const [branchColumnMapping, setBranchColumnMapping] = useState<BranchColumnMapping>({
    branchName: '',
    branchCode: '',
    lat: '',
    lng: '',
  });

  // ── Optimization State ──
  const [activeDepot, setActiveDepot] = useState<BranchDepot | null>(null);
  const [vehicleConfigs, setVehicleConfigs] = useState<VehicleConfig[]>([]);
  const [clusters, setClusters] = useState<StoreRecord[][]>([]);
  const [vehicleColors, setVehicleColors] = useState<string[]>([]);
  const [vehicleGeometries, setVehicleGeometries] = useState<RouteGeometry[]>([]);
  const [vehicleMetrics, setVehicleMetrics] = useState<VehicleMetrics[]>([]);
  const [vehicleVisibility, setVehicleVisibility] = useState<boolean[]>([]);
  const [hoveredVehicleIdx, setHoveredVehicleIdx] = useState<number | null>(null);
  const [deletedStores, setDeletedStores] = useState<DeletedStoreEntry[]>([]);

  // ── Modals & Interactive Modes ──
  const [optimizeModalOpen, setOptimizeModalOpen] = useState(false);
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDrawingLasso, setIsDrawingLasso] = useState(false);
  const [isPickingDepot, setIsPickingDepot] = useState(false);
  const [selectedStoreUids, setSelectedStoreUids] = useState<string[]>([]);
  const [loadingMsg, setLoadingMsg] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [toast, setToast] = useState('');

  const [transferState, setTransferState] = useState<{
    open: boolean;
    items: Array<{ vIdx: number; store: StoreRecord }>;
    excludeVIdx: number | null;
    label?: string;
  }>({ open: false, items: [], excludeVIdx: null });

  const [shareState, setShareState] = useState<{
    open: boolean;
    vehicleName: string;
    url: string;
    stopCount: number;
  }>({ open: false, vehicleName: '', url: '', stopCount: 0 });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  }, []);

  // Persist user preferences
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.osrmSettings, JSON.stringify(osrmSettings));
  }, [osrmSettings]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.mapStyle, JSON.stringify(mapStyle));
  }, [mapStyle]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.flagThreshold, JSON.stringify(flagThreshold));
  }, [flagThreshold]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.branches, JSON.stringify(branches));
  }, [branches]);

  useEffect(() => {
    if (activeBranchId) localStorage.setItem(STORAGE_KEYS.activeBranchId, activeBranchId);
  }, [activeBranchId]);

  const currentBranch = useMemo(() => {
    return (
      branches.find((b) => b.id === activeBranchId) ??
      branches[0] ??
      inlineBrnFallback ??
      activeDepot ??
      null
    );
  }, [branches, activeBranchId, inlineBrnFallback, activeDepot]);

  // Keep activeDepot synced when branch dropdown changes before optimization
  useEffect(() => {
    if (currentBranch && clusters.length === 0) {
      setActiveDepot(currentBranch);
    }
  }, [currentBranch, clusters.length]);

  // Local OSRM health check
  const runHealthCheck = useCallback(
    async (cfg: OsrmSettings) => {
      setOsrmHealth({ state: 'checking', message: 'Checking Local OSRM...' });
      const res = await checkLocalOsrmHealth(
        cfg,
        currentBranch?.lat ?? 8.373086,
        currentBranch?.lng ?? 77.084457
      );
      setOsrmHealth(res);
    },
    [currentBranch?.lat, currentBranch?.lng]
  );

  useEffect(() => {
    runHealthCheck(osrmSettings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Customer aggregated totals (for High-Value Flagging & 3D Value Pillars)
  const customerTotals = useMemo(() => {
    const map: Record<string, number> = {};
    clusters.flat().forEach((s) => {
      map[s.customerCode] = (map[s.customerCode] ?? 0) + s.netAmount;
    });
    deletedStores.forEach((d) => {
      map[d.store.customerCode] = (map[d.store.customerCode] ?? 0) + d.store.netAmount;
    });
    return map;
  }, [clusters, deletedStores]);

  // ── Route Geometry Computation Helper (Local OSRM / Offline fallback) ──
  const refreshVehicles = useCallback(
    async (
      indices: number[],
      nextClusters: StoreRecord[][],
      depot: BranchDepot,
      reoptimize: boolean,
      settings: OsrmSettings
    ) => {
      const updatedClusters = nextClusters.map((c) => [...c]);

      setVehicleMetrics((prev) => {
        const copy = [...prev];
        indices.forEach((idx) => {
          copy[idx] = {
            distKm: 0,
            deliveryDistKm: 0,
            returnDistKm: 0,
            durationSec: 0,
            timeStr: '...',
            status: 'calculating',
            source: 'estimated',
          };
        });
        return copy;
      });

      setLoadingMsg(`Computing ${indices.length} Round-Trip route(s) in parallel...`);
      const BATCH_SIZE = 4;
      for (let start = 0; start < indices.length; start += BATCH_SIZE) {
        const batch = indices.slice(start, start + BATCH_SIZE);
        setLoadingMsg(
          `Computing Round-Trips ${start + 1}–${Math.min(start + BATCH_SIZE, indices.length)} of ${indices.length}...`
        );
        await Promise.all(
          batch.map(async (idx) => {
            if (updatedClusters[idx].length === 0) {
              setVehicleGeometries((prev) => {
                const copy = [...prev];
                copy[idx] = {
                  deliveryCoords: [],
                  returnCoords: [],
                  deliveryDistM: 0,
                  deliveryDurSec: 0,
                  returnDistM: 0,
                  returnDurSec: 0,
                  totalDistM: 0,
                  totalDurSec: 0,
                  segments: [],
                  source: 'estimated',
                };
                return copy;
              });
              setVehicleMetrics((prev) => {
                const copy = [...prev];
                copy[idx] = {
                  distKm: 0,
                  deliveryDistKm: 0,
                  returnDistKm: 0,
                  durationSec: 0,
                  timeStr: '00:00:00',
                  status: 'ready',
                  source: 'estimated',
                };
                return copy;
              });
              return;
            }

            if (reoptimize) {
              updatedClusters[idx] = await optimizeVehicleRouteAsync(
                updatedClusters[idx],
                depot,
                settings
              );
              setClusters(updatedClusters.map((c) => [...c]));
            }

            const geo = await fetchLocalRoundTripRoute(depot, updatedClusters[idx], settings);
            setVehicleGeometries((prev) => {
              const copy = [...prev];
              copy[idx] = geo;
              return copy;
            });
            setVehicleMetrics((prev) => {
              const copy = [...prev];
              copy[idx] = geometryToMetrics(geo);
              return copy;
            });
          })
        );
      }
      setLoadingMsg('');
    },
    []
  );

  // ── Upload Branch (BRN) Sheet ──
  const handleUploadBranchFile = async (file: File) => {
    try {
      const sheet = await readSpreadsheet(file);
      if (sheet.rows.length === 0) {
        showToast('BRN file appears empty.');
        return;
      }
      setBranchRawSheet(sheet);
      setBranchColumnMapping(autoDetectBranchMapping(sheet.columns));
      setBranchModalOpen(true);
    } catch (e) {
      showToast(`Failed to read BRN sheet: ${(e as Error).message}`);
    }
  };

  const handleConfirmBranches = () => {
    if (!branchRawSheet) return;
    const parsed = buildBranchesFromRaw(branchRawSheet.rows, branchColumnMapping);
    if (parsed.length === 0) {
      showToast('No valid BRN coordinates found.');
      return;
    }
    setBranches(parsed);
    setActiveBranchId(parsed[0].id);
    setActiveDepot(parsed[0]);
    setBranchModalOpen(false);
    setStatusMessage(`Loaded ${parsed.length} branch depots from ${branchRawSheet.fileName}.`);
    showToast(`Loaded ${parsed.length} branch location(s). Active depot: ${parsed[0].name}`);
    setFocusTarget({ lat: parsed[0].lat, lng: parsed[0].lng, ts: Date.now() });
  };

  // ── Upload Stores Excel / LEAP CSV ──
  const handleUploadStoreFile = async (file: File) => {
    try {
      const sheet = await readSpreadsheet(file);
      if (sheet.rows.length === 0) {
        showToast('Store Excel file is empty.');
        return;
      }

      // Check if this is a LEAP report (raw item-level or enhanced)
      if (isLeapFormat(sheet.columns)) {
        setLoadingMsg('Deduplicating invoices & enriching store data...');
        const deduped = parseAndDeduplicateLeap(sheet.rows);
        try {
          const { enriched, matchedGps, matchedDse, totalUniqueStores } =
            await enrichLeapRowsFromNeon(deduped, DEFAULT_NEON_CONNECTION_STRING);
          setLeapRows(enriched);
          setLeapFileName(sheet.fileName);
          setLeapNeonStatus(
            `Database connected · ${enriched.length} unique invoices · ${matchedGps}/${totalUniqueStores} stores GPS matched · ${matchedDse}/${enriched.length} DSE names`
          );
          setLeapPreviewOpen(true);
          setStatusMessage(
            `Enhanced ${enriched.length} invoices from ${sheet.fileName} (${matchedGps}/${totalUniqueStores} GPS matched).`
          );
        } catch (neonErr) {
          setLeapRows(deduped);
          setLeapFileName(sheet.fileName);
          setLeapNeonStatus(
            `Database lookup failed (${(neonErr as Error).message}) — showing parsed rows.`
          );
          setLeapPreviewOpen(true);
        } finally {
          setLoadingMsg('');
        }
        return;
      }

      // Fallback: standard GPS Excel with explicit Latitude/Longitude columns
      const detected = autoDetectStoreMapping(sheet.columns);
      const preview = buildStoresFromRaw(sheet.rows, detected);
      setStoreRawSheet(sheet);
      setStoreColumnMapping(detected);
      setRawStoreCount(preview.stores.length);
      setRawTotalAmount(preview.stores.reduce((s, x) => s + x.netAmount, 0));
      setInlineBrnFallback(preview.inlineBrnRow);
      setOptimizeModalOpen(true);
      setStatusMessage(
        `Parsed ${preview.stores.length} bills from ${sheet.fileName}` +
          (preview.skippedCount ? ` (${preview.skippedCount} rows skipped for missing GPS)` : '') +
          '.'
      );
    } catch (e) {
      setLoadingMsg('');
      showToast(`Failed to read Excel: ${(e as Error).message}`);
    }
  };

  const handleProceedToVehicles = (filtered: EnhancedLeapRow[]) => {
    setFilteredLeapRows(filtered);
    setLeapPreviewOpen(false);
    setVehicleSelectorOpen(true);
  };

  const handleGeneratePlanFromSelector = async (payload: GeneratePlanPayload) => {
    const depotToUse = currentBranch ?? branches[0];
    if (!depotToUse) {
      showToast('Please select a Home Branch (BRN) depot first.');
      return;
    }

    const enabledSelections = payload.selections.filter((s) => s.enabled);
    if (enabledSelections.length === 0) {
      showToast('Tick at least one vehicle (e.g. V1, V2, V3).');
      return;
    }

    const { stores: allValidStores, skippedNoGps } =
      enhancedRowsToStoreRecords(filteredLeapRows);
    if (allValidStores.length === 0) {
      showToast('No stores with valid GPS coordinates in filtered rows.');
      return;
    }

    const configs: VehicleConfig[] = enabledSelections.map((sel) => ({
      id: sel.id,
      name: sel.name,
      maxBills: Math.max(
        sel.maxBills,
        Math.ceil(allValidStores.length / enabledSelections.length) + 2
      ),
      allowedChannels: [...ALL_CHANNELS],
    }));

    const rawClusters: StoreRecord[][] = enabledSelections.map(() => []);
    const claimedUids = new Set<string>();

    // Group enabled vehicles that share the exact same DSE/Channel selection
    const groups = new Map<string, number[]>();
    enabledSelections.forEach((sel, idx) => {
      const sig = getVehicleSelectionSignature(sel);
      const list = groups.get(sig) ?? [];
      list.push(idx);
      groups.set(sig, list);
    });

    groups.forEach((memberIndices) => {
      const rep = enabledSelections[memberIndices[0]];
      const dseSet = new Set(rep.selectedDses);
      const chSet = new Set(rep.selectedChannels);
      const groupStores: StoreRecord[] = [];

      allValidStores.forEach((st) => {
        if (claimedUids.has(st.uid)) return;
        const dKey = (st.dseCode || st.dseName || 'UNASSIGNED_DSE').trim();
        const cKey = (st.category || 'Other').trim();
        const match =
          rep.mode === 'dse'
            ? dseSet.has(dKey)
            : chSet.has(cKey) && dseSet.has(dKey);
        if (match) {
          claimedUids.add(st.uid);
          groupStores.push(st);
        }
      });

      if (groupStores.length === 0) return;

      if (memberIndices.length === 1) {
        rawClusters[memberIndices[0]] = groupStores;
      } else if (payload.equalShare) {
        const split = clusterStoresEqualShare(
          groupStores,
          depotToUse,
          memberIndices.length
        );
        memberIndices.forEach((vIdx, pos) => {
          rawClusters[vIdx] = split[pos] ?? [];
        });
      } else {
        const groupConfigs = memberIndices.map((vIdx) => ({
          ...configs[vIdx],
          maxBills: DEFAULT_BILLS_PER_VEHICLE,
        }));
        const { clusters: distributed } = clusterStores(
          groupStores,
          depotToUse,
          groupConfigs
        );
        memberIndices.forEach((vIdx, pos) => {
          rawClusters[vIdx] = distributed[pos] ?? [];
        });
      }
    });

    const routedCount = rawClusters.reduce((s, c) => s + c.length, 0);
    if (routedCount === 0) {
      showToast('No invoices matched the selected DSEs / Channels.');
      return;
    }

    setVehicleSelectorOpen(false);
    setDeletedStores([]);
    setLockedGroupKeys(enabledSelections.map((sel) => getVehicleSelectionSignature(sel)));
    setVehicleConfigs(configs);
    setActiveDepot(depotToUse);
    setRawStoreCount(routedCount);
    setRawTotalAmount(rawClusters.flat().reduce((s, x) => s + x.netAmount, 0));

    const colors = configs.map((_, i) => COLOR_PALETTE[i % COLOR_PALETTE.length]);
    setVehicleColors(colors);
    setVehicleVisibility(configs.map(() => true));

    setClusters(rawClusters);
    setVehicleGeometries(
      configs.map(() => ({
        deliveryCoords: [],
        returnCoords: [],
        deliveryDistM: 0,
        deliveryDurSec: 0,
        returnDistM: 0,
        returnDurSec: 0,
        totalDistM: 0,
        totalDurSec: 0,
        segments: [],
        source: 'estimated',
      }))
    );
    setVehicleMetrics(
      configs.map((_, idx) => ({
        distKm: 0,
        deliveryDistKm: 0,
        returnDistKm: 0,
        durationSec: 0,
        timeStr: rawClusters[idx].length ? '...' : '00:00:00',
        status: rawClusters[idx].length ? 'calculating' : 'ready',
        source: 'estimated',
      }))
    );

    const activeIndices = rawClusters
      .map((c, i) => (c.length > 0 ? i : -1))
      .filter((i) => i !== -1);

    setStatusMessage(
      `Generated plan for ${activeIndices.length} vehicles (${routedCount} bills` +
        (skippedNoGps ? `, ${skippedNoGps} skipped without GPS` : '') +
        ').'
    );

    await refreshVehicles(activeIndices, rawClusters, depotToUse, true, osrmSettings);
  };

  // ── Start Full Round-Trip Fleet Optimization ──
  const handleStartOptimize = async (
    configs: VehicleConfig[],
    mapping: StoreColumnMapping
  ) => {
    if (!storeRawSheet) return;
    const { stores, inlineBrnRow } = buildStoresFromRaw(storeRawSheet.rows, mapping);
    if (stores.length === 0) {
      showToast('No valid store coordinates after column mapping.');
      return;
    }

    const depotToUse = currentBranch ?? inlineBrnRow;
    if (!depotToUse) {
      showToast('Please upload a BRN sheet or pin a depot location first.');
      return;
    }

    setOptimizeModalOpen(false);
    setDeletedStores([]);
    setVehicleConfigs(configs);
    setActiveDepot(depotToUse);
    setRawStoreCount(stores.length);
    setRawTotalAmount(stores.reduce((s, x) => s + x.netAmount, 0));

    const colors = configs.map((_, i) => COLOR_PALETTE[i % COLOR_PALETTE.length]);
    setVehicleColors(colors);
    setVehicleVisibility(configs.map(() => true));

    setLoadingMsg('Clustering bills across vehicles...');
    const { clusters: initialClusters, unassignedOverflow } = clusterStores(
      stores,
      depotToUse,
      configs
    );

    setClusters(initialClusters);
    setVehicleGeometries(
      configs.map(() => ({
        deliveryCoords: [],
        returnCoords: [],
        deliveryDistM: 0,
        deliveryDurSec: 0,
        returnDistM: 0,
        returnDurSec: 0,
        totalDistM: 0,
        totalDurSec: 0,
        segments: [],
        source: 'estimated',
      }))
    );
    setVehicleMetrics(
      configs.map(() => ({
        distKm: 0,
        deliveryDistKm: 0,
        returnDistKm: 0,
        durationSec: 0,
        timeStr: '00:00:00',
        status: 'idle',
        source: 'estimated',
      }))
    );

    const nonEmptyIndices = initialClusters
      .map((c, idx) => (c.length > 0 ? idx : -1))
      .filter((i) => i >= 0);

    await refreshVehicles(nonEmptyIndices, initialClusters, depotToUse, true, osrmSettings);

    if (window.innerWidth > 960) {
      setRightOpen(true);
    } else {
      setLeftOpen(false);
      setRightOpen(true);
    }

    const srcNote = osrmHealth.state === 'online' ? 'Local OSRM roads' : 'Estimated (Local OSRM offline)';
    setStatusMessage(
      `Optimized ${stores.length} bills across ${nonEmptyIndices.length}/${configs.length} active vehicles (${srcNote}).` +
        (unassignedOverflow > 0 ? ` ${unassignedOverflow} overflow bills forced to nearest vehicle.` : '')
    );
    showToast(`Round-trip routes ready (${nonEmptyIndices.length} active vehicles).`);
  };

  // ── Polygon Lasso Bulk Transfer ──
  const handleLassoComplete = useCallback(
    (polyLngLat: [number, number][]) => {
      setIsDrawingLasso(false);
      const captured: Array<{ vIdx: number; store: StoreRecord }> = [];
      clusters.forEach((cluster, vIdx) => {
        if (!(vehicleVisibility[vIdx] ?? true)) return;
        cluster.forEach((store) => {
          if (isPointInPolygon(store.lng, store.lat, polyLngLat)) {
            captured.push({ vIdx, store });
          }
        });
      });
      if (captured.length === 0) {
        showToast('No visible stores found inside the drawn polygon.');
        return;
      }
      setTransferState({
        open: true,
        items: captured,
        excludeVIdx: null,
        label: `Captured ${captured.length} visible store(s) inside polygon. Select target vehicle:`,
      });
    },
    [clusters, vehicleVisibility, showToast]
  );

  const handleOpenTransferSingle = useCallback(
    (vIdx: number, sIdx: number) => {
      const store = clusters[vIdx]?.[sIdx];
      if (!store) return;
      setTransferState({
        open: true,
        items: [{ vIdx, store }],
        excludeVIdx: vIdx,
        label: `Move "${store.customerName}" (${store.invoiceNo || store.customerCode}) to:`,
      });
    },
    [clusters]
  );

  const handleExecuteTransfer = async (targetIdx: number) => {
    if (!activeDepot) return;
    const items = transferState.items;
    setTransferState({ open: false, items: [], excludeVIdx: null });

    const next = clusters.map((c) => [...c]);
    const affected = new Set<number>([targetIdx]);

    for (const item of items) {
      if (item.vIdx === targetIdx) continue;
      const srcIdx = next[item.vIdx].findIndex((s) => s.uid === item.store.uid);
      if (srcIdx !== -1) {
        const [moved] = next[item.vIdx].splice(srcIdx, 1);
        next[targetIdx].push(moved);
        affected.add(item.vIdx);
      }
    }

    setClusters(next);
    await refreshVehicles(
      Array.from(affected).sort((a, b) => a - b),
      next,
      activeDepot,
      true,
      osrmSettings
    );
    showToast(`Transferred ${items.length} store(s) to ${vehicleConfigs[targetIdx]?.name ?? `V${targetIdx + 1}`}.`);
  };

  // ── Delete / Undo Store ──
  const handleDeleteStore = useCallback(
    async (vIdx: number, sIdx: number) => {
      if (!activeDepot) return;
      const target = clusters[vIdx]?.[sIdx];
      if (!target) return;
      if (!window.confirm(`Remove "${target.customerName}" from this route?`)) return;

      const next = clusters.map((c) => [...c]);
      const [removed] = next[vIdx].splice(sIdx, 1);
      setClusters(next);
      setDeletedStores((prev) => [
        { store: removed, originalVehicleIdx: vIdx, deletedAt: Date.now() },
        ...prev,
      ]);
      await refreshVehicles([vIdx], next, activeDepot, true, osrmSettings);
      showToast('Store removed (undo available in Controls drawer).');
    },
    [clusters, activeDepot, osrmSettings, refreshVehicles, showToast]
  );

  const handleUndoDelete = async (deletedIdx: number) => {
    if (!activeDepot) return;
    const entry = deletedStores[deletedIdx];
    if (!entry) return;
    setDeletedStores((prev) => prev.filter((_, i) => i !== deletedIdx));
    const next = clusters.map((c) => [...c]);
    const destIdx = Math.min(entry.originalVehicleIdx, next.length - 1);
    next[destIdx].push(entry.store);
    setClusters(next);
    await refreshVehicles([destIdx], next, activeDepot, true, osrmSettings);
    showToast(`Restored "${entry.store.customerName}".`);
  };

  // ── Manual Stop Reorder (keeps exact manual sequence without re-running TSP!) ──
  const handleMoveStop = async (vIdx: number, sIdx: number, dir: -1 | 1) => {
    if (!activeDepot) return;
    const targetIdx = sIdx + dir;
    if (targetIdx < 0 || targetIdx >= (clusters[vIdx]?.length ?? 0)) return;
    const next = clusters.map((c) => [...c]);
    const tmp = next[vIdx][sIdx];
    next[vIdx][sIdx] = next[vIdx][targetIdx];
    next[vIdx][targetIdx] = tmp;
    setClusters(next);
    await refreshVehicles([vIdx], next, activeDepot, false, osrmSettings);
  };

  // ── Add New Vehicle Post-Optimization ──
  const handleAddVehicle = () => {
    const newIdx = clusters.length;
    const entered = window.prompt('Enter name for new vehicle:', `V${newIdx + 1}`);
    if (entered === null) return;
    const name = entered.trim() || `V${newIdx + 1}`;
    setClusters((prev) => [...prev, []]);
    setVehicleConfigs((prev) => [
      ...prev,
      {
        id: `veh_${newIdx}_${Date.now()}`,
        name,
        maxBills: DEFAULT_BILLS_PER_VEHICLE,
        allowedChannels: [...ALL_CHANNELS],
      },
    ]);
    setVehicleColors((prev) => [...prev, COLOR_PALETTE[newIdx % COLOR_PALETTE.length]]);
    setVehicleVisibility((prev) => [...prev, true]);
    setVehicleGeometries((prev) => [
      ...prev,
      {
        deliveryCoords: [],
        returnCoords: [],
        deliveryDistM: 0,
        deliveryDurSec: 0,
        returnDistM: 0,
        returnDurSec: 0,
        totalDistM: 0,
        totalDurSec: 0,
        segments: [],
        source: 'estimated',
      },
    ]);
    setVehicleMetrics((prev) => [
      ...prev,
      {
        distKm: 0,
        deliveryDistKm: 0,
        returnDistKm: 0,
        durationSec: 0,
        timeStr: '00:00:00',
        status: 'ready',
        source: 'estimated',
      },
    ]);
    setLockedGroupKeys((prev) => [...prev, `added_${Date.now()}`]);
    showToast(`Added ${name}. Transfer stores via Polygon Lasso or marker popup.`);
  };

  // ── Shared Helper: Re-optimize / Equal-Share strictly within each locked DSE/Channel group ──
  const redistributeWithinLockedGroups = async (equalShareMode: boolean) => {
    const depotToUse = activeDepot ?? currentBranch;
    if (!depotToUse || clusters.length === 0) return;
    const totalCount = clusters.reduce((s, c) => s + c.length, 0);
    if (totalCount === 0) return;

    const groups = new Map<string, number[]>();
    clusters.forEach((_, vIdx) => {
      const key = lockedGroupKeys[vIdx] || 'default';
      const list = groups.get(key) ?? [];
      list.push(vIdx);
      groups.set(key, list);
    });

    const nextClusters: StoreRecord[][] = clusters.map(() => []);
    const nextConfigs = vehicleConfigs.map((c) => ({ ...c }));

    groups.forEach((memberIndices) => {
      const groupStores = memberIndices.flatMap((i) => clusters[i] ?? []);
      if (groupStores.length === 0) return;

      if (memberIndices.length === 1) {
        const idx = memberIndices[0];
        nextClusters[idx] = groupStores;
        nextConfigs[idx] = {
          ...nextConfigs[idx],
          maxBills: equalShareMode ? groupStores.length : DEFAULT_BILLS_PER_VEHICLE,
        };
        return;
      }

      if (equalShareMode) {
        const equalCap = Math.ceil(groupStores.length / memberIndices.length);
        const split = clusterStoresEqualShare(groupStores, depotToUse, memberIndices.length);
        memberIndices.forEach((vIdx, pos) => {
          nextClusters[vIdx] = split[pos] ?? [];
          nextConfigs[vIdx] = { ...nextConfigs[vIdx], maxBills: equalCap };
        });
      } else {
        const groupConfigs = memberIndices.map((vIdx) => ({
          ...nextConfigs[vIdx],
          maxBills: DEFAULT_BILLS_PER_VEHICLE,
        }));
        const { clusters: distributed } = clusterStores(groupStores, depotToUse, groupConfigs);
        memberIndices.forEach((vIdx, pos) => {
          nextClusters[vIdx] = distributed[pos] ?? [];
          nextConfigs[vIdx] = { ...nextConfigs[vIdx], maxBills: DEFAULT_BILLS_PER_VEHICLE };
        });
      }
    });

    setVehicleConfigs(nextConfigs);
    setClusters(nextClusters);
    const allIdx = nextClusters.map((_, i) => i);
    await refreshVehicles(allIdx, nextClusters, depotToUse, true, osrmSettings);
    showToast(
      equalShareMode
        ? 'Equal Share applied within each locked vehicle group.'
        : 'Recalculated round-trips within each locked vehicle group.'
    );
  };

  // ── Recalculate All Round-Trips (restores Normal Planning within locked groups) ──
  const handleRecalculateAll = async () => {
    await redistributeWithinLockedGroups(false);
  };

  // ── Delete One or Multiple Vehicles (redistributes stores within locked group) ──
  const handleDeleteVehicles = async (indicesToDelete: number[]) => {
    const depotToUse = activeDepot ?? currentBranch;
    if (!depotToUse || clusters.length === 0) return;

    const deleteSet = new Set(indicesToDelete);
    if (deleteSet.size === 0) return;
    if (clusters.length - deleteSet.size < 1) {
      showToast('At least 1 vehicle must remain.');
      return;
    }

    const groups = new Map<string, number[]>();
    clusters.forEach((_, vIdx) => {
      const key = lockedGroupKeys[vIdx] || 'default';
      const list = groups.get(key) ?? [];
      list.push(vIdx);
      groups.set(key, list);
    });

    const workingClusters = clusters.map((c) => [...c]);
    const orphanedToDeleted: Array<{ store: StoreRecord; originalVehicleIdx: number; deletedAt: number }> = [];
    const affectedOldIndices = new Set<number>();

    groups.forEach((memberIndices) => {
      const deletedInGroup = memberIndices.filter((i) => deleteSet.has(i));
      const remainingInGroup = memberIndices.filter((i) => !deleteSet.has(i));
      if (deletedInGroup.length === 0) return;

      const deletedStoresInGroup = deletedInGroup.flatMap((i) => workingClusters[i] ?? []);
      if (deletedStoresInGroup.length === 0) return;

      if (remainingInGroup.length === 0) {
        deletedInGroup.forEach((i) => {
          (workingClusters[i] ?? []).forEach((st) => {
            orphanedToDeleted.push({ store: st, originalVehicleIdx: 0, deletedAt: Date.now() });
          });
        });
      } else if (remainingInGroup.length === 1) {
        const targetIdx = remainingInGroup[0];
        workingClusters[targetIdx] = [...workingClusters[targetIdx], ...deletedStoresInGroup];
        affectedOldIndices.add(targetIdx);
      } else {
        const combinedStores = [
          ...remainingInGroup.flatMap((i) => workingClusters[i] ?? []),
          ...deletedStoresInGroup,
        ];
        const groupConfigs = remainingInGroup.map((vIdx) => ({
          ...vehicleConfigs[vIdx],
          maxBills: Math.max(
            DEFAULT_BILLS_PER_VEHICLE,
            Math.ceil(combinedStores.length / remainingInGroup.length) + 2
          ),
        }));
        const { clusters: redistributed } = clusterStores(combinedStores, depotToUse, groupConfigs);
        remainingInGroup.forEach((vIdx, pos) => {
          workingClusters[vIdx] = redistributed[pos] ?? [];
          affectedOldIndices.add(vIdx);
        });
      }
    });

    const keepIndices = clusters.map((_, i) => i).filter((i) => !deleteSet.has(i));
    const nextClusters = keepIndices.map((i) => workingClusters[i]);
    const nextConfigs = keepIndices.map((i) => vehicleConfigs[i]);
    const nextColors = keepIndices.map((i) => vehicleColors[i]);
    const nextVisibility = keepIndices.map((i) => vehicleVisibility[i]);
    const nextGeometries = keepIndices.map((i) => vehicleGeometries[i]);
    const nextMetrics = keepIndices.map((i) => vehicleMetrics[i]);
    const nextLockedKeys = keepIndices.map((i) => lockedGroupKeys[i] || 'default');

    const newAffectedIndices = keepIndices
      .map((oldIdx, newIdx) => (affectedOldIndices.has(oldIdx) ? newIdx : -1))
      .filter((i) => i >= 0);

    if (orphanedToDeleted.length > 0) {
      setDeletedStores((prev) => [...prev, ...orphanedToDeleted]);
    }
    setClusters(nextClusters);
    setVehicleConfigs(nextConfigs);
    setVehicleColors(nextColors);
    setVehicleVisibility(nextVisibility);
    setVehicleGeometries(nextGeometries);
    setVehicleMetrics(nextMetrics);
    setLockedGroupKeys(nextLockedKeys);
    setHoveredVehicleIdx(null);

    if (newAffectedIndices.length > 0) {
      await refreshVehicles(newAffectedIndices, nextClusters, depotToUse, true, osrmSettings);
    }

    const removedNames = indicesToDelete
      .map((i) => vehicleConfigs[i]?.name ?? `V${i + 1}`)
      .join(', ');
    if (orphanedToDeleted.length > 0) {
      showToast(
        `Removed ${removedNames}. ${orphanedToDeleted.length} store(s) moved to Deleted Stores (no remaining locked vehicle in group).`
      );
    } else {
      showToast(`Removed ${removedNames} and redistributed stores into remaining locked vehicles.`);
    }
  };

  // ── Ctrl+Click Multi-Store Selection Handlers ──
  const handleToggleSelectStore = useCallback((uid: string) => {
    setSelectedStoreUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  }, []);

  const getSelectedItems = useCallback(() => {
    const uidSet = new Set(selectedStoreUids);
    const items: Array<{ vIdx: number; store: StoreRecord }> = [];
    clusters.forEach((c, vIdx) => {
      c.forEach((st) => {
        if (uidSet.has(st.uid)) items.push({ vIdx, store: st });
      });
    });
    return items;
  }, [selectedStoreUids, clusters]);

  const handleMoveSelectedStores = () => {
    const items = getSelectedItems();
    if (items.length === 0) return;
    setTransferState({
      open: true,
      items,
      excludeVIdx: null,
      label: `Moving ${items.length} Ctrl-selected store(s). Choose target vehicle:`,
    });
    setSelectedStoreUids([]);
  };

  const handleDeleteSelectedStores = async () => {
    const items = getSelectedItems();
    if (items.length === 0 || !activeDepot) return;
    const uidSet = new Set(selectedStoreUids);
    const removedEntries: DeletedStoreEntry[] = [];
    const affected = new Set<number>();

    const nextClusters = clusters.map((c, vIdx) =>
      c.filter((st) => {
        if (uidSet.has(st.uid)) {
          removedEntries.push({ store: st, originalVehicleIdx: vIdx, deletedAt: Date.now() });
          affected.add(vIdx);
          return false;
        }
        return true;
      })
    );

    setClusters(nextClusters);
    setDeletedStores((prev) => [...removedEntries, ...prev]);
    setSelectedStoreUids([]);
    await refreshVehicles(Array.from(affected), nextClusters, activeDepot, false, osrmSettings);
    showToast(`Deleted ${removedEntries.length} selected store(s). Use Undo in left panel to restore.`);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && selectedStoreUids.length > 0) {
        setSelectedStoreUids([]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedStoreUids.length]);

  // ── Pin Depot on Map ──
  const handleDepotPicked = (lat: number, lng: number) => {
    setIsPickingDepot(false);
    const name = window.prompt('Enter Branch / Depot name:', 'BRN') || 'BRN';
    const custom: BranchDepot = {
      id: `custom_${Date.now()}`,
      name: name.trim(),
      code: '',
      lat,
      lng,
    };
    setBranches((prev) => [custom, ...prev]);
    setActiveBranchId(custom.id);
    setActiveDepot(custom);
    showToast(`Depot "${custom.name}" pinned (${lat.toFixed(4)}, ${lng.toFixed(4)}).`);
  };

  // ── Driver Share Link + QR ──
  const handleOpenDriverShare = async (vIdx: number) => {
    if (!activeDepot || !clusters[vIdx]?.length) return;
    const payload = buildDriverPayload(
      vIdx,
      clusters[vIdx],
      activeDepot,
      vehicleColors[vIdx] ?? '#38bdf8',
      vehicleConfigs[vIdx],
      osrmSettings.url,
      vehicleMetrics[vIdx]
    );
    let url = '';
    try {
      const shortId = await saveDriverRouteToNeon(payload);
      const isLocal =
        window.location.hostname === '127.0.0.1' ||
        window.location.hostname === 'localhost';
      const base = isLocal
        ? 'https://sdpldse.github.io/smart-routing-pro'
        : `${window.location.origin}${window.location.pathname}`.replace(/\/+$/, '');
      url = `${base}/#/driver?id=${shortId}`;
    } catch {
      url = await encodeDriverUrl(payload);
    }
    setShareState({
      open: true,
      vehicleName: payload.vehicleName,
      url,
      stopCount: payload.stores.length,
    });
  };

  // ── WhatsApp Share ──
  const handleShareWhatsApp = () => {
    if (!activeDepot || clusters.length === 0) return;
    const phoneInput = window.prompt('Enter WhatsApp number with country code (e.g., 91XXXXXXXXXX):');
    if (!phoneInput) return;
    const phone = phoneInput.replace(/[^0-9]/g, '');
    if (phone.length < 10) {
      showToast('Invalid phone number.');
      return;
    }
    const text = buildWhatsAppSummaryText(activeDepot, clusters, vehicleConfigs, vehicleMetrics);
    window.open(
      `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(text)}`,
      '_blank'
    );
  };

  // ── Save / Load Session JSON (Serverless backup!) ──
  const handleSaveSessionJson = () => {
    if (!activeDepot) return;
    const snap: SessionSnapshot = {
      version: 2,
      savedAt: new Date().toISOString(),
      depot: activeDepot,
      branches,
      vehicleConfigs,
      clusters,
      deletedStores,
      flagThreshold,
    };
    const blob = new Blob([JSON.stringify(snap, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Smart_Routing_Session_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Session JSON saved.');
  };

  const handleLoadSessionJson = async (file: File) => {
    try {
      const text = await file.text();
      const snap = JSON.parse(text) as SessionSnapshot;
      if (!snap.depot || !Array.isArray(snap.clusters)) {
        throw new Error('Invalid session JSON format.');
      }
      setBranches(snap.branches ?? [snap.depot]);
      setActiveBranchId(snap.depot.id);
      setActiveDepot(snap.depot);
      setVehicleConfigs(snap.vehicleConfigs);
      setClusters(snap.clusters);
      setDeletedStores(snap.deletedStores ?? []);
      if (snap.flagThreshold) setFlagThreshold(snap.flagThreshold);
      setVehicleColors(snap.clusters.map((_, i) => COLOR_PALETTE[i % COLOR_PALETTE.length]));
      setVehicleVisibility(snap.clusters.map(() => true));
      setRawStoreCount(snap.clusters.flat().length);
      setRawTotalAmount(snap.clusters.flat().reduce((s, x) => s + x.netAmount, 0));

      const nonEmpty = snap.clusters
        .map((c, i) => (c.length > 0 ? i : -1))
        .filter((i) => i >= 0);
      await refreshVehicles(nonEmpty, snap.clusters, snap.depot, false, osrmSettings);
      showToast('Session loaded & round-trip geometry refreshed.');
    } catch (e) {
      showToast(`Failed to load JSON: ${(e as Error).message}`);
    }
  };

  if (!loggedInBranchAbbr) {
    return (
      <LoginPage
        onLoginSuccess={(branch) => {
          const abbr = branch.id.replace(/^brn_/i, '').toLowerCase();
          sessionStorage.setItem(STORAGE_KEYS.authBranchAbbr, abbr);
          setLoggedInBranchAbbr(abbr);
          setBranches((prev) => {
            const exists = prev.some((b) => b.id === branch.id);
            return exists ? prev : [branch, ...prev];
          });
          setActiveBranchId(branch.id);
          setActiveDepot(branch);
          setFocusTarget({ lat: branch.lat, lng: branch.lng, ts: Date.now() });
          showToast(`Logged in as ${abbr.toUpperCase()} · Home BRN: ${branch.name}`);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <RouteMap
        mapStyle={mapStyle}
        is3D={is3D}
        showExtrusions={showExtrusions}
        showReturnLegs={showReturnLegs}
        animatePulses={animatePulses}
        depot={activeDepot}
        clusters={clusters}
        vehicleConfigs={vehicleConfigs}
        vehicleColors={vehicleColors}
        vehicleGeometries={vehicleGeometries}
        vehicleVisibility={vehicleVisibility}
        hoveredVehicleIdx={hoveredVehicleIdx}
        flagEnabled={flagEnabled}
        flagThreshold={flagThreshold}
        customerTotals={customerTotals}
        isDrawingLasso={isDrawingLasso}
        isPickingDepot={isPickingDepot}
        selectedStoreUids={selectedStoreUids}
        onToggleSelectStore={handleToggleSelectStore}
        onLassoComplete={handleLassoComplete}
        onDepotPicked={handleDepotPicked}
        onOpenTransferSingle={handleOpenTransferSingle}
        onDeleteStore={handleDeleteStore}
        focusTarget={focusTarget}
      />

      <TopBar
        osrmHealth={osrmHealth}
        onRecheckOsrm={() => runHealthCheck(osrmSettings)}
        onOpenSettings={() => setSettingsOpen(true)}
        mapStyle={mapStyle}
        onChangeMapStyle={setMapStyle}
        is3D={is3D}
        onToggle3D={() => setIs3D((v) => !v)}
        showExtrusions={showExtrusions}
        onToggleExtrusions={() => setShowExtrusions((v) => !v)}
        animatePulses={animatePulses}
        onToggleAnimate={() => setAnimatePulses((v) => !v)}
        showReturnLegs={showReturnLegs}
        onToggleReturnLegs={() => setShowReturnLegs((v) => !v)}
        activeBranchName={activeDepot?.name}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onBackToVehicles={
          filteredLeapRows.length > 0
            ? () => setVehicleSelectorOpen(true)
            : leapRows.length > 0
            ? () => setLeapPreviewOpen(true)
            : undefined
        }
        onLogout={() => {
          sessionStorage.removeItem(STORAGE_KEYS.authBranchAbbr);
          setLoggedInBranchAbbr('');
        }}
      />

      {!leftOpen && (
        <button className="drawer-tab left" onClick={() => setLeftOpen(true)}>
          <SlidersHorizontal size={14} color="#38bdf8" /> Controls
        </button>
      )}

      {!rightOpen && (
        <button className="drawer-tab right" onClick={() => setRightOpen(true)}>
          <BarChart3 size={14} color="#38bdf8" /> Summary
        </button>
      )}

      <ControlDrawer
        open={leftOpen}
        onClose={() => setLeftOpen(false)}
        branches={branches}
        activeBranch={currentBranch}
        onSelectBranch={(id) => {
          setActiveBranchId(id);
          const found = branches.find((b) => b.id === id);
          if (found) {
            setActiveDepot(found);
            setFocusTarget({ lat: found.lat, lng: found.lng, ts: Date.now() });
          }
        }}
        onUploadBranchFile={handleUploadBranchFile}
        onUploadStoreFile={handleUploadStoreFile}
        rawStoreCount={rawStoreCount}
        storeFileName={storeRawSheet?.fileName ?? ''}
        hasClusters={clusters.length > 0}
        onOpenOptimizeModal={() => {
          if (filteredLeapRows.length > 0) {
            setVehicleSelectorOpen(true);
          } else if (leapRows.length > 0) {
            setLeapPreviewOpen(true);
          } else {
            setOptimizeModalOpen(true);
          }
        }}
        isDrawingLasso={isDrawingLasso}
        onToggleLasso={() => {
          setIsPickingDepot(false);
          setIsDrawingLasso((v) => !v);
        }}
        onRecalculateAll={handleRecalculateAll}
        onEqualShareRedistribute={() => redistributeWithinLockedGroups(true)}
        onAddVehicle={handleAddVehicle}
        flagEnabled={flagEnabled}
        onToggleFlagEnabled={setFlagEnabled}
        flagThreshold={flagThreshold}
        onChangeFlagThreshold={setFlagThreshold}
        onDownloadHighValueStores={() => {
          const ok = exportHighValueStoresExcel(
            clusters,
            vehicleConfigs,
            customerTotals,
            flagThreshold
          );
          if (!ok) {
            showToast(`No stores found above ₹${flagThreshold.toLocaleString('en-IN')}.`);
          }
        }}
        onExportResults={() => exportResultsExcel(clusters, vehicleConfigs, vehicleMetrics)}
        onExportSummary={() => exportSummaryExcel(clusters, vehicleConfigs, vehicleMetrics)}
        onExportLeap={() =>
          activeDepot && exportLeapExcel(clusters, vehicleConfigs, vehicleMetrics, activeDepot)
        }
        onExportCombined={() =>
          activeDepot &&
          exportCombinedExcel(clusters, vehicleConfigs, vehicleMetrics, activeDepot)
        }
        onShareWhatsApp={handleShareWhatsApp}
        onSaveSessionJson={handleSaveSessionJson}
        onLoadSessionJson={handleLoadSessionJson}
        deletedStores={deletedStores}
        onUndoDelete={handleUndoDelete}
        vehicleNames={vehicleConfigs.map((v) => v.name)}
        totalAmount={rawTotalAmount}
        statusMessage={statusMessage}
        onPickDepotOnMap={() => {
          setIsDrawingLasso(false);
          setIsPickingDepot((v) => !v);
        }}
        isPickingDepot={isPickingDepot}
        clusters={clusters}
      />

      <SummaryPanel
        open={rightOpen}
        onClose={() => setRightOpen(false)}
        clusters={clusters}
        vehicleConfigs={vehicleConfigs}
        vehicleColors={vehicleColors}
        vehicleMetrics={vehicleMetrics}
        vehicleVisibility={vehicleVisibility}
        hoveredVehicleIdx={hoveredVehicleIdx}
        onHoverVehicle={setHoveredVehicleIdx}
        onToggleVehicleVisibility={(idx, vis) =>
          setVehicleVisibility((prev) => prev.map((v, i) => (i === idx ? vis : v)))
        }
        onToggleAllVisibility={(vis) => setVehicleVisibility(clusters.map(() => vis))}
        onOpenDriverShare={handleOpenDriverShare}
        onFocusStore={(lat, lng) => setFocusTarget({ lat, lng, ts: Date.now() })}
        onMoveStop={handleMoveStop}
        onReassignSingleStore={handleOpenTransferSingle}
        onDeleteStore={handleDeleteStore}
        onDeleteVehicles={handleDeleteVehicles}
        depot={activeDepot}
        flagThreshold={flagThreshold}
        customerTotals={customerTotals}
      />

      {/* Mobile FAB buttons */}
      <div className="mobile-fabs">
        <button
          className="fab"
          style={{ background: '#10b981' }}
          onClick={() => {
            setLeftOpen(false);
            setRightOpen((v) => !v);
          }}
          title="Toggle Summary"
        >
          <BarChart3 size={20} />
        </button>
        <button
          className="fab"
          style={{ background: '#0ea5e9' }}
          onClick={() => {
            setRightOpen(false);
            setLeftOpen((v) => !v);
          }}
          title="Toggle Controls"
        >
          <SlidersHorizontal size={20} />
        </button>
      </div>

      {/* Modals */}
      <BranchMappingModal
        open={branchModalOpen}
        onClose={() => setBranchModalOpen(false)}
        columns={branchRawSheet?.columns ?? []}
        fileName={branchRawSheet?.fileName ?? ''}
        mapping={branchColumnMapping}
        onChangeMapping={setBranchColumnMapping}
        onConfirm={handleConfirmBranches}
      />

      <MappingModal
        open={optimizeModalOpen}
        onClose={() => setOptimizeModalOpen(false)}
        columns={storeRawSheet?.columns ?? []}
        columnMapping={storeColumnMapping}
        onChangeColumnMapping={setStoreColumnMapping}
        branches={branches}
        activeBranchId={currentBranch?.id ?? ''}
        onSelectBranchId={(id) => {
          setActiveBranchId(id);
          const f = branches.find((b) => b.id === id);
          if (f) setActiveDepot(f);
        }}
        inlineBrnFallback={inlineBrnFallback}
        onStartOptimize={handleStartOptimize}
        initialVehicleCount={DEFAULT_VEHICLE_COUNT}
      />

      <LeapPreviewModal
        open={leapPreviewOpen}
        fileName={leapFileName}
        rows={leapRows}
        neonStatusMsg={leapNeonStatus}
        onClose={() => setLeapPreviewOpen(false)}
        onProceedToVehicles={handleProceedToVehicles}
      />

      <VehicleSelectorModal
        open={vehicleSelectorOpen}
        rows={filteredLeapRows}
        onClose={() => {
          setVehicleSelectorOpen(false);
          setLeapPreviewOpen(true);
        }}
        onGeneratePlan={handleGeneratePlanFromSelector}
      />

      <TransferModal
        open={transferState.open}
        onClose={() => setTransferState({ open: false, items: [], excludeVIdx: null })}
        storeCount={transferState.items.length}
        label={transferState.label}
        clusters={clusters}
        vehicleConfigs={vehicleConfigs}
        vehicleColors={vehicleColors}
        excludeVehicleIdx={transferState.excludeVIdx}
        onSelectTarget={handleExecuteTransfer}
      />

      <ServerSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={osrmSettings}
        health={osrmHealth}
        onSaveAndTest={(next) => {
          setOsrmSettings(next);
          runHealthCheck(next);
          showToast(`Saved Local OSRM endpoint: ${next.url}`);
        }}
      />

      <ShareQrModal
        open={shareState.open}
        onClose={() => setShareState({ open: false, vehicleName: '', url: '', stopCount: 0 })}
        vehicleName={shareState.vehicleName}
        driverUrl={shareState.url}
        stopCount={shareState.stopCount}
      />

      {loadingMsg && (
        <div className="loading-overlay">
          <div className="spinner" />
          <div style={{ fontSize: 13.5, fontWeight: 700, color: '#7dd3fc' }}>{loadingMsg}</div>
        </div>
      )}

      {selectedStoreUids.length > 0 && (
        <div className="multi-select-bar">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700 }}>
            <CheckSquare size={14} color="var(--accent)" />
            {selectedStoreUids.length} selected
          </span>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
            (Ctrl+Click to add/remove)
          </span>
          <button className="btn btn-sm btn-primary" onClick={handleMoveSelectedStores}>
            <Truck size={12} /> Move to Vehicle
          </button>
          <button className="btn btn-sm btn-rose" onClick={handleDeleteSelectedStores}>
            <Trash2 size={12} /> Delete
          </button>
          <button
            className="btn btn-sm btn-ghost"
            onClick={() => setSelectedStoreUids([])}
            title="Clear selection (Esc)"
          >
            <X size={12} /> Clear
          </button>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}