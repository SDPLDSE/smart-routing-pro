import { OsrmHealthStatus, OsrmSettings, RouteGeometry, RouteSegmentInfo } from '../types';
import { formatDurationHMS, haversineMeters } from '../utils/geo';

/**
 * STRICTLY LOCAL / SELF-HOSTED OSRM CLIENT.
 * Zero calls to public router.project-osrm.org are made anywhere in this app.
 */
function cleanBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function guardNoPublicOsrm(url: string): string {
  const cleaned = cleanBaseUrl(url);
  if (/project-osrm\.org/i.test(cleaned)) {
    throw new Error(
      'Public OSRM is disabled by your configuration. Please enter your Local / Self-Hosted OSRM server URL.'
    );
  }
  return cleaned;
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(id);
  }
}

export async function checkLocalOsrmHealth(
  settings: OsrmSettings,
  testLat = 8.373086,
  testLng = 77.084457
): Promise<OsrmHealthStatus> {
  let base: string;
  try {
    base = guardNoPublicOsrm(settings.url);
  } catch (e) {
    return {
      state: 'offline',
      message: (e as Error).message,
      checkedAt: Date.now(),
    };
  }
  const t0 = performance.now();
  try {
    const coords = `${testLng},${testLat};${testLng + 0.002},${testLat + 0.002}`;
    const res = await fetchWithTimeout(
      `${base}/route/v1/driving/${coords}?overview=false`,
      3500
    );
    if (!res.ok) {
      return {
        state: 'offline',
        message: `Server replied HTTP ${res.status}`,
        checkedAt: Date.now(),
      };
    }
    const json = await res.json();
    if (json?.code === 'Ok') {
      const latencyMs = Math.round(performance.now() - t0);
      return {
        state: 'online',
        latencyMs,
        message: `Local OSRM Online (${latencyMs} ms)`,
        checkedAt: Date.now(),
      };
    }
    return {
      state: 'offline',
      message: `Unexpected OSRM code: ${json?.code ?? 'unknown'}`,
      checkedAt: Date.now(),
    };
  } catch (err) {
    const isMixedContent =
      typeof window !== 'undefined' &&
      window.location.protocol === 'https:' &&
      base.startsWith('http://') &&
      !base.includes('127.0.0.1') &&
      !base.includes('localhost');
    return {
      state: 'offline',
      message: isMixedContent
        ? 'Blocked: HTTPS page cannot reach non-localhost HTTP OSRM (use Cloudflare HTTPS tunnel)'
        : `Offline (${(err as Error)?.name === 'AbortError' ? 'timeout' : 'unreachable'})`,
      checkedAt: Date.now(),
    };
  }
}

/**
 * Fetches an NxN distance matrix in METERS from Local OSRM `/table/v1/driving/`.
 * Returns null if unreachable or points exceed safe server request size.
 */
export async function fetchLocalDistanceMatrix(
  points: Array<{ lat: number; lng: number }>,
  settings: OsrmSettings
): Promise<number[][] | null> {
  if (points.length < 2 || points.length > 100) return null;
  let base: string;
  try {
    base = guardNoPublicOsrm(settings.url);
  } catch {
    return null;
  }
  const coordStr = points.map((p) => `${p.lng},${p.lat}`).join(';');
  try {
    const res = await fetchWithTimeout(
      `${base}/table/v1/driving/${coordStr}?annotations=distance`,
      12000
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.code !== 'Ok' || !Array.isArray(data.distances)) return null;

    // Normalize any null cells to Haversine * windingFactor IN METERS (zero km/m mismatch!)
    const n = points.length;
    const matrix: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const val = data.distances[i]?.[j];
        if (typeof val === 'number' && Number.isFinite(val)) {
          matrix[i][j] = val;
        } else {
          matrix[i][j] =
            haversineMeters(points[i].lat, points[i].lng, points[j].lat, points[j].lng) *
            settings.roadWindingFactor;
        }
      }
    }
    return matrix;
  } catch {
    return null;
  }
}

