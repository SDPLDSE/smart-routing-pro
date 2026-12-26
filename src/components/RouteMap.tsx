import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  GOOGLE_HYBRID_STYLE_SPEC,
  GOOGLE_ROAD_STYLE_SPEC,
  MAP_STYLES,
  SATELLITE_STYLE_SPEC,
} from '../constants';
import {
  BranchDepot,
  MapStyleKey,
  RouteGeometry,
  StoreRecord,
  VehicleConfig,
} from '../types';
import { getContrastColor } from '../utils/color';
import {
  applyOverlapJitter,
  buildCylinderPolygon,
  buildPathSampler,
  formatCurrencyINR,
  samplePointAtFraction,
} from '../utils/geo';

interface RouteMapProps {
  mapStyle: MapStyleKey;
  is3D: boolean;
  showExtrusions: boolean;
  showReturnLegs: boolean;
  animatePulses: boolean;
  depot: BranchDepot | null;
  clusters: StoreRecord[][];
  vehicleConfigs: VehicleConfig[];
  vehicleColors: string[];
  vehicleGeometries: RouteGeometry[];
  vehicleVisibility: boolean[];
  hoveredVehicleIdx: number | null;
  flagEnabled: boolean;
  flagThreshold: number;
  customerTotals: Record<string, number>;
  isDrawingLasso: boolean;
  isPickingDepot: boolean;
  selectedStoreUids: string[];
  onToggleSelectStore: (uid: string) => void;
  onLassoComplete: (polygonLngLat: [number, number][]) => void;
  onDepotPicked: (lat: number, lng: number) => void;
  onOpenTransferSingle: (vIdx: number, sIdx: number) => void;
  onDeleteStore: (vIdx: number, sIdx: number) => void;
  focusTarget: { lat: number; lng: number; ts: number } | null;
}

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

