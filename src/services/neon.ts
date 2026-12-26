import { neon } from '@neondatabase/serverless';
import { DEFAULT_NEON_CONNECTION_STRING } from '../constants';
import { EnhancedLeapRow, SharedDriverPayload } from '../types';

export interface NeonDrcpMatch {
  retailerCode: string;
  dseCode: string;
  dseName: string;
  channel: string;
  lat: number | null;
  lng: number | null;
  source: 'neon-drcp' | 'neon-retailer';
}

export async function testNeonConnection(
  connectionString: string
): Promise<{ ok: boolean; rowCount?: number; error?: string }> {
  try {
    const sql = neon(connectionString);
    const res = await sql`SELECT COUNT(*)::int AS cnt FROM daily_drcp_report`;
    const cnt = Number((res as any[])?.[0]?.cnt ?? 0);
    return { ok: true, rowCount: cnt };
  } catch (err) {
    return { ok: false, error: (err as Error)?.message || 'Connection failed' };
  }
}

/**
 * Enriches deduplicated LEAP rows with DSE_NAME, CHANNEL, and GPS (latitude, longitude)
 * from Neon `daily_drcp_report`, falling back to `"Retailer list"` for any missing stores.
 */
export async function enrichLeapRowsFromNeon(
  rows: EnhancedLeapRow[],
  connectionString: string
): Promise<{
  enriched: EnhancedLeapRow[];
  matchedGps: number;
  matchedDse: number;
  totalUniqueStores: number;
}> {
  if (!connectionString.trim() || rows.length === 0) {
    return {
      enriched: rows,
      matchedGps: rows.filter((r) => r.lat !== null && r.lng !== null).length,
      matchedDse: rows.filter((r) => Boolean(r.dseName)).length,
      totalUniqueStores: new Set(rows.map((r) => r.code)).size,
    };
  }

  const sql = neon(connectionString);
  const storeCodes = Array.from(new Set(rows.map((r) => r.code.trim()).filter(Boolean)));
  const dseCodes = Array.from(new Set(rows.map((r) => r.dseCode.trim()).filter(Boolean)));

  const storeMap = new Map<
    string,
    { channel: string; lat: number | null; lng: number | null; dseName: string; source: 'neon-drcp' | 'neon-retailer' }
  >();
  const dseMap = new Map<string, string>();

  // 1. Query daily_drcp_report for stores (in chunks of 500 to keep query fast & safe)
  for (let i = 0; i < storeCodes.length; i += 500) {
    const chunk = storeCodes.slice(i, i + 500);
    const drcpStores = (await sql`
      SELECT DISTINCT ON (retailercode)
        retailercode,
        dsecode,
        dsename,
        channel,
        latitude,
        longitude
      FROM daily_drcp_report
      WHERE retailercode = ANY(${chunk})
    `) as Array<{
      retailercode: string;
      dsecode: string | null;
      dsename: string | null;
      channel: string | null;
      latitude: number | null;
      longitude: number | null;
    }>;

    for (const r of drcpStores) {
      const code = (r.retailercode || '').trim();
      if (!code) continue;
      const lat = typeof r.latitude === 'number' && Number.isFinite(r.latitude) ? r.latitude : null;
      const lng = typeof r.longitude === 'number' && Number.isFinite(r.longitude) ? r.longitude : null;
      storeMap.set(code, {
        channel: (r.channel || '').trim(),
        lat,
        lng,
        dseName: (r.dsename || '').trim(),
        source: 'neon-drcp',
      });
      if (r.dsecode && r.dsename) {
        dseMap.set(r.dsecode.trim(), r.dsename.trim());
      }
    }
  }

  // 2. Query daily_drcp_report for any DSE codes not yet resolved
  const unresolvedDses = dseCodes.filter((d) => !dseMap.has(d));
  if (unresolvedDses.length > 0) {
    const dseRows = (await sql`
      SELECT DISTINCT ON (dsecode) dsecode, dsename
      FROM daily_drcp_report
      WHERE dsecode = ANY(${unresolvedDses})
        AND dsename IS NOT NULL
    `) as Array<{ dsecode: string; dsename: string }>;
    for (const r of dseRows) {
      if (r.dsecode && r.dsename) {
        dseMap.set(r.dsecode.trim(), r.dsename.trim());
      }
    }
  }

  // 3. Fallback to "Retailer list" for any stores missing or lacking valid GPS
  const missingGpsCodes = storeCodes.filter((c) => {
    const hit = storeMap.get(c);
    return !hit || hit.lat === null || hit.lng === null || hit.lat === 0 || hit.lng === 0;
  });

  if (missingGpsCodes.length > 0) {
    for (let i = 0; i < missingGpsCodes.length; i += 500) {
      const chunk = missingGpsCodes.slice(i, i + 500);
      const retRows = (await sql`
        SELECT DISTINCT ON (retailer_code)
          retailer_code,
          channel_name,
          latitude,
          longitude
        FROM "Retailer list"
        WHERE retailer_code = ANY(${chunk})
      `) as Array<{
        retailer_code: string;
        channel_name: string | null;
        latitude: number | null;
        longitude: number | null;
      }>;
      for (const r of retRows) {
        const code = (r.retailer_code || '').trim();
        if (!code) continue;
        const existing = storeMap.get(code);
        const lat = typeof r.latitude === 'number' && Number.isFinite(r.latitude) && r.latitude !== 0 ? r.latitude : null;
        const lng = typeof r.longitude === 'number' && Number.isFinite(r.longitude) && r.longitude !== 0 ? r.longitude : null;
        storeMap.set(code, {
          channel: existing?.channel || (r.channel_name || '').trim(),
          lat: existing?.lat ?? lat,
          lng: existing?.lng ?? lng,
          dseName: existing?.dseName || '',
          source: existing?.lat ? existing.source : 'neon-retailer',
        });
      }
    }
  }

  // 4. Merge back into rows
  const enriched: EnhancedLeapRow[] = rows.map((row) => {
    const storeHit = storeMap.get(row.code.trim());
    const resolvedDseName = row.dseName || dseMap.get(row.dseCode.trim()) || storeHit?.dseName || '';
    const resolvedChannel = row.channel || storeHit?.channel || '';
    const resolvedLat = row.lat ?? storeHit?.lat ?? null;
    const resolvedLng = row.lng ?? storeHit?.lng ?? null;
    const gpsSource =
      row.lat !== null && row.lng !== null
        ? row.gpsSource
        : resolvedLat !== null && resolvedLng !== null
        ? storeHit?.source ?? 'neon-drcp'
        : 'missing';

    return {
      ...row,
      dseName: resolvedDseName,
      channel: resolvedChannel,
      lat: resolvedLat,
      lng: resolvedLng,
      gpsSource,
    };
  });

  const uniqueWithGps = new Set(
    enriched.filter((r) => r.lat !== null && r.lng !== null).map((r) => r.code)
  ).size;
  const matchedDse = enriched.filter((r) => Boolean(r.dseName)).length;

  return {
    enriched,
    matchedGps: uniqueWithGps,
    matchedDse,
    totalUniqueStores: storeCodes.length,
  };
}

