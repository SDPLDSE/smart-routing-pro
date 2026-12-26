import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ListChecks,
  LocateFixed,
  Navigation,
  Play,
  RotateCcw,
  Square,
} from 'lucide-react';
import { DEFAULT_OSRM_SETTINGS, MAP_STYLES } from '../constants';
import { loadDriverRouteFromNeon, updateDriverVisitedInNeon } from '../services/neon';
import { fetchLocalPointToPoint, fetchLocalRoundTripRoute } from '../services/osrm';
import { SharedDriverPayload } from '../types';
import { formatCurrencyINR, haversineMeters } from '../utils/geo';
import { decodeDriverToken } from '../utils/share';

const GREEN_UNVISITED = '#16a34a';
const RED_VISITED = '#dc2626';

export const DriverView: React.FC = () => {
  const [routeId, setRouteId] = useState<string | null>(null);
  const [payload, setPayload] = useState<SharedDriverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [visitedSet, setVisitedSet] = useState<Set<number>>(new Set());
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const [showList, setShowList] = useState(false);

  const [tracking, setTracking] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [distLabel, setDistLabel] = useState('--- KM');
  const [etaLabel, setEtaLabel] = useState('--- MIN');
  const [gpsMsg, setGpsMsg] = useState('Tap Start GPS for live location');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const storeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const watchIdRef = useRef<number | null>(null);
  const lastPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const lastFetchRef = useRef<number>(0);
  const autoFollowRef = useRef<boolean>(true);

  useEffect(() => {
    autoFollowRef.current = autoFollow;
  }, [autoFollow]);

  // Load route from Neon (?id=...) or legacy hash token (?data=...)
  useEffect(() => {
    const hash = window.location.hash || '';
    const qMark = hash.indexOf('?');
    const params = new URLSearchParams(qMark !== -1 ? hash.slice(qMark + 1) : '');
    const idParam = params.get('id');
    const dataParam = params.get('data');

    if (idParam) {
      setRouteId(idParam);
      loadDriverRouteFromNeon(idParam)
        .then((res) => {
          if (res) {
            setPayload(res.payload);
            let initialVisited = res.visitedIndices;
            try {
              const localRaw = localStorage.getItem(`srp_visited_${idParam}`);
              if (localRaw) {
                const parsed = JSON.parse(localRaw);
                if (Array.isArray(parsed) && parsed.length > initialVisited.length) {
                  initialVisited = parsed;
                }
              }
            } catch {
              // ignore localStorage errors
            }
            const nextSet = new Set<number>(initialVisited);
            setVisitedSet(nextSet);
            const firstUnvisited = res.payload.stores.findIndex((_, idx) => !nextSet.has(idx));
            setSelectedIdx(firstUnvisited !== -1 ? firstUnvisited : 0);
          }
          setLoading(false);
        })
        .catch(() => setLoading(false));
      return;
    }

    if (dataParam) {
      decodeDriverToken(dataParam).then((decoded) => {
        setPayload(decoded);
        if (decoded) {
          try {
            const localRaw = localStorage.getItem(`srp_visited_tok_${decoded.vehicleName}`);
            if (localRaw) {
              const parsed = JSON.parse(localRaw);
              if (Array.isArray(parsed)) setVisitedSet(new Set(parsed));
            }
          } catch {
            // ignore
          }
        }
        setLoading(false);
      });
      return;
    }

    setLoading(false);
  }, []);

  // Init MapLibre (Positron Light for clean Google My Maps mobile readability)
  useEffect(() => {
    if (!payload || !mapContainerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLES.positron.styleUrl!,
      center: [payload.depot.lng, payload.depot.lat],
      zoom: 13,
      pitch: 0,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    map.on('style.load', async () => {
      map.addSource('full-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] } as any,
      });
      map.addLayer({
        id: 'full-route-line',
        type: 'line',
        source: 'full-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#2563eb',
          'line-width': 4,
          'line-opacity': 0.72,
        },
      });

      map.addSource('driver-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] } as any,
      });
      map.addLayer({
        id: 'driver-route-line',
        type: 'line',
        source: 'driver-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#0284c7',
          'line-width': 5,
          'line-dasharray': [2, 1.5],
        },
      });

      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([payload.depot.lng, payload.depot.lat]);
      payload.stores.forEach((s) => bounds.extend([s.lng, s.lat]));
      map.fitBounds(bounds, { padding: 55, maxZoom: 15 });

      // Draw full loop polyline like Google My Maps
      try {
        const geo = await fetchLocalRoundTripRoute(
          payload.depot,
          payload.stores.map((s) => ({ lat: s.lat, lng: s.lng, customerName: s.n })),
          {
            ...DEFAULT_OSRM_SETTINGS,
            url: payload.osrmUrl || DEFAULT_OSRM_SETTINGS.url,
          }
        );
        const src = map.getSource('full-route') as maplibregl.GeoJSONSource | undefined;
        src?.setData({
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: [...geo.deliveryCoords, ...geo.returnCoords] },
            },
          ],
        } as any);
      } catch {
        // Fallback straight-line loop if OSRM unreachable
        const coords: [number, number][] = [
          [payload.depot.lng, payload.depot.lat],
          ...payload.stores.map((s) => [s.lng, s.lat] as [number, number]),
          [payload.depot.lng, payload.depot.lat],
        ];
        const src = map.getSource('full-route') as maplibregl.GeoJSONSource | undefined;
        src?.setData({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }],
        } as any);
      }
    });

    mapRef.current = map;

    return () => {
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      storeMarkersRef.current.forEach((m) => m.remove());
      userMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [payload]);

  // Refresh markers whenever visitedSet or selectedIdx changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !payload) return;

    storeMarkersRef.current.forEach((m) => m.remove());
    storeMarkersRef.current = [];

    // Depot marker
    const dEl = document.createElement('div');
    dEl.className = 'srp-depot-marker';
    dEl.innerHTML = `<div class="srp-depot-core">BRN</div>`;
    storeMarkersRef.current.push(
      new maplibregl.Marker({ element: dEl })
        .setLngLat([payload.depot.lng, payload.depot.lat])
        .addTo(map)
    );

    payload.stores.forEach((s, idx) => {
      const isVisited = visitedSet.has(idx);
      const isSelected = idx === selectedIdx;
      const el = document.createElement('div');
      el.className = 'srp-stop-marker';
      const bg = isVisited ? RED_VISITED : GREEN_UNVISITED;
      el.style.background = bg;
      el.style.color = '#ffffff';
      el.style.width = isSelected ? '30px' : '24px';
      el.style.height = isSelected ? '30px' : '24px';
      el.style.fontSize = isSelected ? '12px' : '10.5px';
      el.style.border = isSelected ? '3px solid #0f172a' : '2px solid #ffffff';
      el.style.boxShadow = isSelected
        ? '0 0 0 3px rgba(37, 99, 235, 0.55), 0 4px 10px rgba(0,0,0,0.35)'
        : '0 2px 6px rgba(0,0,0,0.35)';
      el.style.cursor = 'pointer';
      el.textContent = String(idx + 1);

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        setSelectedIdx(idx);
        map.easeTo({ center: [s.lng, s.lat], duration: 350 });
        if (lastPosRef.current) {
          drawRouteToTarget(lastPosRef.current.lat, lastPosRef.current.lng, idx);
        }
      });

      const m = new maplibregl.Marker({ element: el })
        .setLngLat([s.lng, s.lat])
        .addTo(map);
      storeMarkersRef.current.push(m);
    });
  }, [payload, visitedSet, selectedIdx]);

  const persistVisited = (nextSet: Set<number>) => {
    const arr = Array.from(nextSet).sort((a, b) => a - b);
    try {
      if (routeId) {
        localStorage.setItem(`srp_visited_${routeId}`, JSON.stringify(arr));
      } else if (payload) {
        localStorage.setItem(`srp_visited_tok_${payload.vehicleName}`, JSON.stringify(arr));
      }
    } catch {
      // ignore
    }
    if (routeId) {
      updateDriverVisitedInNeon(routeId, arr).catch(() => {
        // silent offline fallback; localStorage keeps it
      });
    }
  };

  const toggleVisited = (idx: number) => {
    const next = new Set(visitedSet);
    const markingVisited = !next.has(idx);
    if (markingVisited) {
      next.add(idx);
    } else {
      next.delete(idx);
    }
    setVisitedSet(next);
    persistVisited(next);

    // If marking visited, auto-advance selection to next unvisited store
    if (markingVisited && payload) {
      const nextUnvisited = payload.stores.findIndex((_, i) => i > idx && !next.has(i));
      const fallbackUnvisited =
        nextUnvisited !== -1 ? nextUnvisited : payload.stores.findIndex((_, i) => !next.has(i));
      if (fallbackUnvisited !== -1) {
        setSelectedIdx(fallbackUnvisited);
        if (lastPosRef.current) {
          setTimeout(() => {
            drawRouteToTarget(lastPosRef.current!.lat, lastPosRef.current!.lng, fallbackUnvisited);
          }, 80);
        }
      }
    }
  };

  const drawRouteToTarget = async (fromLat: number, fromLng: number, targetIndex = selectedIdx) => {
    if (!payload || !mapRef.current) return;
    const target = payload.stores[targetIndex] ?? payload.depot;

    const res = await fetchLocalPointToPoint(
      { lat: fromLat, lng: fromLng },
      { lat: target.lat, lng: target.lng },
      {
        ...DEFAULT_OSRM_SETTINGS,
        url: payload.osrmUrl || DEFAULT_OSRM_SETTINGS.url,
      }
    );
    setDistLabel(`${(res.distanceM / 1000).toFixed(2)} KM`);
    setEtaLabel(`${Math.max(1, Math.round(res.durationSec / 60))} MIN`);
    const src = mapRef.current.getSource('driver-route') as maplibregl.GeoJSONSource | undefined;
    src?.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: { type: 'LineString', coordinates: res.coords },
        },
      ],
    } as any);
  };

  const toggleTracking = () => {
    if (tracking) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setTracking(false);
      setGpsMsg('GPS tracking paused');
      return;
    }

    if (!navigator.geolocation) {
      setGpsMsg('Geolocation not supported on this device');
      return;
    }
    setTracking(true);
    setGpsMsg('Acquiring live GPS...');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGpsMsg('Live GPS Active');

        if (lastPosRef.current) {
          const dt = (pos.timestamp - lastPosRef.current.ts) / 1000;
          if (dt > 0.5) {
            const dm = haversineMeters(lastPosRef.current.lat, lastPosRef.current.lng, lat, lng);
            setSpeedKmh(Number(((dm / dt) * 3.6).toFixed(1)));
          }
        }
        lastPosRef.current = { lat, lng, ts: pos.timestamp };

        const map = mapRef.current;
        if (map) {
          if (!userMarkerRef.current) {
            const dot = document.createElement('div');
            dot.className = 'driver-user-dot';
            userMarkerRef.current = new maplibregl.Marker({ element: dot })
              .setLngLat([lng, lat])
              .addTo(map);
          } else {
            userMarkerRef.current.setLngLat([lng, lat]);
          }
          if (autoFollowRef.current) {
            map.panTo([lng, lat]);
          }
        }

        const now = Date.now();
        if (now - lastFetchRef.current > 4000) {
          lastFetchRef.current = now;
          drawRouteToTarget(lat, lng);
        }
      },
      (err) => setGpsMsg(`GPS error: ${err.message}`),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  if (loading) {
    return (
      <div className="loading-overlay">
        <div className="spinner" />
        <div style={{ fontSize: 13, color: '#cbd5e1' }}>Loading driver route...</div>
      </div>
    );
  }

  if (!payload) {
    return (
      <div className="loading-overlay" style={{ textAlign: 'center', padding: 24 }}>
        <h2 style={{ fontSize: 18 }}>No Driver Route Found</h2>
        <p style={{ fontSize: 13, color: '#94a3b8', maxWidth: 360 }}>
          Open this view using the QR code or <strong>Go</strong> button inside Smart Routing Pro.
        </p>
        <button
          className="btn btn-primary"
          onClick={() => {
            window.location.hash = '#/';
          }}
        >
          <ArrowLeft size={14} /> Return to Optimizer
        </button>
      </div>
    );
  }

  const totalStops = payload.stores.length;
  const visitedCount = visitedSet.size;
  const target = payload.stores[selectedIdx] ?? null;
  const isTargetVisited = visitedSet.has(selectedIdx);
  const gmapsUrl = target
    ? `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${payload.depot.lat},${payload.depot.lng}&travelmode=driving`;

  return (
    <div className="driver-shell" style={{ background: '#f8fafc' }}>
      <div ref={mapContainerRef} className="map-viewport" />

      {/* Top Mobile Bar */}
      <div className="driver-top-pill" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button
          className="chip-btn"
          style={{
            background: '#ffffff',
            color: '#0f172a',
            border: '1px solid #cbd5e1',
            boxShadow: '0 2px 8px rgba(15,23,42,0.12)',
          }}
          onClick={() => {
            window.location.hash = '#/';
          }}
        >
          <ArrowLeft size={13} /> Back
        </button>

        <div
          className="osrm-pill"
          style={{
            background: '#ffffff',
            color: '#0f172a',
            border: '1px solid #cbd5e1',
            boxShadow: '0 2px 8px rgba(15,23,42,0.12)',
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: GREEN_UNVISITED,
              display: 'inline-block',
            }}
          />
          <span style={{ fontWeight: 700 }}>{totalStops - visitedCount} Left</span>
          <span style={{ opacity: 0.4 }}>|</span>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: RED_VISITED,
              display: 'inline-block',
            }}
          />
          <span style={{ fontWeight: 700 }}>{visitedCount} Visited</span>
        </div>

        <button
          className="chip-btn"
          style={{
            background: showList ? '#2563eb' : '#ffffff',
            color: showList ? '#ffffff' : '#0f172a',
            border: '1px solid #cbd5e1',
            boxShadow: '0 2px 8px rgba(15,23,42,0.12)',
          }}
          onClick={() => setShowList((v) => !v)}
        >
          <ListChecks size={13} /> Stops {showList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
      </div>

      {/* Collapsible Mobile Stop List */}
      {showList && (
        <div
          style={{
            position: 'absolute',
            top: 56,
            left: 12,
            right: 12,
            maxHeight: '45vh',
            overflowY: 'auto',
            background: 'rgba(255, 255, 255, 0.97)',
            border: '1px solid #cbd5e1',
            borderRadius: 12,
            boxShadow: '0 10px 25px rgba(15,23,42,0.2)',
            zIndex: 35,
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {payload.stores.map((s, idx) => {
            const vis = visitedSet.has(idx);
            const sel = idx === selectedIdx;
            return (
              <div
                key={`${s.i}_${idx}`}
                onClick={() => {
                  setSelectedIdx(idx);
                  setShowList(false);
                  mapRef.current?.easeTo({ center: [s.lng, s.lat], zoom: 15, duration: 350 });
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 10px',
                  borderRadius: 9,
                  background: sel ? '#eff6ff' : '#f8fafc',
                  border: sel ? '1.5px solid #2563eb' : '1px solid #e2e8f0',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <span
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      background: vis ? RED_VISITED : GREEN_UNVISITED,
                      color: '#fff',
                      fontSize: 11,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 700,
                        color: '#0f172a',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.n}
                    </div>
                    <div style={{ fontSize: 10.5, color: '#64748b' }}>
                      ₹{formatCurrencyINR(s.a)} · {vis ? 'Visited (Red)' : 'Pending (Green)'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleVisited(idx);
                  }}
                  style={{
                    border: 'none',
                    borderRadius: 7,
                    padding: '5px 9px',
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                    background: vis ? '#fee2e2' : '#dcfce7',
                    color: vis ? '#b91c1c' : '#15803d',
                    flexShrink: 0,
                  }}
                >
                  {vis ? 'Visited' : 'Pending'}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Bottom Mobile Action Card */}
      <div
        className="driver-card"
        style={{
          background: 'rgba(255, 255, 255, 0.96)',
          color: '#0f172a',
          border: '1px solid #cbd5e1',
          boxShadow: '0 12px 30px rgba(15, 23, 42, 0.18)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: '50%',
                background: isTargetVisited ? RED_VISITED : GREEN_UNVISITED,
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 15,
                flexShrink: 0,
              }}
            >
              {selectedIdx + 1}
            </div>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  fontSize: 10,
                  fontWeight: 800,
                  color: isTargetVisited ? RED_VISITED : GREEN_UNVISITED,
                  textTransform: 'uppercase',
                }}
              >
                {payload.vehicleName} · {isTargetVisited ? 'VISITED (RED)' : 'NOT VISITED (GREEN)'}
              </div>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 700,
                  color: '#0f172a',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {target?.n ?? payload.depot.name}
              </div>
              {target && (
                <div style={{ fontSize: 11, color: '#475569' }}>
                  Inv: {target.i || 'N/A'} · ₹{formatCurrencyINR(target.a)}
                </div>
              )}
            </div>
          </div>
        </div>

        <div
          className="mono"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            padding: '7px 10px',
            borderRadius: 9,
            background: '#f1f5f9',
            border: '1px solid #e2e8f0',
            fontSize: 12,
            color: '#0369a1',
            fontWeight: 700,
          }}
        >
          <span>{distLabel}</span>
          <span>{etaLabel}</span>
          <span>{speedKmh} km/h</span>
        </div>

        <div className="grid-2">
          <a
            href={gmapsUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-primary btn-sm"
            style={{ textDecoration: 'none' }}
          >
            <Navigation size={13} /> Google Maps
          </a>
          <button
            className={`btn btn-sm ${tracking ? 'btn-rose' : 'btn-emerald'}`}
            onClick={toggleTracking}
          >
            {tracking ? <Square size={12} /> : <Play size={12} />}
            {tracking ? 'Stop GPS' : 'Start Live GPS'}
          </button>
        </div>

        {target && (
          <button
            className={`btn ${isTargetVisited ? 'btn-emerald' : 'btn-rose'}`}
            onClick={() => toggleVisited(selectedIdx)}
          >
            {isTargetVisited ? (
              <>
                <RotateCcw size={15} /> Switch to Not Visited (Green)
              </>
            ) : (
              <>
                <CheckCircle2 size={15} /> Mark Visited (Red)
              </>
            )}
          </button>
        )}

        <div
          style={{
            fontSize: 10.5,
            color: '#475569',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <LocateFixed size={11} /> {gpsMsg}
          </span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={autoFollow}
              onChange={(e) => setAutoFollow(e.target.checked)}
            />
            Follow GPS
          </label>
        </div>
      </div>
    </div>
  );
};
