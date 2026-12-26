import * as XLSX from 'xlsx';
import {
  CHANNEL_CAPACITY_AMOUNT,
  classifyChannel,
  resolveBranchCode,
} from '../constants';
import {
  BranchColumnMapping,
  BranchDepot,
  EnhancedLeapRow,
  StoreColumnMapping,
  StoreRecord,
  VehicleConfig,
  VehicleMetrics,
} from '../types';

export interface ParsedSheetRaw {
  columns: string[];
  rows: Record<string, unknown>[];
  fileName: string;
}

export async function readSpreadsheet(file: File): Promise<ParsedSheetRaw> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });
  const columns =
    rows.length > 0
      ? Object.keys(rows[0])
      : ((XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 })[0] as string[]) ?? []);
  return { columns, rows, fileName: file.name };
}

function findBestColumn(columns: string[], patterns: string[]): string {
  const normCols = columns.map((c) => ({
    raw: c,
    norm: c.toLowerCase().replace(/[^a-z0-9]/g, ''),
  }));
  // Exact normalized match first
  for (const p of patterns) {
    const exact = normCols.find((c) => c.norm === p);
    if (exact) return exact.raw;
  }
  // Substring match
  for (const p of patterns) {
    const sub = normCols.find((c) => c.norm.includes(p));
    if (sub) return sub.raw;
  }
  return '';
}

export function autoDetectStoreMapping(columns: string[]): StoreColumnMapping {
  return {
    customerCode: findBestColumn(columns, [
      'customercode',
      'retailercode',
      'storecode',
      'outletcode',
      'code',
    ]),
    customerName: findBestColumn(columns, [
      'customername',
      'retailername',
      'storename',
      'outletname',
      'name',
      'shop',
    ]),
    invoiceNo: findBestColumn(columns, ['invoiceno', 'invoice', 'billno', 'invno']),
    invoiceDate: findBestColumn(columns, ['invoicedate', 'billdate', 'date']),
    netAmount: findBestColumn(columns, ['netamount', 'amount', 'billamount', 'value', 'net']),
    lat: findBestColumn(columns, ['latitude', 'lat', 'ycoord', 'y']),
    lng: findBestColumn(columns, ['longitude', 'lng', 'long', 'lon', 'xcoord', 'x']),
    category: findBestColumn(columns, [
      'category',
      'channel',
      'chnl',
      'classification',
      'channeldesc',
    ]),
  };
}

export function autoDetectBranchMapping(columns: string[]): BranchColumnMapping {
  return {
    branchName: findBestColumn(columns, [
      'branchname',
      'brnname',
      'branch',
      'brn',
      'depot',
      'customername',
      'name',
      'location',
    ]),
    branchCode: findBestColumn(columns, [
      'branchcode',
      'brncode',
      'depotcode',
      'customercode',
      'code',
      'id',
    ]),
    lat: findBestColumn(columns, ['latitude', 'lat', 'ycoord', 'y']),
    lng: findBestColumn(columns, ['longitude', 'lng', 'long', 'lon', 'xcoord', 'x']),
  };
}

function toNum(v: unknown): number {
  if (typeof v === 'number') return v;
  const cleaned = String(v ?? '')
    .replace(/,/g, '')
    .trim();
  const n = parseFloat(cleaned);
  return Number.isFinite(n) ? n : NaN;
}

export function buildBranchesFromRaw(
  rows: Record<string, unknown>[],
  mapping: BranchColumnMapping
): BranchDepot[] {
  const out: BranchDepot[] = [];
  rows.forEach((row, idx) => {
    const lat = toNum(row[mapping.lat]);
    const lng = toNum(row[mapping.lng]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      return;
    }
    const rawName = String(mapping.branchName ? row[mapping.branchName] ?? '' : '').trim();
    const name = rawName || `BRN_${idx + 1}`;
    const explicitCode = String(mapping.branchCode ? row[mapping.branchCode] ?? '' : '').trim();
    const code = explicitCode || resolveBranchCode(name);
    out.push({
      id: `brn_${idx}_${name.replace(/\W+/g, '_')}`,
      name,
      code,
      lat,
      lng,
      raw: row,
    });
  });
  return out;
}

