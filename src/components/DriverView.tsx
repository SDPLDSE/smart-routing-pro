import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { ArrowLeft, CheckCircle2, LocateFixed, Navigation, Play, Square } from 'lucide-react';
import { DEFAULT_OSRM_SETTINGS, MAP_STYLES } from '../constants';
import { fetchLocalPointToPoint } from '../services/osrm';
import { SharedDriverPayload } from '../types';
import { getContrastColor } from '../utils/color';
import { formatCurrencyINR, haversineMeters } from '../utils/geo';
import { decodeDriverToken } from '../utils/share';

export const DriverView: React.FC = () => {
  const [payload, setPayload] = useState<SharedDriverPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [tracking, setTracking] = useState(false);
  const [speedKmh, setSpeedKmh] = useState(0);
  const [distLabel, setDistLabel] = useState('--- KM');
  const [etaLabel, setEtaLabel] = useState('--- MIN');
  const [gpsMsg, setGpsMsg] = useState('Tap Start GPS for live guidance');

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const userMarkerRef = useRef<maplibregl.Marker | null>(null);
  const storeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const watchIdRef = useRef<number | null>(null);
  const lastPosRef = useRef<{ lat: number; lng: number; ts: number } | null>(null);
  const lastFetchRef = useRef<number>(0);

  // Decode route payload from URL hash (#/driver?data=...)
  useEffect(() => {
    const hash = window.location.hash || '';
    const qIdx = hash.indexOf('?data=');
    const token = qIdx !== -1 ? hash.slice(qIdx + 6).split('&')[0] : '';

    if (!token) {
      setLoading(false);
      return;
    }
    decodeDriverToken(token).then((decoded) => {
      setPayload(decoded);
      setLoading(false);
    });
  }, []);

  // Init MapLibre
  useEffect(() => {
    if (!payload || !mapContainerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLES.dark.styleUrl!,
      center: [payload.depot.lng, payload.depot.lat],
      zoom: 13,
      pitch: 35,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    map.on('style.load', () => {
      map.addSource('driver-route', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] } as any,
      });
      map.addLayer({
        id: 'driver-route-glow',
        type: 'line',
        source: 'driver-route',
        paint: { 'line-color': '#38bdf8', 'line-width': 12, 'line-blur': 6, 'line-opacity': 0.35 },
      });
      map.addLayer({
        id: 'driver-route-line',
        type: 'line',
        source: 'driver-route',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#38bdf8', 'line-width': 5 },
      });

      const bounds = new maplibregl.LngLatBounds();
      bounds.extend([payload.depot.lng, payload.depot.lat]);
      payload.stores.forEach((s) => bounds.extend([s.lng, s.lat]));
      map.fitBounds(bounds, { padding: 60, maxZoom: 15 });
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

  // Refresh markers whenever currentIdx updates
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
      const done = idx < currentIdx;
      const isTarget = idx === currentIdx;
      const el = document.createElement('div');
      el.className = 'srp-stop-marker';
      const bg = done ? '#475569' : isTarget ? '#f59e0b' : payload.color;
      el.style.background = bg;
      el.style.color = getContrastColor(bg);
      el.style.width = isTarget ? '28px' : '22px';
      el.style.height = isTarget ? '28px' : '22px';
      el.style.opacity = done ? '0.55' : '1';
      el.textContent = String(idx + 1);

      const m = new maplibregl.Marker({ element: el })
        .setLngLat([s.lng, s.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 14 }).setHTML(
            `<div class="popup-title">#${idx + 1} · ${s.n}</div>
             <div class="popup-kv">Invoice: ${s.i || 'N/A'}</div>
             <div class="popup-kv">Amount: ₹${formatCurrencyINR(s.a)}</div>`
          )
        )
        .addTo(map);
      storeMarkersRef.current.push(m);
    });
  }, [payload, currentIdx]);

  const drawRouteToTarget = async (fromLat: number, fromLng: number) => {
    if (!payload || !mapRef.current) return;
    const isReturning = currentIdx >= payload.stores.length;
    const target = isReturning
      ? { lat: payload.depot.lat, lng: payload.depot.lng }
      : payload.stores[currentIdx];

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
    setGpsMsg('Acquiring GPS lock...');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setGpsMsg('Live GPS Tracking Active');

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
          map.panTo([lng, lat]);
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

  const returningToDepot = currentIdx >= payload.stores.length;
  const target = returningToDepot ? null : payload.stores[currentIdx];
  const gmapsUrl = target
    ? `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`
    : `https://www.google.com/maps/dir/?api=1&destination=${payload.depot.lat},${payload.depot.lng}&travelmode=driving`;

  return (
    <div className="driver-shell">
      <div ref={mapContainerRef} className="map-viewport" />

      <div className="driver-top-pill">
        <button
          className="chip-btn"
          onClick={() => {
            window.location.hash = '#/';
          }}
        >
          <ArrowLeft size={13} /> Back
        </button>
        <div className="osrm-pill">
          <span
            className="osrm-dot"
            style={{ background: payload.color, boxShadow: `0 0 8px ${payload.color}` }}
          />
          <span>
            {payload.vehicleName} · {Math.min(currentIdx, payload.stores.length)}/
            {payload.stores.length} done
          </span>
        </div>
      </div>

      <div className="driver-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              background: returningToDepot ? '#10b981' : payload.color,
              color: getContrastColor(returningToDepot ? '#10b981' : payload.color),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 15,
              flexShrink: 0,
            }}
          >
            {returningToDepot ? '↩' : currentIdx + 1}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 10, fontWeight: 700, color: '#38bdf8', textTransform: 'uppercase' }}>
              {returningToDepot ? 'Return to Depot (Round-Trip)' : 'Next Target Stop'}
            </div>
            <div
              style={{
                fontSize: 14,
                fontWeight: 700,
                color: '#f8fafc',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {returningToDepot ? payload.depot.name : target?.n}
            </div>
            {target && (
              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                Inv: {target.i || 'N/A'} · ₹{formatCurrencyINR(target.a)}
              </div>
            )}
          </div>
        </div>

        <div
          className="mono"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            padding: '7px 10px',
            borderRadius: 9,
            background: 'rgba(15, 23, 42, 0.85)',
            fontSize: 12,
            color: '#7dd3fc',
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
            className={`btn btn-sm ${tracking ? 'btn-rose' : 'btn-ghost'}`}
            onClick={toggleTracking}
          >
            {tracking ? <Square size={12} /> : <Play size={12} />}
            {tracking ? 'Stop GPS' : 'Start GPS'}
          </button>
        </div>

        {!returningToDepot ? (
          <button
            className="btn btn-emerald"
            onClick={() => {
              const next = currentIdx + 1;
              setCurrentIdx(next);
              if (lastPosRef.current) {
                setTimeout(() => {
                  drawRouteToTarget(lastPosRef.current!.lat, lastPosRef.current!.lng);
                }, 100);
              }
            }}
          >
            <CheckCircle2 size={15} /> Mark Stop Completed
          </button>
        ) : (
          <button className="btn btn-ghost" onClick={() => setCurrentIdx(0)}>
            Restart Route Checklist
          </button>
        )}

        <div
          style={{
            fontSize: 10.5,
            color: '#94a3b8',
            textAlign: 'center',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 5,
          }}
        >
          <LocateFixed size={11} /> {gpsMsg}
        </div>
      </div>
    </div>
  );
};