/** Builds a straight-line + winding-factor estimated round-trip route when Local OSRM is offline. */
export function buildEstimatedRouteGeometry(
  depot: { lat: number; lng: number; name: string },
  stops: Array<{ lat: number; lng: number; customerName: string }>,
  settings: OsrmSettings
): RouteGeometry {
  const speedMs = Math.max(1, settings.avgSpeedKmh) / 3.6;
  const wf = Math.max(1, settings.roadWindingFactor);

  const deliveryCoords: [number, number][] = [[depot.lng, depot.lat]];
  const segments: RouteSegmentInfo[] = [];
  let deliveryDistM = 0;

  let prevLat = depot.lat;
  let prevLng = depot.lng;
  let prevLabel = depot.name || 'BRN';

  stops.forEach((s, idx) => {
    const dM = haversineMeters(prevLat, prevLng, s.lat, s.lng) * wf;
    deliveryDistM += dM;
    deliveryCoords.push([s.lng, s.lat]);
    segments.push({
      fromLabel: prevLabel,
      toLabel: `#${idx + 1} ${s.customerName}`,
      distanceM: dM,
      durationSec: dM / speedMs,
      midLat: (prevLat + s.lat) / 2,
      midLng: (prevLng + s.lng) / 2,
      isReturnLeg: false,
    });
    prevLat = s.lat;
    prevLng = s.lng;
    prevLabel = `#${idx + 1} ${s.customerName}`;
  });

  const last = stops[stops.length - 1];
  const returnDistM = last
    ? haversineMeters(last.lat, last.lng, depot.lat, depot.lng) * wf
    : 0;
  const returnCoords: [number, number][] = last
    ? [
        [last.lng, last.lat],
        [depot.lng, depot.lat],
      ]
    : [];
  if (last) {
    segments.push({
      fromLabel: prevLabel,
      toLabel: `${depot.name || 'BRN'} (Return)`,
      distanceM: returnDistM,
      durationSec: returnDistM / speedMs,
      midLat: (last.lat + depot.lat) / 2,
      midLng: (last.lng + depot.lng) / 2,
      isReturnLeg: true,
    });
  }

  const totalDistM = deliveryDistM + returnDistM;
  const deliveryDurSec = deliveryDistM / speedMs;
  const returnDurSec = returnDistM / speedMs;

  return {
    deliveryCoords,
    returnCoords,
    deliveryDistM,
    deliveryDurSec,
    returnDistM,
    returnDurSec,
    totalDistM,
    totalDurSec: deliveryDurSec + returnDurSec,
    segments,
    source: 'estimated',
  };
}

/**
 * Fetches full closed-loop ROUND-TRIP road geometry from Local OSRM:
 * BRN -> Stop 1 -> Stop 2 -> ... -> Stop N -> BRN
 * Splits into Delivery Leg and Return-to-BRN Leg with exact per-segment metrics.
 */