export function buildStoresFromRaw(
  rows: Record<string, unknown>[],
  mapping: StoreColumnMapping
): { stores: StoreRecord[]; inlineBrnRow: BranchDepot | null; skippedCount: number } {
  const stores: StoreRecord[] = [];
  let inlineBrnRow: BranchDepot | null = null;
  let skippedCount = 0;

  rows.forEach((row, idx) => {
    const lat = toNum(row[mapping.lat]);
    const lng = toNum(row[mapping.lng]);
    const name = String(mapping.customerName ? row[mapping.customerName] ?? '' : '').trim();
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      skippedCount++;
      return;
    }

    // Smartly isolate inline BRN row (like smart route templete.xlsx) so it never becomes a customer stop
    if (name.toUpperCase() === 'BRN' || name.toUpperCase() === 'BRANCH' || name.toUpperCase() === 'DEPOT') {
      inlineBrnRow = {
        id: 'inline_brn',
        name: 'BRN',
        code: resolveBranchCode('BRN'),
        lat,
        lng,
        raw: row,
      };
      return;
    }

    const customerCode = String(
      mapping.customerCode ? row[mapping.customerCode] ?? '' : ''
    ).trim();
    const invoiceNo = String(mapping.invoiceNo ? row[mapping.invoiceNo] ?? '' : '').trim();
    const invoiceDate = String(mapping.invoiceDate ? row[mapping.invoiceDate] ?? '' : '').trim();
    const netAmountVal = toNum(mapping.netAmount ? row[mapping.netAmount] : 0);
    const netAmount = Number.isFinite(netAmountVal) ? netAmountVal : 0;
    const category = String(mapping.category ? row[mapping.category] ?? '' : '').trim() || 'Other';

    stores.push({
      uid: `s_${idx}_${customerCode || 'x'}_${invoiceNo || idx}`,
      customerCode: customerCode || `UP_${idx + 1}`,
      customerName: name || `Store ${idx + 1}`,
      invoiceNo: invoiceNo || '',
      invoiceDate: invoiceDate || '',
      netAmount,
      lat,
      lng,
      category,
      channel: classifyChannel(category),
      raw: row,
    });
  });

  return { stores, inlineBrnRow, skippedCount };
}

