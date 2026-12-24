import { BranchDepot, ChannelGroup, MapStyleKey, OsrmSettings } from './types';

export const DEFAULT_VEHICLE_COUNT = 20;
export const DEFAULT_BILLS_PER_VEHICLE = 35;
export const DEFAULT_FLAG_THRESHOLD = 50000;
export const DEFAULT_LOCAL_OSRM_URL =
  'https://ideal-palm-tree-7pwx5vx5wq92x9vw-5001.app.github.dev';
export const DEFAULT_NEON_CONNECTION_STRING =
  'postgresql://neondb_owner:npg_HNMyGQTFB7u4@ep-gentle-frost-azcrc8qp-pooler.c-3.ap-southeast-1.aws.neon.tech/neondb?sslmode=require';

export const ALL_CHANNELS: ChannelGroup[] = ['LM', 'W', 'S', 'Other'];

export const CHANNEL_CAPACITY_AMOUNT: Record<ChannelGroup, number> = {
  W: 300000,
  LM: 200000,
  S: 150000,
  Other: 100000,
};

export const CHANNEL_DESCRIPTIONS: Record<ChannelGroup, string> = {
  LM: 'Hyper / Large / Supermarket / Minimarket / Convenience / DTC',
  W: 'Wholesale / Semi-WS',
  S: 'Small A/B/C/D / Speciality',
  Other: 'Unclassified / Other categories',
};

export const DEFAULT_OSRM_SETTINGS: OsrmSettings = {
  url: DEFAULT_LOCAL_OSRM_URL,
  strictLocalOnly: true,
  allowOfflineFallback: true,
  avgSpeedKmh: 28,
  roadWindingFactor: 1.3,
};

// High-contrast, dark-mode-safe neon + vibrant route colors (20 distinct entries)
export const COLOR_PALETTE: string[] = [
  '#38bdf8', // Sky
  '#f43f5e', // Rose
  '#22c55e', // Emerald
  '#f59e0b', // Amber
  '#a855f7', // Violet
  '#14b8a6', // Teal
  '#fb7185', // Coral
  '#eab308', // Gold
  '#6366f1', // Indigo
  '#84cc16', // Lime
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#f97316', // Orange
  '#8b5cf6', // Purple
  '#10b981', // Green
  '#e879f9', // Fuchsia
  '#facc15', // Yellow
  '#60a5fa', // Blue
  '#fb923c', // Tangerine
  '#4ade80', // Mint
];

// Exact 28 Sabari branch code mapping carried over from smart_routing.html
export const BRN_TO_BRANCH_CODE: Record<string, string> = {
  ALP: '2001596256',
  ATL: '2002291958',
  CGR: '2002291959',
  CLT: '2001596257',
  EKM: '2002292084',
  IDK: '2001596537',
  IJK: '2002291914',
  KKM: '2002934152',
  KLM: '2001596261',
  KNR: '2001596259',
  KSD: '2001596260',
  KTK: '2001596255',
  KTM: '2001596262',
  KYM: '2002291917',
  MPM: '2001596263',
  MVP: '2002291913',
  NKA: '2002292082',
  OTP: '2002344354',
  PKD: '2001596264',
  PLA: '2002292083',
  PYR: '2002291916',
  RKA: '2002934151',
  TCR: '2001596266',
  TVM: '2001596267',
  VCY: '2002291912',
  VDK: '2002291915',
  VTA: '2002344263',
  WND: '2001596538',
};

export const MAP_STYLES: Record<
  MapStyleKey,
  { label: string; isDark: boolean; type: 'vector' | 'raster'; styleUrl?: string }
