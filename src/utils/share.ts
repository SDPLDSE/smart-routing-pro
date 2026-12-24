import { BranchDepot, SharedDriverPayload, StoreRecord, VehicleConfig, VehicleMetrics } from '../types';
import { getDateStamp } from './excel';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function buildDriverPayload(
  vehicleIdx: number,
  cluster: StoreRecord[],
  depot: BranchDepot,
  color: string,
  vehicleConfig: VehicleConfig | undefined,
  osrmUrl: string,
  metrics?: VehicleMetrics
): SharedDriverPayload {
  return {
    v: 1,
    vehicleName: vehicleConfig?.name || `V${vehicleIdx + 1}`,
    color,
    osrmUrl,
    depot: {
      name: depot.name,
      code: depot.code,
      lat: depot.lat,
      lng: depot.lng,
    },
    stores: cluster.map((s) => ({
      n: s.customerName,
      c: s.customerCode,
      i: s.invoiceNo,
      a: s.netAmount,
      lat: s.lat,
      lng: s.lng,
      cat: s.category,
      ch: s.channel,
    })),
    metrics: metrics
      ? {
          distKm: Number(metrics.distKm.toFixed(2)),
          timeStr: metrics.timeStr,
          source: metrics.source,
        }
      : undefined,
  };
}

/** Encodes a full vehicle route into a compact URL hash string (deflate-raw when available). */
export async function encodeDriverUrl(payload: SharedDriverPayload): Promise<string> {
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  let token = '';
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      await writer.write(jsonBytes);
      await writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      token = `z.${bytesToBase64Url(new Uint8Array(buf))}`;
    } catch {
      token = `j.${bytesToBase64Url(jsonBytes)}`;
    }
  } else {
    token = `j.${bytesToBase64Url(jsonBytes)}`;
  }
  const base = `${window.location.origin}${window.location.pathname}`;
  return `${base}#/driver?data=${token}`;
}

export async function decodeDriverToken(token: string): Promise<SharedDriverPayload | null> {
  try {
    if (!token) return null;
    if (token.startsWith('z.') && typeof DecompressionStream !== 'undefined') {
      const compressed = base64UrlToBytes(token.slice(2));
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(compressed as unknown as BufferSource);
      await writer.close();
      const text = await new Response(ds.readable).text();
      return JSON.parse(text) as SharedDriverPayload;
    }
    if (token.startsWith('j.')) {
      const bytes = base64UrlToBytes(token.slice(2));
      return JSON.parse(new TextDecoder().decode(bytes)) as SharedDriverPayload;
    }
    // Raw legacy fallback
    const bytes = base64UrlToBytes(token);
    return JSON.parse(new TextDecoder().decode(bytes)) as SharedDriverPayload;
  } catch (err) {
    console.error('Failed to decode driver route token:', err);
    return null;
  }
}

export function buildWhatsAppSummaryText(
  depot: BranchDepot,
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[]
): string {
  const dateStr = getDateStamp();
  let totalBills = 0;
  let totalAmount = 0;
  let totalKm = 0;

  const lines: string[] = [
    `*Smart Routing Round-Trip Plan (${dateStr})*`,
    `Depot: *${depot.name}*${depot.code ? ` (${depot.code})` : ''}`,
    '',
  ];

  clusters.forEach((cluster, i) => {
    if (cluster.length === 0) return;
    const vName = vehicleConfigs[i]?.name || `V${i + 1}`;
    const amt = cluster.reduce((s, x) => s + x.netAmount, 0);
    const m = metrics[i];
    const km = m?.distKm ?? 0;
    const t = m?.timeStr ?? '00:00:00';
    totalBills += cluster.length;
    totalAmount += amt;
    totalKm += km;
    lines.push(
      `• *${vName}*: ${cluster.length} bills | ₹${Math.round(amt).toLocaleString('en-IN')} | ${km.toFixed(1)} km | ${t}`
    );
  });

  lines.push('');
  lines.push(
    `*TOTAL*: ${totalBills} bills | ₹${Math.round(totalAmount).toLocaleString('en-IN')} | ${totalKm.toFixed(1)} km`
  );
  lines.push('_Attach the exported Excel/PNG from Smart Routing Pro if sharing reports._');
  return lines.join('\n');
}