export function getDateStamp(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function getYmdStamp(): string {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function downloadWorkbook(wb: XLSX.WorkBook, filename: string): void {
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadSampleBranchTemplate(): void {
  const rows = [
    { 'Branch Name': 'NKA', 'Branch Code': '2002292082', Latitude: 8.373086, Longitude: 77.084457 },
    { 'Branch Name': 'TVM', 'Branch Code': '2001596267', Latitude: 8.524139, Longitude: 76.936638 },
    { 'Branch Name': 'KTM', 'Branch Code': '2001596262', Latitude: 9.530812, Longitude: 76.517131 },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Branches');
  downloadWorkbook(wb, 'BRN_Locations_Template.xlsx');
}

export function downloadSampleStoreTemplate(): void {
  const rows = [
    {
      'Customer Code': 'SDNKA_14452',
      'Customer Name': 'SABARI STORE _ SUPER BAZAR-[UNNI S K][2][6335]',
      'Invoice No': 'SDNKA-25-I026836',
      'Invoice Date': '2026-02-10',
      'Net Amount': 6335,
      Latitude: 8.380462,
      Longitude: 77.119155,
      Category: 'Hyper',
    },
    {
      'Customer Code': 'SDNKA_20003',
      'Customer Name': 'DIVINE PHARMACY-[BILHAN S S][1][5860]',
      'Invoice No': 'SDNKA-25-I026879',
      'Invoice Date': '2026-02-10',
      'Net Amount': 5860,
      Latitude: 8.316123,
      Longitude: 77.090179,
      Category: 'Small A Pharmacy',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  downloadWorkbook(wb, 'Smart_Routing_Stores_Template.xlsx');
}

function buildResultsSheet(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[]
): XLSX.WorkSheet {
  const rows: Record<string, unknown>[] = [];
  clusters.forEach((cluster, vIdx) => {
    const vName = vehicleConfigs[vIdx]?.name || `V${vIdx + 1}`;
    const m = metrics[vIdx];
    cluster.forEach((store, sIdx) => {
      rows.push({
        ...store.raw,
        'Customer Code': store.customerCode,
        'Customer Name': store.customerName,
        'Invoice No': store.invoiceNo,
        'Invoice Date': store.invoiceDate,
        'Net Amount': store.netAmount,
        Latitude: store.lat,
        Longitude: store.lng,
        Category: store.category,
        'Channel Group': store.channel,
        'Assigned Vehicle': vName,
        'Delivery Sequence': sIdx + 1,
        'Vehicle Delivery Dist (KM)': m ? m.deliveryDistKm.toFixed(2) : '0.00',
        'Vehicle Return Dist (KM)': m ? m.returnDistKm.toFixed(2) : '0.00',
        'Vehicle Round-Trip Dist (KM)': m ? m.distKm.toFixed(2) : '0.00',
        'Vehicle Total Time': m ? m.timeStr : '00:00:00',
        'Distance Source': m?.source === 'osrm-local' ? 'Local OSRM' : 'Estimated (Haversine x1.3)',
      });
    });
  });
  return XLSX.utils.json_to_sheet(rows);
}

function buildSummarySheet(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[]
): XLSX.WorkSheet {
  const rows = clusters.map((cluster, i) => {
    const vNameBase = vehicleConfigs[i]?.name || `V${i + 1}`;
    const groups = Array.from(new Set(cluster.map((s) => s.channel)));
    const label = groups.length > 0 ? `${vNameBase} (${groups.join(', ')})` : vNameBase;
    const billAmount = cluster.reduce((sum, s) => sum + s.netAmount, 0);

    let amountCap = CHANNEL_CAPACITY_AMOUNT.Other;
    if (groups.includes('W')) amountCap = CHANNEL_CAPACITY_AMOUNT.W;
    else if (groups.includes('LM')) amountCap = CHANNEL_CAPACITY_AMOUNT.LM;
    else if (groups.includes('S')) amountCap = CHANNEL_CAPACITY_AMOUNT.S;

    const occupancy = amountCap > 0 ? `${((billAmount / amountCap) * 100).toFixed(2)}%` : '0%';
    const m = metrics[i];
    const uniqueCustomers = new Set(cluster.map((s) => s.customerCode)).size;
    const workingHours = m ? (m.durationSec / 3600).toFixed(2) : '0.00';

    return {
      Vehicle: label,
      Capacity: amountCap,
      '% Occupancy': occupancy,
      Distance: m ? m.deliveryDistKm.toFixed(2) : '0.00',
      No_of_Stores: uniqueCustomers,
      BillCount: cluster.length,
      BillAmount: Number(billAmount.toFixed(2)),
      WareDistance: m ? m.distKm.toFixed(2) : '0.00',
      'Return Leg (KM)': m ? m.returnDistKm.toFixed(2) : '0.00',
      'Working Hour': workingHours,
      Source: m?.source === 'osrm-local' ? 'Local OSRM' : 'Estimated',
    };
  });
  return XLSX.utils.json_to_sheet(rows);
}

function buildLeapSheet(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[],
  depot: BranchDepot
): Record<string, unknown>[] {
  const formattedDate = getYmdStamp();
  const leapRows: Record<string, unknown>[] = [];

  clusters.forEach((cluster, vIdx) => {
    const vName = vehicleConfigs[vIdx]?.name || `V${vIdx + 1}`;
    const m = metrics[vIdx];
    const distNum = Math.round(m?.distKm ?? 0);
    const timeMinutes = Math.round((m?.durationSec ?? 0) / 60);

    cluster.forEach((store, sIdx) => {
      const branchCode =
        depot.code || resolveBranchCode(depot.name, store.customerCode) || '';
      leapRows.push({
        Scheduled_Delivery_Date: formattedDate,
        Branch_Code: branchCode,
        Vehicle_Schedule: vName,
        Van_Code: vName,
        Customer_Code: store.customerCode,
        Sequence_Number: sIdx + 1,
        StoreLevel_Service: 90,
        Van_Distance: distNum,
        Van_Time: timeMinutes,
      });
    });
  });

  // Deduplicate by (Van_Code + Customer_Code), keeping first visit, and re-number sequence
  const seen = new Set<string>();
  const deduped: Record<string, unknown>[] = [];
  for (const row of leapRows) {
    const key = `${row.Van_Code}||${row.Customer_Code}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduped.push(row);
    }
  }
  const seqCounters: Record<string, number> = {};
  for (const row of deduped) {
    const vc = String(row.Van_Code || '');
    seqCounters[vc] = (seqCounters[vc] ?? 0) + 1;
    row.Sequence_Number = seqCounters[vc];
  }
  return deduped;
}

export function exportResultsExcel(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[]
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildResultsSheet(clusters, vehicleConfigs, metrics), 'Optimized Routes');
  downloadWorkbook(wb, `Network_Mapping_${getDateStamp()}.xlsx`);
}

export function exportSummaryExcel(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[]
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildSummarySheet(clusters, vehicleConfigs, metrics), 'Vehicle Summary');
  downloadWorkbook(wb, `Network_Mapping_Summary_${getDateStamp()}.xlsx`);
}

export function exportLeapExcel(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[],
  depot: BranchDepot
): void {
  const leapRows = buildLeapSheet(clusters, vehicleConfigs, metrics, depot);
  if (leapRows.length === 0) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leapRows), 'Sheet1');
  downloadWorkbook(wb, `Network_Mapping_LEAP_${getDateStamp()}.xlsx`);
}

export function isLeapFormat(columns: string[]): boolean {
  const norm = new Set(columns.map((c) => c.toLowerCase().replace(/[^a-z0-9]/g, '')));
  const hasCode = norm.has('code') || norm.has('customercode') || norm.has('retailercode');
  const hasInvoice = norm.has('invoiceno');
  const hasDse = norm.has('dsecode');
  const hasLat = norm.has('lat') || norm.has('latitude');
  const hasLng = norm.has('lng') || norm.has('lon') || norm.has('long') || norm.has('longitude');
  // Either it's a LEAP report with DSECODE+INVOICENO, or it has CODE+INVOICENO without GPS
  return (hasCode && hasInvoice && hasDse) || (hasCode && hasInvoice && !hasLat && !hasLng);
}

/**
 * Parses raw or enhanced LEAP rows and deduplicates to 1 row per INVOICENO
 * (preserving the first row's QTY, matching Enhanced_Leap_Report_24-Dec-2026.csv).
 */
export function parseAndDeduplicateLeap(rows: Record<string, unknown>[]): EnhancedLeapRow[] {
  const seenInvoices = new Set<string>();
  const result: EnhancedLeapRow[] = [];

  const pick = (row: Record<string, unknown>, keys: string[]): string => {
    for (const k of keys) {
      if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
        return String(row[k]).trim();
      }
    }
    const lowerMap = new Map<string, unknown>();
    for (const [rk, rv] of Object.entries(row)) {
      lowerMap.set(rk.toLowerCase().replace(/[^a-z0-9]/g, ''), rv);
    }
    for (const k of keys) {
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
      const val = lowerMap.get(norm);
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
    return '';
  };

  rows.forEach((row, idx) => {
    const code = pick(row, ['CODE', 'Customer Code', 'retailercode']);
    const name = pick(row, ['NAME', 'Customer Name', 'retailername']);
    const dseCode = pick(row, ['DSECODE', 'DSE_CODE', 'dse_code']);
    const invoiceNo = pick(row, ['INVOICENO', 'Invoice No', 'invoice_no']);
    const shipDate = pick(row, ['SHIPDATE', 'Invoice Date', 'DATE']);
    const amtStr = pick(row, ['INVOICEAMT', 'Net Amount', 'AMOUNT']);
    const type = pick(row, ['TYPE']) || 'DELIVERY';
    const qtyStr = pick(row, ['QTY']);
    const pcode = pick(row, ['PCODE']);
    const dseName = pick(row, ['DSE_NAME', 'DSENAME', 'dsename']);
    const channel = pick(row, ['CHANNEL', 'Category', 'channel']);
    const latStr = pick(row, ['LAT', 'LATITUDE', 'Latitude']);
    const lngStr = pick(row, ['LNG', 'LONG', 'LONGITUDE', 'Longitude']);

    if (!code && !name) return;

    const dedupeKey = invoiceNo ? invoiceNo.toUpperCase() : `ROW_${idx}_${code}`;
    if (seenInvoices.has(dedupeKey)) return;
    seenInvoices.add(dedupeKey);

    const invoiceAmt = Number(amtStr.replace(/,/g, '')) || 0;
    const qty = Number(qtyStr.replace(/,/g, '')) || 0;
    const latNum = latStr ? Number(latStr) : NaN;
    const lngNum = lngStr ? Number(lngStr) : NaN;
    const hasGps = Number.isFinite(latNum) && Number.isFinite(lngNum) && latNum !== 0 && lngNum !== 0;

    result.push({
      uid: `leap_${idx}_${code}_${invoiceNo}`,
      code,
      name,
      dseCode,
      invoiceNo,
      shipDate,
      invoiceAmt,
      type,
      qty,
      pcode,
      dseName,
      channel,
      lat: hasGps ? latNum : null,
      lng: hasGps ? lngNum : null,
      gpsSource: hasGps ? 'sheet' : 'missing',
    });
  });

  return result;
}

export function exportEnhancedLeapExcel(
  rows: EnhancedLeapRow[],
  format: 'xlsx' | 'csv' = 'xlsx'
): void {
  const sheetData = rows.map((r) => ({
    CODE: r.code,
    NAME: r.name,
    DSECODE: r.dseCode,
    INVOICENO: r.invoiceNo,
    SHIPDATE: r.shipDate,
    INVOICEAMT: Number(r.invoiceAmt.toFixed(6)),
    TYPE: r.type,
    QTY: r.qty,
    PCODE: r.pcode,
    DSE_NAME: r.dseName,
    CHANNEL: r.channel,
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sheetData);
  XLSX.utils.book_append_sheet(wb, ws, 'Enhanced_Leap_Report');
  const stamp = getDateStamp();
  if (format === 'csv') {
    XLSX.writeFile(wb, `Enhanced_Leap_Report_${stamp}.csv`, { bookType: 'csv' });
  } else {
    XLSX.writeFile(wb, `Enhanced_Leap_Report_${stamp}.xlsx`);
  }
}

export function enhancedRowsToStoreRecords(rows: EnhancedLeapRow[]): {
  stores: StoreRecord[];
  skippedNoGps: number;
} {
  const stores: StoreRecord[] = [];
  let skippedNoGps = 0;
  rows.forEach((r, idx) => {
    if (r.lat === null || r.lng === null || !Number.isFinite(r.lat) || !Number.isFinite(r.lng)) {
      skippedNoGps++;
      return;
    }
    stores.push({
      uid: r.uid || `store_${idx}_${r.code}`,
      customerCode: r.code,
      customerName: r.name,
      invoiceNo: r.invoiceNo,
      invoiceDate: r.shipDate,
      netAmount: r.invoiceAmt,
      lat: r.lat,
      lng: r.lng,
      category: r.channel || 'Other',
      channel: classifyChannel(r.channel),
      dseCode: r.dseCode,
      dseName: r.dseName,
      shipDate: r.shipDate,
      type: r.type,
      qty: r.qty,
      pcode: r.pcode,
      raw: r as unknown as Record<string, unknown>,
    });
  });
  return { stores, skippedNoGps };
}

export function exportCombinedExcel(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  metrics: VehicleMetrics[],
  depot: BranchDepot
): void {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, buildResultsSheet(clusters, vehicleConfigs, metrics), 'Optimized Routes');
  XLSX.utils.book_append_sheet(wb, buildSummarySheet(clusters, vehicleConfigs, metrics), 'Vehicle Summary');
  const leapRows = buildLeapSheet(clusters, vehicleConfigs, metrics, depot);
  if (leapRows.length > 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(leapRows), 'Sheet1');
  }
  downloadWorkbook(wb, `Network_Mapping_ALL_${getDateStamp()}.xlsx`);
}


export function exportHighValueStoresExcel(
  clusters: StoreRecord[][],
  vehicleConfigs: VehicleConfig[],
  customerTotals: Record<string, number>,
  flagThreshold: number
): boolean {
  const rows: Record<string, unknown>[] = [];
  clusters.forEach((cluster, vIdx) => {
    const vName = vehicleConfigs[vIdx]?.name ?? `V${vIdx + 1}`;
    cluster.forEach((s, sIdx) => {
      const custTotal = customerTotals[s.customerCode] ?? s.netAmount;
      if (custTotal > flagThreshold) {
        rows.push({
          Vehicle: vName,
          Sequence_No: sIdx + 1,
          Customer_Code: s.customerCode,
          Customer_Name: s.customerName,
          Invoice_No: s.invoiceNo,
          Invoice_Date: s.invoiceDate,
          Invoice_Amount: Number(s.netAmount.toFixed(2)),
          Customer_Total_Amount: Number(custTotal.toFixed(2)),
          Category: s.category,
          Channel: s.channel,
          DSE_Code: s.dseCode ?? '',
          DSE_Name: s.dseName ?? '',
          Latitude: s.lat,
          Longitude: s.lng,
        });
      }
    });
  });

  if (rows.length === 0) return false;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'High_Value_Stores');
  downloadWorkbook(wb, `High_Value_Stores_${getDateStamp()}.xlsx`);
  return true;
}
