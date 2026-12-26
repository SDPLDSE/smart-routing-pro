const EARTH_RADIUS_M = 6371000;

/** Strict Haversine distance in METERS (avoids km/m unit mismatch bugs). */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return Number.POSITIVE_INFINITY;
  }
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lng2 - lng1) * toRad;
  const rLat1 = lat1 * toRad;
  const rLat2 = lat2 * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(rLat1) * Math.cos(rLat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Ray-casting point-in-polygon check where polygon is [lng, lat][]. */
export function isPointInPolygon(
  lng: number,
  lat: number,
  polygonLngLat: [number, number][]
): boolean {
  if (polygonLngLat.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygonLngLat.length - 1; i < polygonLngLat.length; j = i++) {
    const xi = polygonLngLat[i][0];
    const yi = polygonLngLat[i][1];
    const xj = polygonLngLat[j][0];
    const yj = polygonLngLat[j][1];
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Generates a 12-sided GeoJSON Polygon approximating a cylinder base for 3D MapLibre fill-extrusion pillars. */
export function buildCylinderPolygon(
  lat: number,
  lng: number,
  radiusMeters: number,
  sides = 12
): [number, number][][] {
  const ring: [number, number][] = [];
  const dLat = radiusMeters / 111320;
  const dLng = radiusMeters / (111320 * Math.max(0.15, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i < sides; i++) {
    const angle = (i / sides) * Math.PI * 2;
    ring.push([lng + Math.cos(angle) * dLng, lat + Math.sin(angle) * dLat]);
  }
  ring.push(ring[0]);
  return [ring];
}

/** Compute cumulative distances in meters along a [lng, lat][] polyline for 60fps route animations. */
export function buildPathSampler(coords: [number, number][]): {
  coords: [number, number][];
  cumDist: number[];
  totalDist: number;
} {
  const cumDist: number[] = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    cumDist.push(total);
  }
  return { coords, cumDist, totalDist: total };
}

export function samplePointAtFraction(
  sampler: { coords: [number, number][]; cumDist: number[]; totalDist: number },
  fraction: number
): { coord: [number, number]; bearing: number } {
  const { coords, cumDist, totalDist } = sampler;
  if (coords.length === 0) return { coord: [0, 0], bearing: 0 };
  if (coords.length === 1 || totalDist <= 0) return { coord: coords[0], bearing: 0 };

  const target = Math.max(0, Math.min(1, fraction)) * totalDist;
  let lo = 0;
  let hi = cumDist.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumDist[mid] <= target) lo = mid;
    else hi = mid;
  }
  const segLen = Math.max(1e-6, cumDist[hi] - cumDist[lo]);
  const t = (target - cumDist[lo]) / segLen;
  const p1 = coords[lo];
  const p2 = coords[hi];
  const lng = p1[0] + (p2[0] - p1[0]) * t;
  const lat = p1[1] + (p2[1] - p1[1]) * t;
  const bearing =
    (Math.atan2(p2[0] - p1[0], p2[1] - p1[1]) * 180) / Math.PI;
  return { coord: [lng, lat], bearing };
}

export function formatDurationHMS(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00:00';
  const s = Math.round(totalSeconds);
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  return [hrs, mins, secs].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatCurrencyINR(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return amount.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function applyOverlapJitter(
  lat: number,
  lng: number,
  registry: Map<string, number>
): [number, number] {
  const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
  const count = registry.get(key) ?? 0;
  registry.set(key, count + 1);
  if (count === 0) return [lat, lng];
  const ring = Math.floor((count - 1) / 8) + 1;
  const angle = ((count - 1) % 8) * ((Math.PI * 2) / 8);
  const radius = 0.00016 * ring;
  return [lat + Math.sin(angle) * radius, lng + Math.cos(angle) * radius];
}


export function formatCompactINR(amount: number): string {
  const n = Math.round(amount || 0);
  const abs = Math.abs(n);
  if (abs >= 100000) {
    const l = n / 100000;
    return `${Number(l.toFixed(2))}L`;
  }
  if (abs >= 1000) {
    const k = n / 1000;
    return `${Number(k.toFixed(1))}K`;
  }
  return String(n);
}