export async function fetchLocalRoundTripRoute(
  depot: { lat: number; lng: number; name: string },
  stops: Array<{ lat: number; lng: number; customerName: string }>,
  settings: OsrmSettings
): Promise<RouteGeometry> {
  if (stops.length === 0) {
    return buildEstimatedRouteGeometry(depot, [], settings);
  }

  let base: string;
  try {
    base = guardNoPublicOsrm(settings.url);
  } catch {
    return buildEstimatedRouteGeometry(depot, stops, settings);
  }

  const allPts = [
    { lat: depot.lat, lng: depot.lng },
    ...stops.map((s) => ({ lat: s.lat, lng: s.lng })),
    { lat: depot.lat, lng: depot.lng },
  ];

  try {
    // Single closed-loop OSRM request: BRN -> Stop 1 -> ... -> Stop N -> BRN (50% fewer HTTP calls)
    const loopCoordStr = allPts.map((p) => `${p.lng},${p.lat}`).join(';');
    const lastStop = stops[stops.length - 1];

    const res = await fetchWithTimeout(
      `${base}/route/v1/driving/${loopCoordStr}?overview=full&geometries=geojson&continue_straight=false&steps=false`,
      25000
    );

    if (!res.ok) throw new Error(`Local OSRM HTTP ${res.status}`);
    const json = await res.json();
    if (json?.code !== 'Ok' || !json.routes?.length) {
      throw new Error(`OSRM route error: ${json?.code}`);
    }

    const route = json.routes[0];
    const fullCoords: [number, number][] = route.geometry.coordinates;
    const legs: Array<{ distance: number; duration: number }> = route.legs ?? [];

    // Find split index in fullCoords closest to lastStop so delivery & return legs render separately
    let splitIdx = fullCoords.length - 1;
    if (fullCoords.length >= 2) {
      let bestD = Infinity;
      // Search from middle onwards to avoid matching an earlier pass
      const startSearch = Math.floor(fullCoords.length * 0.4);
      for (let i = startSearch; i < fullCoords.length; i++) {
        const d = haversineMeters(lastStop.lat, lastStop.lng, fullCoords[i][1], fullCoords[i][0]);
        if (d < bestD) {
          bestD = d;
          splitIdx = i;
        }
      }
    }

    const deliveryCoords = fullCoords.slice(0, splitIdx + 1);
    const returnCoords = fullCoords.slice(splitIdx);

    const segments: RouteSegmentInfo[] = [];
    let deliveryDistM = 0;
    let deliveryDurSec = 0;
    for (let i = 0; i < stops.length; i++) {
      const p1 = i === 0 ? depot : stops[i - 1];
      const p2 = stops[i];
      const leg = legs[i];
      const dM = leg?.distance ?? haversineMeters(p1.lat, p1.lng, p2.lat, p2.lng);
      const dS = leg?.duration ?? 0;
      deliveryDistM += dM;
      deliveryDurSec += dS;
      segments.push({
        fromLabel: i === 0 ? depot.name || 'BRN' : `#${i} ${stops[i - 1].customerName}`,
        toLabel: `#${i + 1} ${p2.customerName}`,
        distanceM: dM,
        durationSec: dS,
        midLat: (p1.lat + p2.lat) / 2,
        midLng: (p1.lng + p2.lng) / 2,
        isReturnLeg: false,
      });
    }

    const retLeg = legs[stops.length];
    const returnDistM =
      retLeg?.distance ??
      haversineMeters(lastStop.lat, lastStop.lng, depot.lat, depot.lng) *
        settings.roadWindingFactor;
    const returnDurSec =
      retLeg?.duration ?? returnDistM / (Math.max(1, settings.avgSpeedKmh) / 3.6);

    segments.push({
      fromLabel: `#${stops.length} ${lastStop.customerName}`,
      toLabel: `${depot.name || 'BRN'} (Return)`,
      distanceM: returnDistM,
      durationSec: returnDurSec,
      midLat: (lastStop.lat + depot.lat) / 2,
      midLng: (lastStop.lng + depot.lng) / 2,
      isReturnLeg: true,
    });

    return {
      deliveryCoords,
      returnCoords,
      deliveryDistM,
      deliveryDurSec,
      returnDistM,
      returnDurSec,
      totalDistM: deliveryDistM + returnDistM,
      totalDurSec: deliveryDurSec + returnDurSec,
      segments,
      source: 'osrm-local',
    };
  } catch (err) {
    if (!settings.allowOfflineFallback) {
      throw err;
    }
    return buildEstimatedRouteGeometry(depot, stops, settings);
  }
}

/** Fetches a single point-to-point route (used in Driver View live navigation). */
export async function fetchLocalPointToPoint(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  settings: OsrmSettings
): Promise<{
  coords: [number, number][];
  distanceM: number;
  durationSec: number;
  source: 'osrm-local' | 'estimated';
}> {
  try {
    const base = guardNoPublicOsrm(settings.url);
    const res = await fetchWithTimeout(
      `${base}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson&steps=false`,
      7000
    );
    if (!res.ok) throw new Error('HTTP error');
    const json = await res.json();
    if (json?.code === 'Ok' && json.routes?.length) {
      return {
        coords: json.routes[0].geometry.coordinates,
        distanceM: json.routes[0].distance,
        durationSec: json.routes[0].duration,
        source: 'osrm-local',
      };
    }
    throw new Error('No route');
  } catch {
    const dM = haversineMeters(from.lat, from.lng, to.lat, to.lng) * settings.roadWindingFactor;
    return {
      coords: [
        [from.lng, from.lat],
        [to.lng, to.lat],
      ],
      distanceM: dM,
      durationSec: dM / (Math.max(1, settings.avgSpeedKmh) / 3.6),
      source: 'estimated',
    };
  }
}

export function geometryToMetrics(geo: RouteGeometry) {
  return {
    distKm: geo.totalDistM / 1000,
    deliveryDistKm: geo.deliveryDistM / 1000,
    returnDistKm: geo.returnDistM / 1000,
    durationSec: geo.totalDurSec,
    timeStr: formatDurationHMS(geo.totalDurSec),
    status: geo.source === 'osrm-local' ? ('ready' as const) : ('estimated' as const),
    source: geo.source,
  };
}