function generateShortRouteId(): string {
  const chars = 'abcdefghijkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export async function saveDriverRouteToNeon(
  payload: SharedDriverPayload,
  connectionString = DEFAULT_NEON_CONNECTION_STRING
): Promise<string> {
  const sql = neon(connectionString);
  const id = generateShortRouteId();
  await sql`
    INSERT INTO smart_routing (id, vehicle_name, payload_json, visited_indices)
    VALUES (${id}, ${payload.vehicleName}, ${JSON.stringify(payload)}::jsonb, ARRAY[]::integer[])
  `;
  return id;
}

export async function loadDriverRouteFromNeon(
  id: string,
  connectionString = DEFAULT_NEON_CONNECTION_STRING
): Promise<{ payload: SharedDriverPayload; visitedIndices: number[] } | null> {
  const sql = neon(connectionString);
  const rows = (await sql`
    SELECT payload_json, visited_indices
    FROM smart_routing
    WHERE id = ${id}
    LIMIT 1
  `) as Array<{ payload_json: SharedDriverPayload; visited_indices: number[] | null }>;
  if (!rows || rows.length === 0) return null;
  return {
    payload: rows[0].payload_json,
    visitedIndices: Array.isArray(rows[0].visited_indices) ? rows[0].visited_indices : [],
  };
}

export async function updateDriverVisitedInNeon(
  id: string,
  visitedIndices: number[],
  connectionString = DEFAULT_NEON_CONNECTION_STRING
): Promise<void> {
  const sql = neon(connectionString);
  await sql`
    UPDATE smart_routing
    SET visited_indices = ${visitedIndices}::integer[],
        updated_at = NOW()
    WHERE id = ${id}
  `;
}