export function buildGoogleMapsMultiStopUrl(
  depot: BranchDepot,
  cluster: StoreRecord[],
  roundTrip = true
): string {
  if (cluster.length === 0) return '#';
  const origin = `${depot.lat},${depot.lng}`;
  // Google Maps web URL supports up to ~9 waypoints nicely in free mode
  const destStore = cluster[cluster.length - 1];
  const destination = roundTrip ? origin : `${destStore.lat},${destStore.lng}`;
  const middle = roundTrip ? cluster : cluster.slice(0, -1);
  const capped = middle.slice(0, 9);
  const waypoints = capped.map((s) => `${s.lat},${s.lng}`).join('|');
  const params = new URLSearchParams({
    api: '1',
    origin,
    destination,
    travelmode: 'driving',
  });
  if (waypoints) params.set('waypoints', waypoints);
  return `https://www.google.com/maps/dir/?${params.toString()}`;
}


export function exportRoutesKml(
  depot: BranchDepot,
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  vehicleColors: string[],
  geometries: Array<{ deliveryCoords: [number, number][]; returnCoords: [number, number][] }>
): void {
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  // KML color is aabbggrr
  const hexToKmlColor = (hex: string, alpha = 'ff') => {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return `${alpha}f8bd38`;
    const r = clean.slice(0, 2);
    const g = clean.slice(2, 4);
    const b = clean.slice(4, 6);
    return `${alpha}${b}${g}${r}`.toLowerCase();
  };

  const folders: string[] = [];
  clusters.forEach((cluster, vIdx) => {
    if (cluster.length === 0) return;
    const vName = vehicleConfigs[vIdx]?.name || `V${vIdx + 1}`;
    const color = vehicleColors[vIdx] || '#38bdf8';
    const kmlColor = hexToKmlColor(color, 'ff');
    const geo = geometries[vIdx];
    const lineCoords =
      geo && geo.deliveryCoords.length >= 2
        ? [...geo.deliveryCoords, ...(geo.returnCoords?.slice(1) ?? [])]
        : [
            [depot.lng, depot.lat] as [number, number],
            ...cluster.map((s) => [s.lng, s.lat] as [number, number]),
            [depot.lng, depot.lat] as [number, number],
          ];

    const coordText = lineCoords.map(([lng, lat]) => `${lng},${lat},0`).join(' ');
    const placemarks = cluster
      .map(
        (s, sIdx) => `
      <Placemark>
        <name>#${sIdx + 1} ${esc(s.customerName)}</name>
        <description>${esc(s.customerCode)} | Inv: ${esc(s.invoiceNo)} | ₹${s.netAmount.toFixed(2)} | ${esc(s.category)}</description>
        <Point><coordinates>${s.lng},${s.lat},0</coordinates></Point>
      </Placemark>`
      )
      .join('');

    folders.push(`
    <Folder>
      <name>${esc(vName)} (${cluster.length} stops)</name>
      <Placemark>
        <name>${esc(vName)} Route</name>
        <Style><LineStyle><color>${kmlColor}</color><width>4</width></LineStyle></Style>
        <LineString><tessellate>1</tessellate><coordinates>${coordText}</coordinates></LineString>
      </Placemark>${placemarks}
    </Folder>`);
  });

  const kml = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Smart Routing Pro - ${esc(depot.name)}</name>
    <Placemark>
      <name>Depot: ${esc(depot.name)}</name>
      <Point><coordinates>${depot.lng},${depot.lat},0</coordinates></Point>
    </Placemark>${folders.join('')}
  </Document>
</kml>`;

  const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Smart_Routing_${depot.name.replace(/\W+/g, '_')}.kml`;
  a.click();
}
