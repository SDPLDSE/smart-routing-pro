import { BranchDepot, OsrmSettings, StoreRecord, VehicleConfig } from '../types';
import { fetchLocalDistanceMatrix } from '../services/osrm';
import { haversineMeters } from '../utils/geo';

interface WorkUnit {
  stores: StoreRecord[];
  lat: number;
  lng: number;
  billCount: number;
}

const MICRO_CLUSTER_RADIUS_M = 200; // Accurate 200m Haversine proximity

/** Groups co-located / nearby invoices (<= 200m) so a vehicle never splits the same junction/complex. */
function buildMicroClusters(stores: StoreRecord[]): WorkUnit[] {
  const n = stores.length;
  const visited = new Array<boolean>(n).fill(false);
  const units: WorkUnit[] = [];

  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    const group: StoreRecord[] = [stores[i]];
    visited[i] = true;

    let ptr = 0;
    while (ptr < group.length) {
      const curr = group[ptr++];
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        if (haversineMeters(curr.lat, curr.lng, stores[j].lat, stores[j].lng) <= MICRO_CLUSTER_RADIUS_M) {
          visited[j] = true;
          group.push(stores[j]);
        }
      }
    }

    const lat = group.reduce((s, p) => s + p.lat, 0) / group.length;
    const lng = group.reduce((s, p) => s + p.lng, 0) / group.length;
    units.push({
      stores: group,
      lat,
      lng,
      billCount: group.length,
    });
  }
  return units;
}

/**
 * Balanced, Channel- and Capacity-Constrained K-Means++ clustering across N vehicles.
 * Guarantees zero lost stores (overflow stores fall back to nearest eligible vehicle).
 */
export function clusterStores(
  stores: StoreRecord[],
  depot: BranchDepot,
  configs: VehicleConfig[]
): { clusters: StoreRecord[][]; unassignedOverflow: number } {
  const k = configs.length;
  if (k === 0 || stores.length === 0) {
    return { clusters: Array.from({ length: k }, () => []), unassignedOverflow: stores.length };
  }

  // Group by micro-cluster respecting primary channel so mixed channels in same building stay separable if needed
  const byChannel = new Map<string, StoreRecord[]>();
  for (const s of stores) {
    const arr = byChannel.get(s.channel) ?? [];
    arr.push(s);
    byChannel.set(s.channel, arr);
  }
  const workUnits: WorkUnit[] = [];
  for (const chStores of byChannel.values()) {
    workUnits.push(...buildMicroClusters(chStores));
  }

  // K-Means++ farthest-first seeding (anchored near farthest stores spread angularly around depot)
  const sortedByDepot = [...workUnits].sort(
    (a, b) =>
      haversineMeters(depot.lat, depot.lng, b.lat, b.lng) -
      haversineMeters(depot.lat, depot.lng, a.lat, a.lng)
  );
  const centroids: Array<{ lat: number; lng: number }> = [];
  centroids.push({ lat: sortedByDepot[0].lat, lng: sortedByDepot[0].lng });

  for (let c = 1; c < k; c++) {
    let bestD = -1;
    let bestU = sortedByDepot[0];
    for (const u of workUnits) {
      let minD = Infinity;
      for (const ct of centroids) {
        const d = haversineMeters(u.lat, u.lng, ct.lat, ct.lng);
        if (d < minD) minD = d;
      }
      if (minD > bestD) {
        bestD = minD;
        bestU = u;
      }
    }
    centroids.push({ lat: bestU.lat, lng: bestU.lng });
  }

  let clusters: StoreRecord[][] = Array.from({ length: k }, () => []);
  let overflowCount = 0;

  // Ensure K-Means territory assignment never overflows prematurely into a distant vehicle's territory
  const totalCap = configs.reduce((s, c) => s + c.maxBills, 0);
  const autoScale = stores.length > totalCap ? Math.ceil(stores.length / k) + 5 : 0;

  const iterations = 10;
  for (let iter = 0; iter < iterations; iter++) {
    clusters = Array.from({ length: k }, () => []);
    const assigned = new Array<boolean>(workUnits.length).fill(false);
    const loads = new Array<number>(k).fill(0);
    overflowCount = 0;

    // Sort all (unit, centroid) pairs by distance ascending
    const pairs: Array<{ uIdx: number; cIdx: number; d: number }> = [];
    for (let uIdx = 0; uIdx < workUnits.length; uIdx++) {
      const u = workUnits[uIdx];
      for (let cIdx = 0; cIdx < k; cIdx++) {
        pairs.push({
          uIdx,
          cIdx,
          d: haversineMeters(u.lat, u.lng, centroids[cIdx].lat, centroids[cIdx].lng),
        });
      }
    }
    pairs.sort((a, b) => a.d - b.d);

    for (const p of pairs) {
      if (assigned[p.uIdx]) continue;
      const u = workUnits[p.uIdx];
      const ch = u.stores[0].channel;
      const cfg = configs[p.cIdx];
      const effCap = Math.max(cfg.maxBills, autoScale);
      if (cfg.allowedChannels.includes(ch) && loads[p.cIdx] + u.billCount <= effCap) {
        assigned[p.uIdx] = true;
        loads[p.cIdx] += u.billCount;
        clusters[p.cIdx].push(...u.stores);
      }
    }

    // Overflow pass: assign remaining units to nearest vehicle allowing that channel (or nearest overall)
    for (let uIdx = 0; uIdx < workUnits.length; uIdx++) {
      if (assigned[uIdx]) continue;
      const u = workUnits[uIdx];
      const ch = u.stores[0].channel;
      let bestC = -1;
      let bestScore = Infinity;

      for (let cIdx = 0; cIdx < k; cIdx++) {
        if (!configs[cIdx].allowedChannels.includes(ch)) continue;
        const d = haversineMeters(u.lat, u.lng, centroids[cIdx].lat, centroids[cIdx].lng);
        // Gentle load-balance penalty (500 m per excess bill over cap)
        const excess = Math.max(0, loads[cIdx] + u.billCount - configs[cIdx].maxBills);
        const score = d + excess * 500;
        if (score < bestScore) {
          bestScore = score;
          bestC = cIdx;
        }
      }

      if (bestC === -1) {
        for (let cIdx = 0; cIdx < k; cIdx++) {
          const d = haversineMeters(u.lat, u.lng, centroids[cIdx].lat, centroids[cIdx].lng);
          if (d < bestScore) {
            bestScore = d;
            bestC = cIdx;
          }
        }
        overflowCount += u.billCount;
      }

      if (bestC >= 0) {
        assigned[uIdx] = true;
        loads[bestC] += u.billCount;
        clusters[bestC].push(...u.stores);
      }
    }

    // Update centroids (keep previous if empty)
    for (let cIdx = 0; cIdx < k; cIdx++) {
      if (clusters[cIdx].length > 0) {
        centroids[cIdx] = {
          lat: clusters[cIdx].reduce((s, x) => s + x.lat, 0) / clusters[cIdx].length,
          lng: clusters[cIdx].reduce((s, x) => s + x.lng, 0) / clusters[cIdx].length,
        };
      }
    }
  }

  return { clusters, unassignedOverflow: overflowCount };
}