> = {
  'google-road': {
    label: 'Google Maps',
    isDark: false,
    type: 'raster',
  },
  'google-hybrid': {
    label: 'Google Satellite',
    isDark: true,
    type: 'raster',
  },
  dark: {
    label: 'Dark Command',
    isDark: true,
    type: 'vector',
    styleUrl: 'https://tiles.openfreemap.org/styles/dark',
  },
  liberty: {
    label: '3D Liberty',
    isDark: false,
    type: 'vector',
    styleUrl: 'https://tiles.openfreemap.org/styles/liberty',
  },
  positron: {
    label: 'Positron Light',
    isDark: false,
    type: 'vector',
    styleUrl: 'https://tiles.openfreemap.org/styles/positron',
  },
  satellite: {
    label: 'Esri Satellite',
    isDark: true,
    type: 'raster',
  },
};

export const GOOGLE_ROAD_STYLE_SPEC = {
  version: 8 as const,
  name: 'Google Maps',
  sources: {
    'google-road': {
      type: 'raster' as const,
      tiles: [
        'https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
      ],
      tileSize: 256,
      attribution: 'Map data © Google',
      maxzoom: 20,
    },
  },
  layers: [
    {
      id: 'google-road-layer',
      type: 'raster' as const,
      source: 'google-road',
    },
  ],
};

export const GOOGLE_HYBRID_STYLE_SPEC = {
  version: 8 as const,
  name: 'Google Satellite Hybrid',
  sources: {
    'google-hybrid': {
      type: 'raster' as const,
      tiles: [
        'https://mt0.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        'https://mt2.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        'https://mt3.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
      ],
      tileSize: 256,
      attribution: 'Imagery © Google',
      maxzoom: 20,
    },
  },
  layers: [
    {
      id: 'google-hybrid-layer',
      type: 'raster' as const,
      source: 'google-hybrid',
    },
  ],
};

export const SATELLITE_STYLE_SPEC = {
  version: 8 as const,
  name: 'Satellite Imagery',
  sources: {
    esri: {
      type: 'raster' as const,
      tiles: [
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      ],
      tileSize: 256,
      attribution: 'Tiles © Esri',
      maxzoom: 19,
    },
  },
  layers: [
    {
      id: 'esri-world-imagery',
      type: 'raster' as const,
      source: 'esri',
    },
  ],
};

export function classifyChannel(category?: unknown): ChannelGroup {
  if (!category) return 'Other';
  const cat = String(category).trim().toUpperCase();
  if (
    cat === 'CONVENIENCE' ||
    cat.startsWith('HYPER') ||
    cat.includes('SUPER') ||
    cat.startsWith('LARGE') ||
    cat === 'MINIMARKET' ||
    cat.includes('DTC')
  ) {
    return 'LM';
  }
  if (cat.startsWith('SEMI WS') || cat.startsWith('WS ')) {
    return 'W';
  }
  if (cat.startsWith('SMALL') || cat === 'SPECIALITY') {
    return 'S';
  }
  return 'Other';
}

export function resolveBranchCode(branchName?: string, customerCode?: string): string {
  if (branchName) {
    const upper = branchName.trim().toUpperCase();
    if (BRN_TO_BRANCH_CODE[upper]) return BRN_TO_BRANCH_CODE[upper];
    for (const [key, code] of Object.entries(BRN_TO_BRANCH_CODE)) {
      if (upper.includes(key)) return code;
    }
  }
  if (customerCode && customerCode.length >= 5) {
    const abbr = customerCode.substring(0, 5).slice(-3).toUpperCase();
    if (BRN_TO_BRANCH_CODE[abbr]) return BRN_TO_BRANCH_CODE[abbr];
  }
  return '';
}

