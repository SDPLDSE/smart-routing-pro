export type ChannelGroup = 'LM' | 'W' | 'S' | 'Other';

export type MapStyleKey =
  | 'google-road'
  | 'google-hybrid'
  | 'dark'
  | 'liberty'
  | 'positron'
  | 'satellite';

export interface BranchDepot {
  id: string;
  name: string;
  code: string;
  lat: number;
  lng: number;
  raw?: Record<string, unknown>;
}

export interface StoreRecord {
  uid: string;
  customerCode: string;
  customerName: string;
  invoiceNo: string;
  invoiceDate: string;
  netAmount: number;
  lat: number;
  lng: number;
  category: string;
  channel: ChannelGroup;
  dseCode?: string;
  dseName?: string;
  shipDate?: string;
  type?: string;
  qty?: number;
  pcode?: string;
  raw: Record<string, unknown>;
}

export interface EnhancedLeapRow {
  uid: string;
  code: string;
  name: string;
  dseCode: string;
  invoiceNo: string;
  shipDate: string;
  invoiceAmt: number;
  type: string;
  qty: number;
  pcode: string;
  dseName: string;
  channel: string;
  lat: number | null;
  lng: number | null;
  gpsSource: 'neon-drcp' | 'neon-retailer' | 'sheet' | 'missing';
}

export type VehicleAssignMode = 'dse' | 'channel';

export interface VehicleSelection {
  id: string;
  name: string;
  enabled: boolean;
  mode: VehicleAssignMode;
  selectedDses: string[];     // DSE codes (or DSE_NAME if code missing)
  selectedChannels: string[]; // Exact CHANNEL strings (e.g. 'Hyper_Super', 'Small A Traditional')
  maxBills: number;
}

export interface VehicleConfig {
  id: string;
  name: string;
  maxBills: number;
  allowedChannels: ChannelGroup[];
}

export interface RouteSegmentInfo {
  fromLabel: string;
  toLabel: string;
  distanceM: number;
  durationSec: number;
  midLat: number;
  midLng: number;
  isReturnLeg: boolean;
}

export interface RouteGeometry {
  deliveryCoords: [number, number][]; // [lng, lat][]
  returnCoords: [number, number][];   // [lng, lat][]
  deliveryDistM: number;
  deliveryDurSec: number;
  returnDistM: number;
  returnDurSec: number;
  totalDistM: number;
  totalDurSec: number;
  segments: RouteSegmentInfo[];
  source: 'osrm-local' | 'osrm-public' | 'estimated';
}

export interface VehicleMetrics {
  distKm: number;
  deliveryDistKm: number;
  returnDistKm: number;
  durationSec: number;
  timeStr: string;
  status: 'idle' | 'calculating' | 'ready' | 'estimated' | 'error';
  source: 'osrm-local' | 'osrm-public' | 'estimated';
}

export interface DeletedStoreEntry {
  store: StoreRecord;
  originalVehicleIdx: number;
  deletedAt: number;
}

export interface OsrmSettings {
  url: string;
  strictLocalOnly: boolean; // true = never allow public OSRM (always true here)
  allowOfflineFallback: boolean;
  avgSpeedKmh: number;
  roadWindingFactor: number;
}

export interface OsrmHealthStatus {
  state: 'checking' | 'online' | 'offline';
  latencyMs?: number;
  message: string;
  checkedAt?: number;
}

export interface StoreColumnMapping {
  customerCode: string;
  customerName: string;
  invoiceNo: string;
  invoiceDate: string;
  netAmount: string;
  lat: string;
  lng: string;
  category: string;
}

export interface BranchColumnMapping {
  branchName: string;
  branchCode: string;
  lat: string;
  lng: string;
}

export interface SharedDriverPayload {
  v: 1;
  vehicleName: string;
  color: string;
  osrmUrl: string;
  depot: {
    name: string;
    code: string;
    lat: number;
    lng: number;
  };
  stores: Array<{
    n: string;
    c: string;
    i: string;
    a: number;
    lat: number;
    lng: number;
    cat: string;
    ch: ChannelGroup;
  }>;
  metrics?: {
    distKm: number;
    timeStr: string;
    source: 'osrm-local' | 'osrm-public' | 'estimated';
  };
}

export interface SessionSnapshot {
  version: 2;
  savedAt: string;
  depot: BranchDepot;
  branches: BranchDepot[];
  vehicleConfigs: VehicleConfig[];
  clusters: StoreRecord[][];
  deletedStores: DeletedStoreEntry[];
  flagThreshold: number;
}