/** Compute exact closed-loop round-trip tour cost (depot = -1, stops = 0..n-1) in METERS. */
function tourCost(order: number[], distFn: (a: number, b: number) => number): number {
  if (order.length === 0) return 0;
  let total = distFn(-1, order[0]);
  for (let i = 0; i < order.length - 1; i++) {
    total += distFn(order[i], order[i + 1]);
  }
  total += distFn(order[order.length - 1], -1);
  return total;
}

/**
 * Advanced Asymmetric Closed-Loop Round-Trip TSP Solver:
 * - Multi-start Nearest Neighbor
 * - Asymmetric 2-opt (segment reversal cost accounts for one-way road matrix!)
 * - Or-opt (relocates 1, 2, or 3-node chains into strictly shorter loop positions)
 */
function solveClosedLoopTSP(
  n: number,
  distFn: (a: number, b: number) => number
): number[] {
  if (n <= 1) return n === 1 ? [0] : [];
  if (n === 2) {
    const c01 = tourCost([0, 1], distFn);
    const c10 = tourCost([1, 0], distFn);
    return c01 <= c10 ? [0, 1] : [1, 0];
  }

  // Pick up to 4 promising starts: nearest to depot + 3 spread-out stops
  const starts: number[] = [];
  const byDepot = Array.from({ length: n }, (_, i) => i).sort(
    (a, b) => distFn(-1, a) - distFn(-1, b)
  );
  starts.push(byDepot[0]);
  if (n >= 4) starts.push(byDepot[Math.floor(n / 3)]);
  if (n >= 6) starts.push(byDepot[Math.floor((2 * n) / 3)]);
  if (n >= 8) starts.push(byDepot[n - 1]);

  let bestOrder: number[] = [];
  let bestCost = Infinity;

  for (const firstNode of starts) {
    const visited = new Array<boolean>(n).fill(false);
    const order: number[] = [firstNode];
    visited[firstNode] = true;

    while (order.length < n) {
      const last = order[order.length - 1];
      let next = -1;
      let minD = Infinity;
      for (let j = 0; j < n; j++) {
        if (visited[j]) continue;
        const d = distFn(last, j);
        if (d < minD) {
          minD = d;
          next = j;
        }
      }
      visited[next] = true;
      order.push(next);
    }

    // 2-opt (exact asymmetric reversal cost for round-trip loop)
    let improved = true;
    let guard = 0;
    while (improved && guard < 120) {
      improved = false;
      guard++;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const prevI = i === 0 ? -1 : order[i - 1];
          const nextJ = j === n - 1 ? -1 : order[j + 1];

          let removed = distFn(prevI, order[i]) + distFn(order[j], nextJ);
          for (let m = i; m < j; m++) {
            removed += distFn(order[m], order[m + 1]);
          }

          let added = distFn(prevI, order[j]) + distFn(order[i], nextJ);
          for (let m = j; m > i; m--) {
            added += distFn(order[m], order[m - 1]);
          }

          if (added < removed - 0.5) {
            let lo = i;
            let hi = j;
            while (lo < hi) {
              const tmp = order[lo];
              order[lo] = order[hi];
              order[hi] = tmp;
              lo++;
              hi--;
            }
            improved = true;
          }
        }
      }
    }

    // Or-opt: relocate chains of length 1, 2, 3 to any better slot in the closed loop
    let orImproved = true;
    let orGuard = 0;
    while (orImproved && orGuard < 80) {
      orImproved = false;
      orGuard++;
      for (const segLen of [1, 2, 3]) {
        if (n <= segLen + 1) continue;
        for (let i = 0; i <= n - segLen; i++) {
          const prev = i === 0 ? -1 : order[i - 1];
          const next = i + segLen === n ? -1 : order[i + segLen];
          const first = order[i];
          const last = order[i + segLen - 1];
          const removeGain =
            distFn(prev, first) + distFn(last, next) - distFn(prev, next);

          let bestPos = -1;
          let bestDelta = -0.5;

          const remainingLen = n - segLen;
          for (let pos = 0; pos <= remainingLen; pos++) {
            if (pos === i) continue;
            // Translate pos in array without segment back to original nodes
            const getRemNode = (idx: number) =>
              idx < i ? order[idx] : order[idx + segLen];
            const insPrev = pos === 0 ? -1 : getRemNode(pos - 1);
            const insNext = pos === remainingLen ? -1 : getRemNode(pos);
            const insertCost =
              distFn(insPrev, first) + distFn(last, insNext) - distFn(insPrev, insNext);
            const delta = insertCost - removeGain;
            if (delta < bestDelta) {
              bestDelta = delta;
              bestPos = pos;
            }
          }

          if (bestPos !== -1) {
            const seg = order.splice(i, segLen);
            order.splice(bestPos, 0, ...seg);
            orImproved = true;
            break;
          }
        }
        if (orImproved) break;
      }
    }

    const c = tourCost(order, distFn);
    if (c < bestCost) {
      bestCost = c;
      bestOrder = order;
    }
  }

  return bestOrder;
}