export const PRELOADED_BRANCHES: BranchDepot[] = [
  { id: 'brn_ALP', name: 'ALP - Alleppey', code: '2001596256', lat: 9.547064, lng: 76.320102 },
  { id: 'brn_ATL', name: 'ATL - Attingal', code: '2002291958', lat: 8.684909, lng: 76.824065 },
  { id: 'brn_CGR', name: 'CGR - Chengannur', code: '2002291959', lat: 9.312395, lng: 76.62123 },
  { id: 'brn_CLT', name: 'CLT - Calicut', code: '2001596257', lat: 11.287287, lng: 75.809035 },
  { id: 'brn_EKM', name: 'EKM - Cochin', code: '2002292084', lat: 10.080465, lng: 76.324337 },
  { id: 'brn_IDK', name: 'IDK - Idukky', code: '2001596537', lat: 9.7613, lng: 77.100841 },
  { id: 'brn_IJK', name: 'IJK - Irinjalakkuda', code: '2002291914', lat: 10.367457, lng: 76.188932 },
  { id: 'brn_KKM', name: 'KKM - Kunnamkulam', code: '2002934152', lat: 10.66702, lng: 76.120547 },
  { id: 'brn_KLM', name: 'KLM - Kollam', code: '2001596261', lat: 8.902439, lng: 76.632093 },
  { id: 'brn_KNR', name: 'KNR - Kannur', code: '2001596259', lat: 11.906315, lng: 75.378709 },
  { id: 'brn_KSD', name: 'KSD - Kasergod', code: '2001596260', lat: 12.508195, lng: 75.038729 },
  { id: 'brn_KTK', name: 'KTK - Kottarakkara', code: '2001596255', lat: 8.97819, lng: 76.79298 },
  { id: 'brn_KTM', name: 'KTM - Kottyam', code: '2001596262', lat: 9.530876, lng: 76.517107 },
  { id: 'brn_KYM', name: 'KYM - Kayamkulam', code: '2002291917', lat: 9.121894, lng: 76.511744 },
  { id: 'brn_MPM', name: 'MPM - Malappuram', code: '2001596263', lat: 11.0659, lng: 76.09308 },
  { id: 'brn_MVP', name: 'MVP - Muvattupazha', code: '2002291913', lat: 9.979294, lng: 76.606308 },
  { id: 'brn_NKA', name: 'NKA - Neyyattinkara', code: '2002292082', lat: 8.37308, lng: 77.0844 },
  { id: 'brn_OTP', name: 'OTP - Ottappalam', code: '2002344354', lat: 10.776295, lng: 76.346921 },
  { id: 'brn_PKD', name: 'PKD - Palakkad', code: '2001596264', lat: 10.776507, lng: 76.681512 },
  { id: 'brn_PLA', name: 'PLA - Pala', code: '2002292083', lat: 9.724445, lng: 76.680117 },
  { id: 'brn_PYR', name: 'PYR - Payyannur', code: '2002291916', lat: 12.128987, lng: 75.211354 },
  { id: 'brn_RKA', name: 'RKA - Ramanattukara', code: '2002934151', lat: 11.186782, lng: 75.888422 },
  { id: 'brn_TCR', name: 'TCR - Trichur', code: '2001596266', lat: 10.513494, lng: 76.193898 },
  { id: 'brn_TVM', name: 'TVM - Thiruvananthapuram', code: '2001596267', lat: 8.469991, lng: 76.996005 },
  { id: 'brn_VCY', name: 'VCY - Valanchery', code: '2002291912', lat: 10.871438, lng: 76.055918 },
  { id: 'brn_VDK', name: 'VDK - Vadakara', code: '2002291915', lat: 11.580585, lng: 75.585423 },
  { id: 'brn_VTA', name: 'VTA - Vyttila', code: '2002344263', lat: 9.900001, lng: 76.368991 },
  { id: 'brn_WND', name: 'WND - Wayanad', code: '2001596538', lat: 11.620216, lng: 76.081546 },
];

export const STORAGE_KEYS = {
  osrmSettings: 'srp_osrm_settings_v3',
  branches: 'srp_saved_branches_v2',
  activeBranchId: 'srp_active_branch_id_v2',
  flagThreshold: 'srp_flag_threshold_v2',
  mapStyle: 'srp_map_style_v3',
  authBranchAbbr: 'srp_auth_branch_abbr_v2',
  neonUrl: 'srp_neon_url_v2',
  darkMode: 'srp_dark_mode_v1',
};