function getStyleDefinition(styleKey: MapStyleKey): any {
  if (styleKey === 'google-road') return GOOGLE_ROAD_STYLE_SPEC;
  if (styleKey === 'google-hybrid') return GOOGLE_HYBRID_STYLE_SPEC;
  if (styleKey === 'satellite') return SATELLITE_STYLE_SPEC;
  return MAP_STYLES[styleKey].styleUrl;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  mapStyle,
  is3D,
  showExtrusions,
  showReturnLegs,
  animatePulses,
  depot,
  clusters,
  vehicleConfigs,
  vehicleColors,
  vehicleGeometries,
  vehicleVisibility,
  hoveredVehicleIdx,
  flagEnabled,
  flagThreshold,
  customerTotals,
  isDrawingLasso,
  isPickingDepot,
  selectedStoreUids,
  onToggleSelectStore,
  onLassoComplete,
  onDepotPicked,
  onOpenTransferSingle,
  onDeleteStore,
  focusTarget,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [styleVersion, setStyleVersion] = useState(0);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const kmPillMarkersRef = useRef<maplibregl.Marker[]>([]);
  const lassoPointsRef = useRef<[number, number][]>([]);
  const [lassoCount, setLassoCount] = useState(0);
  const animFrameRef = useRef<number | null>(null);

  // Latest callbacks & style refs for map listeners
  const mapStyleRef = useRef(mapStyle);
  const prevStyleRef = useRef(mapStyle);
  const setupLayersRef = useRef<(() => void) | null>(null);
  const drawingRef = useRef(isDrawingLasso);
  const pickingDepotRef = useRef(isPickingDepot);
  const onToggleSelectRef = useRef(onToggleSelectStore);
  const onLassoCompleteRef = useRef(onLassoComplete);
  const onDepotPickedRef = useRef(onDepotPicked);
  mapStyleRef.current = mapStyle;
  drawingRef.current = isDrawingLasso;
  pickingDepotRef.current = isPickingDepot;
  onToggleSelectRef.current = onToggleSelectStore;
  onLassoCompleteRef.current = onLassoComplete;
  onDepotPickedRef.current = onDepotPicked;

  // 1. Initialize MapLibre GL JS Map
  useEffect(() => {
    if (!containerRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: getStyleDefinition(mapStyle),
      center: depot ? [depot.lng, depot.lat] : [77.084457, 8.373086],
      zoom: 11,
      pitch: is3D ? 50 : 0,
      bearing: is3D ? -12 : 0,
      antialias: true,
    });

    map.addControl(
      new maplibregl.NavigationControl({ visualizePitch: true }),
      'bottom-right'
    );

    const setupCustomLayers = () => {
      // Optional 3D building extrusion layer for OpenFreeMap vector styles
      const styleObj = map.getStyle();
      const sourceName = styleObj?.sources
        ? Object.keys(styleObj.sources).find(
            (s) => (styleObj.sources[s] as any)?.type === 'vector'
          )
        : undefined;
      if (sourceName && !map.getLayer('srp-3d-buildings')) {
        try {
          map.addLayer({
            id: 'srp-3d-buildings',
            source: sourceName,
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 14,
            paint: {
              'fill-extrusion-color':
                mapStyleRef.current === 'dark' ? '#1e293b' : '#cbd5e1',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.55,
            },
          });
        } catch {
          // Ignore styles without building source-layer
        }
      }

      // Route GeoJSON sources
      if (!map.getSource('routes-delivery')) {
        map.addSource('routes-delivery', { type: 'geojson', data: EMPTY_FC as any });
      }
      if (!map.getSource('routes-return')) {
        map.addSource('routes-return', { type: 'geojson', data: EMPTY_FC as any });
      }
      if (!map.getSource('extrusions-source')) {
        map.addSource('extrusions-source', { type: 'geojson', data: EMPTY_FC as any });
      }
      if (!map.getSource('pulse-source')) {
        map.addSource('pulse-source', { type: 'geojson', data: EMPTY_FC as any });
      }
      if (!map.getSource('lasso-source')) {
        map.addSource('lasso-source', { type: 'geojson', data: EMPTY_FC as any });
      }

      // 3D Extruded Value Pillars & Depot HQ Tower
      if (!map.getLayer('extrusions-layer')) {
        map.addLayer({
          id: 'extrusions-layer',
          type: 'fill-extrusion',
          source: 'extrusions-source',
          paint: {
            'fill-extrusion-color': ['get', 'color'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-base': 0,
            'fill-extrusion-opacity': 0.78,
          },
        });
      }

      // Return-to-BRN Leg (Dashed Round-Trip closure)
      if (!map.getLayer('routes-return-line')) {
        map.addLayer({
          id: 'routes-return-line',
          type: 'line',
          source: 'routes-return',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 2.5,
            'line-dasharray': [2.2, 2.2],
            'line-opacity': ['get', 'opacity'],
          },
        });
      }

      // Outer Neon Glow
      if (!map.getLayer('routes-glow')) {
        map.addLayer({
          id: 'routes-glow',
          type: 'line',
          source: 'routes-delivery',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 13,
            'line-blur': 8,
            'line-opacity': ['get', 'glowOpacity'],
          },
        });
      }

      // Casing
      if (!map.getLayer('routes-casing')) {
        map.addLayer({
          id: 'routes-casing',
          type: 'line',
          source: 'routes-delivery',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#020617',
            'line-width': 6.5,
            'line-opacity': ['get', 'opacity'],
          },
        });
      }

      // Core Route Path
      if (!map.getLayer('routes-core')) {
        map.addLayer({
          id: 'routes-core',
          type: 'line',
          source: 'routes-delivery',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': ['get', 'color'],
            'line-width': 4,
            'line-opacity': ['get', 'opacity'],
          },
        });
      }

      // Animated Glowing Vehicle Pulse Dots (60fps)
      if (!map.getLayer('pulse-halo')) {
        map.addLayer({
          id: 'pulse-halo',
          type: 'circle',
          source: 'pulse-source',
          paint: {
            'circle-radius': 10,
            'circle-color': ['get', 'color'],
            'circle-opacity': 0.35,
            'circle-blur': 0.7,
          },
        });
      }
      if (!map.getLayer('pulse-core')) {
        map.addLayer({
          id: 'pulse-core',
          type: 'circle',
          source: 'pulse-source',
          paint: {
            'circle-radius': 4.5,
            'circle-color': '#ffffff',
            'circle-stroke-width': 2.2,
            'circle-stroke-color': ['get', 'color'],
          },
        });
      }

      // Polygon Lasso Layer
      if (!map.getLayer('lasso-fill')) {
        map.addLayer({
          id: 'lasso-fill',
          type: 'fill',
          source: 'lasso-source',
          filter: ['==', '$type', 'Polygon'],
          paint: {
            'fill-color': '#f59e0b',
            'fill-opacity': 0.22,
          },
        });
      }
      if (!map.getLayer('lasso-line')) {
        map.addLayer({
          id: 'lasso-line',
          type: 'line',
          source: 'lasso-source',
          filter: ['in', '$type', 'LineString', 'Polygon'],
          paint: {
            'line-color': '#fbbf24',
            'line-width': 2.5,
            'line-dasharray': [2, 1.5],
          },
        });
      }
      if (!map.getLayer('lasso-points')) {
        map.addLayer({
          id: 'lasso-points',
          type: 'circle',
          source: 'lasso-source',
          filter: ['==', '$type', 'Point'],
          paint: {
            'circle-radius': 5,
            'circle-color': '#fbbf24',
            'circle-stroke-width': 1.5,
            'circle-stroke-color': '#0f172a',
          },
        });
      }

      setStyleVersion((v) => v + 1);
    };
    setupLayersRef.current = setupCustomLayers;

    map.on('style.load', setupCustomLayers);
    map.on('load', setupCustomLayers);
    map.on('styledata', () => {
      if (!map.getSource('routes-delivery') && map.getStyle()) {
        try {
          setupCustomLayers();
        } catch {
          // Wait for style.load
        }
      }
    });
    if (map.isStyleLoaded()) {
      setupCustomLayers();
    }

    // Click handler for Lasso Drawing & Depot Pinning
    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      if (pickingDepotRef.current) {
        onDepotPickedRef.current(e.lngLat.lat, e.lngLat.lng);
        return;
      }
      if (drawingRef.current) {
        lassoPointsRef.current = [...lassoPointsRef.current, [e.lngLat.lng, e.lngLat.lat]];
        setLassoCount(lassoPointsRef.current.length);
        updateLassoGeoJson(map, lassoPointsRef.current);
      }
    };

    const handleDblClick = (e: maplibregl.MapMouseEvent) => {
      if (drawingRef.current && lassoPointsRef.current.length >= 3) {
        e.preventDefault();
        const poly = [...lassoPointsRef.current];
        lassoPointsRef.current = [];
        setLassoCount(0);
        updateLassoGeoJson(map, []);
        onLassoCompleteRef.current(poly);
      }
    };

    map.on('click', handleMapClick);
    map.on('dblclick', handleDblClick);

    mapRef.current = map;

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      markersRef.current.forEach((m) => m.remove());
      kmPillMarkersRef.current.forEach((m) => m.remove());
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Style Switcher (skip initial mount since Map constructor already sets initial style)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (prevStyleRef.current === mapStyle) return;
    prevStyleRef.current = mapStyle;
    map.setStyle(getStyleDefinition(mapStyle), { diff: false });
    map.once('idle', () => {
      if (!map.getSource('routes-delivery')) {
        setupLayersRef.current?.();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapStyle]);

  // 3. 3D Pitch / Bearing toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({
      pitch: is3D ? 52 : 0,
      bearing: is3D ? -14 : 0,
      duration: 650,
    });
  }, [is3D]);

  // 4. Cursor & clear lasso when deactivated
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = isDrawingLasso || isPickingDepot ? 'crosshair' : '';
    if (!isDrawingLasso && lassoPointsRef.current.length > 0) {
      lassoPointsRef.current = [];
      setLassoCount(0);
      updateLassoGeoJson(map, []);
    }
  }, [isDrawingLasso, isPickingDepot]);

  // 5. Fly to focused store
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusTarget) return;
    map.flyTo({
      center: [focusTarget.lng, focusTarget.lat],
      zoom: Math.max(map.getZoom(), 15),
      pitch: is3D ? 55 : 0,
      duration: 900,
    });
  }, [focusTarget, is3D]);

  // 6. Fit bounds when depot or clusters initially change
  const prevClusterCountRef = useRef(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const totalStores = clusters.reduce((s, c) => s + c.length, 0);
    if (totalStores > 0 && prevClusterCountRef.current === 0) {
      const bounds = new maplibregl.LngLatBounds();
      if (depot) bounds.extend([depot.lng, depot.lat]);
      clusters.flat().forEach((s) => bounds.extend([s.lng, s.lat]));
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: 70, left: 320, right: 450 },
        maxZoom: 15,
        duration: 800,
      });
    } else if (totalStores === 0 && depot) {
      map.flyTo({ center: [depot.lng, depot.lat], zoom: 12, duration: 700 });
    }
    prevClusterCountRef.current = totalStores;
  }, [clusters, depot]);

  // 7. Render GPU Route Lines, 3D Extrusions, Segment KM Pills & Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!map.getSource('routes-delivery') && map.getStyle()) {
      try {
        setupLayersRef.current?.();
      } catch {
        // Style not ready yet; style.load/load will trigger styleVersion bump
      }
    }

    const delivFeatures: any[] = [];
    const retFeatures: any[] = [];
    const extrudeFeatures: any[] = [];

    // Add 3D Depot HQ Tower
    if (depot && showExtrusions) {
      extrudeFeatures.push({
        type: 'Feature',
        properties: { color: '#0ea5e9', height: 220 },
        geometry: {
          type: 'Polygon',
          coordinates: buildCylinderPolygon(depot.lat, depot.lng, 48, 8),
        },
      });
    }

    clusters.forEach((cluster, vIdx) => {
      const isVis = vehicleVisibility[vIdx] ?? true;
      if (!isVis || cluster.length === 0) return;
      const color = vehicleColors[vIdx] ?? '#38bdf8';
      const geo = vehicleGeometries[vIdx];
      const isDim = hoveredVehicleIdx !== null && hoveredVehicleIdx !== vIdx;
      const isFocused = hoveredVehicleIdx === vIdx;
      const opacity = isDim ? 0.14 : isFocused ? 1 : 0.88;
      const glowOpacity = isDim ? 0.04 : isFocused ? 0.65 : 0.34;

      if (geo && geo.deliveryCoords.length >= 2) {
        delivFeatures.push({
          type: 'Feature',
          properties: { color, opacity, glowOpacity, vIdx },
          geometry: { type: 'LineString', coordinates: geo.deliveryCoords },
        });
      }
      if (showReturnLegs && geo && geo.returnCoords.length >= 2) {
        retFeatures.push({
          type: 'Feature',
          properties: { color, opacity: isDim ? 0.08 : 0.68, vIdx },
          geometry: { type: 'LineString', coordinates: geo.returnCoords },
        });
      }

      if (flagEnabled && showExtrusions) {
        const seenCust = new Set<string>();
        cluster.forEach((s) => {
          const totalAmt = customerTotals[s.customerCode] ?? s.netAmount;
          if (totalAmt > flagThreshold && !seenCust.has(s.customerCode)) {
            seenCust.add(s.customerCode);
            const h = Math.min(340, Math.max(45, (totalAmt / Math.max(1, flagThreshold)) * 65));
            extrudeFeatures.push({
              type: 'Feature',
              properties: { color, height: h },
              geometry: {
                type: 'Polygon',
                coordinates: buildCylinderPolygon(s.lat, s.lng, 34, 10),
              },
            });
          }
        });
      }
    });

    (map.getSource('routes-delivery') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: delivFeatures,
    } as any);
    (map.getSource('routes-return') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: retFeatures,
    } as any);
    (map.getSource('extrusions-source') as maplibregl.GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: extrudeFeatures,
    } as any);

    // Rebuild markers cleanly
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    if (depot) {
      const depotEl = document.createElement('div');
      depotEl.className = 'srp-depot-marker';
      depotEl.innerHTML = `<div class="srp-depot-ring"></div><div class="srp-depot-core">BRN</div>`;
      const dPopup = new maplibregl.Popup({ offset: 20 }).setHTML(
        `<div class="popup-title">Depot: ${depot.name}</div>
         <div class="popup-kv">Code: ${depot.code || 'N/A'}</div>
         <div class="popup-kv mono">${depot.lat.toFixed(6)}, ${depot.lng.toFixed(6)}</div>`
      );
      const dm = new maplibregl.Marker({ element: depotEl, anchor: 'center' })
        .setLngLat([depot.lng, depot.lat])
        .setPopup(dPopup)
        .addTo(map);
      markersRef.current.push(dm);
    }

    const jitterRegistry = new Map<string, number>();
    const selectedSet = new Set(selectedStoreUids);

    clusters.forEach((cluster, vIdx) => {
      const isVis = vehicleVisibility[vIdx] ?? true;
      if (!isVis) return;
      const color = vehicleColors[vIdx] ?? '#38bdf8';
      const contrast = getContrastColor(color);
      const vName = vehicleConfigs[vIdx]?.name ?? `V${vIdx + 1}`;
      const isDim = hoveredVehicleIdx !== null && hoveredVehicleIdx !== vIdx;

      cluster.forEach((store, sIdx) => {
        const custTotal = customerTotals[store.customerCode] ?? store.netAmount;
        const isHv = flagEnabled && custTotal > flagThreshold;
        if (flagEnabled && !isHv) return;

        const [jLat, jLng] = applyOverlapJitter(store.lat, store.lng, jitterRegistry);
        const seq = sIdx + 1;

        const el = document.createElement('div');
        el.style.opacity = isDim ? '0.2' : '1';
        const isSelected = selectedSet.has(store.uid);
        if (isHv) {
          el.className = 'srp-flag-wrap';
          el.innerHTML = `
            <div class="srp-flag-pole">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" style="display:block">
                <rect x="2" y="2" width="2.4" height="21" fill="#0f172a" rx="1"/>
                <circle cx="3.2" cy="2" r="2" fill="#f59e0b" stroke="#0f172a" stroke-width="1"/>
                <path d="M4.4 3 C 8 1.5, 11 5, 15 3 C 18 1.5, 20 4, 22 3 L 22 13 C 19 14, 16 11.5, 13 13 C 9.5 14.5, 7 11.5, 4.4 13 Z"
                      fill="${color}" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>
              </svg>
            </div>
            <div class="srp-stop-marker srp-hv-dot ${isSelected ? 'srp-stop-selected' : ''}" style="background:${color}; color:${contrast};">${seq}</div>
          `;
        } else {
          el.className = `srp-stop-marker ${isSelected ? 'srp-stop-selected' : ''}`;
          el.style.background = color;
          el.style.color = contrast;
          el.textContent = String(seq);
        }

        // Ctrl+Click (or Cmd+Click) toggles multi-store selection without opening popup
        el.addEventListener(
          'click',
          (ev) => {
            if (ev.ctrlKey || ev.metaKey) {
              ev.stopPropagation();
              ev.preventDefault();
              onToggleSelectRef.current(store.uid);
            }
          },
          { capture: true }
        );

        const popupNode = document.createElement('div');
        popupNode.innerHTML = `
          <div class="popup-title">#${seq} · ${escapeHtml(store.customerName)}</div>
          <div class="popup-kv"><strong>Vehicle:</strong> ${escapeHtml(vName)}</div>
          <div class="popup-kv"><strong>Code:</strong> ${escapeHtml(store.customerCode)}</div>
          <div class="popup-kv"><strong>Invoice:</strong> ${escapeHtml(store.invoiceNo || 'N/A')}</div>
          <div class="popup-kv"><strong>Amount:</strong> ₹${formatCurrencyINR(store.netAmount)}</div>
          <div class="popup-kv"><strong>Category:</strong> ${escapeHtml(store.category)} (${store.channel})</div>
          ${
            isHv
              ? `<div class="popup-hv">🚩 High-Value Customer · Sum: ₹${formatCurrencyINR(custTotal)}</div>`
              : custTotal > store.netAmount
              ? `<div class="popup-kv"><strong>Customer Total:</strong> ₹${formatCurrencyINR(custTotal)}</div>`
              : ''
          }
        `;
        const actions = document.createElement('div');
        actions.className = 'popup-actions';

        const transferBtn = document.createElement('button');
        transferBtn.className = 'btn btn-sm btn-primary';
        transferBtn.textContent = '🔄 Change Vehicle';
        transferBtn.onclick = () => onOpenTransferSingle(vIdx, sIdx);

        const gmapsLink = document.createElement('a');
        gmapsLink.href = `https://www.google.com/maps/dir/?api=1&destination=${store.lat},${store.lng}&travelmode=driving`;
        gmapsLink.target = '_blank';
        gmapsLink.rel = 'noreferrer';
        gmapsLink.className = 'btn btn-sm btn-ghost';
        gmapsLink.style.textDecoration = 'none';
        gmapsLink.textContent = '🧭 Open in Google Maps';

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'btn btn-sm btn-rose';
        deleteBtn.textContent = '✕ Delete Store';
        deleteBtn.onclick = () => onDeleteStore(vIdx, sIdx);

        actions.appendChild(transferBtn);
        actions.appendChild(gmapsLink);
        actions.appendChild(deleteBtn);
        popupNode.appendChild(actions);

        const popup = new maplibregl.Popup({ offset: isHv ? 26 : 14 }).setDOMContent(popupNode);

        const marker = new maplibregl.Marker({
          element: el,
          anchor: 'center',
        })
          .setLngLat([jLng, jLat])
          .setPopup(popup)
          .addTo(map);
        markersRef.current.push(marker);
      });
    });

    // Show per-segment KM Pills when a specific vehicle is hovered/focused
    kmPillMarkersRef.current.forEach((m) => m.remove());
    kmPillMarkersRef.current = [];
    if (hoveredVehicleIdx !== null) {
      const geo = vehicleGeometries[hoveredVehicleIdx];
      const color = vehicleColors[hoveredVehicleIdx] ?? '#38bdf8';
      if (geo) {
        geo.segments.forEach((seg) => {
          if (seg.distanceM < 120) return;
          if (seg.isReturnLeg && !showReturnLegs) return;
          const pill = document.createElement('div');
          pill.className = 'srp-km-pill';
          pill.style.color = color;
          pill.textContent = `${(seg.distanceM / 1000).toFixed(1)} km${
            seg.isReturnLeg ? ' ↩' : ''
          }`;
          const m = new maplibregl.Marker({ element: pill, anchor: 'center' })
            .setLngLat([seg.midLng, seg.midLat])
            .addTo(map);
          kmPillMarkersRef.current.push(m);
        });
      }
    }
  }, [
    styleVersion,
    depot,
    clusters,
    vehicleConfigs,
    vehicleColors,
    vehicleGeometries,
    vehicleVisibility,
    hoveredVehicleIdx,
    flagEnabled,
    flagThreshold,
    customerTotals,
    showExtrusions,
    showReturnLegs,
    selectedStoreUids,
    onOpenTransferSingle,
    onDeleteStore,
  ]);

  // 8. 60fps Animated Vehicle Pulse Beacons traveling along exact road geometries
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    const samplers = clusters
      .map((c, idx) => {
        if (!(vehicleVisibility[idx] ?? true) || c.length === 0) return null;
        const geo = vehicleGeometries[idx];
        if (!geo) return null;
        const loopCoords = showReturnLegs
          ? [...geo.deliveryCoords, ...geo.returnCoords.slice(1)]
          : geo.deliveryCoords;
        if (loopCoords.length < 2) return null;
        return {
          idx,
          color: vehicleColors[idx] ?? '#38bdf8',
          sampler: buildPathSampler(loopCoords),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const pulseSrc = map.getSource('pulse-source') as maplibregl.GeoJSONSource | undefined;
    if (!animatePulses || samplers.length === 0 || !pulseSrc) {
      pulseSrc?.setData(EMPTY_FC as any);
      return;
    }

    const startTime = performance.now();
    const tick = (now: number) => {
      const elapsedSec = (now - startTime) / 1000;
      const features = samplers.map((s) => {
        const speed = 1 / Math.max(8, Math.min(28, s.sampler.totalDist / 1200));
        const frac = (elapsedSec * speed + s.idx * 0.17) % 1;
        const pt = samplePointAtFraction(s.sampler, frac);
        return {
          type: 'Feature',
          properties: { color: s.color },
          geometry: { type: 'Point', coordinates: pt.coord },
        };
      });
      (map.getSource('pulse-source') as maplibregl.GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features,
      } as any);
      animFrameRef.current = requestAnimationFrame(tick);
    };
    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [animatePulses, clusters, vehicleGeometries, vehicleVisibility, vehicleColors, showReturnLegs, styleVersion]);

  const finishLassoClick = () => {
    const map = mapRef.current;
    if (lassoPointsRef.current.length < 3 || !map) return;
    const poly = [...lassoPointsRef.current];
    lassoPointsRef.current = [];
    setLassoCount(0);
    updateLassoGeoJson(map, []);
    onLassoComplete(poly);
  };

  return (
    <>
      <div ref={containerRef} className="map-viewport" />

      {isPickingDepot && (
        <div className="lasso-banner" style={{ background: 'rgba(12, 74, 110, 0.94)', borderColor: '#38bdf8', color: '#e0f2fe' }}>
          Click anywhere on the map to pin the Branch (BRN) depot location
        </div>
      )}

      {isDrawingLasso && (
        <div className="lasso-banner">
          <span>Click map to draw Lasso ({lassoCount} pts) · Double-click or finish</span>
          {lassoCount >= 3 && (
            <button
              className="btn btn-sm btn-emerald"
              style={{ padding: '4px 9px', borderRadius: 999 }}
              onClick={finishLassoClick}
            >
              Finish Selection
            </button>
          )}
        </div>
      )}
    </>
  );
};

function updateLassoGeoJson(map: maplibregl.Map, pts: [number, number][]) {
  const src = map.getSource('lasso-source') as maplibregl.GeoJSONSource | undefined;
  if (!src) return;
  const features: any[] = pts.map((p) => ({
    type: 'Feature',
    properties: {},
    geometry: { type: 'Point', coordinates: p },
  }));
  if (pts.length >= 2) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: pts },
    });
  }
  if (pts.length >= 3) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: [[...pts, pts[0]]] },
    });
  }
  src.setData({ type: 'FeatureCollection', features } as any);
}

function escapeHtml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}