/**
 * Optimizes a single vehicle's cluster into the minimum Round-Trip sequence (BRN -> Stops -> BRN).
 * Uses Local OSRM `/table/v1/driving/` distance matrix when online, falling back seamlessly to Haversine×1.3 meters.
 */
export async function optimizeVehicleRouteAsync(
  cluster: StoreRecord[],
  depot: BranchDepot,
  settings: OsrmSettings
): Promise<StoreRecord[]> {
  if (cluster.length <= 1) return [...cluster];

  const microUnits = buildMicroClusters(cluster);
  const points = [
    { lat: depot.lat, lng: depot.lng },
    ...microUnits.map((u) => ({ lat: u.lat, lng: u.lng })),
  ];

  const osrmMatrix = await fetchLocalDistanceMatrix(points, settings);
  const distFn = (a: number, b: number): number => {
    const ia = a === -1 ? 0 : a + 1;
    const ib = b === -1 ? 0 : b + 1;
    if (osrmMatrix) return osrmMatrix[ia][ib];
    return (
      haversineMeters(points[ia].lat, points[ia].lng, points[ib].lat, points[ib].lng) *
      settings.roadWindingFactor
    );
  };

  const unitOrder = solveClosedLoopTSP(microUnits.length, distFn);

  // Expand each micro-cluster ordered by nearest approach from the previous visited store
  const result: StoreRecord[] = [];
  for (let i = 0; i < unitOrder.length; i++) {
    const group = [...microUnits[unitOrder[i]].stores];
    if (group.length === 1) {
      result.push(group[0]);
      continue;
    }
    let currLat = i === 0 ? depot.lat : result[result.length - 1].lat;
    let currLng = i === 0 ? depot.lng : result[result.length - 1].lng;
    while (group.length > 0) {
      let bestIdx = 0;
      let bestD = Infinity;
      for (let g = 0; g < group.length; g++) {
        const d = haversineMeters(currLat, currLng, group[g].lat, group[g].lng);
        if (d < bestD) {
          bestD = d;
          bestIdx = g;
        }
      }
      const chosen = group.splice(bestIdx, 1)[0];
      result.push(chosen);
      currLat = chosen.lat;
      currLng = chosen.lng;
    }
  }
  return result;
}