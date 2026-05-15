"use client";

import { useEffect, useRef, useCallback } from "react";
import type { GeoLocation } from "@/lib/geocode";

interface RouteMapProps {
  pointA: GeoLocation | null;
  pointB: GeoLocation | null;
  routePoints: Array<{ lat: number; lon: number }>;
  isAnimating: boolean;
  animationProgress: number; // 0–1
  onAnimationEnd?: () => void;
  onHandleReady?: (handle: RouteMapHandle) => void;
}

export interface RouteMapHandle {
  /** Render the animation at a specific progress (0–1) without the internal loop */
  renderAtProgress: (t: number) => void;
  /** Create the bike marker (call once before stepping) */
  createBikeMarker: () => void;
  /** Remove the bike marker (call after stepping is done) */
  removeBikeMarker: () => void;
  /** Get the map container element for capture */
  getContainer: () => HTMLDivElement | null;
}

declare global {
  interface Window {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    L: any;
  }
}

function getBearing(p1: {lat:number;lon:number}, p2: {lat:number;lon:number}) {
  const dLon = ((p2.lon - p1.lon) * Math.PI) / 180;
  const lat1 = (p1.lat * Math.PI) / 180;
  const lat2 = (p2.lat * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export default function RouteMap({
  pointA,
  pointB,
  routePoints,
  isAnimating,
  animationProgress,
  onAnimationEnd,
  onHandleReady,
}: RouteMapProps) {
  const mapRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const leafletMap = useRef<any>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const layers = useRef<{ route?: any; ghost?: any; markerA?: any; markerB?: any; dot?: any }>({});
  const allPoints = useRef<Array<{ lat: number; lon: number }>>([]);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const leafletLoaded = useRef(false);

  // Load Leaflet CSS + JS once
  useEffect(() => {
    if (leafletLoaded.current) return;
    leafletLoaded.current = true;

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.appendChild(link);

    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = () => initMap();
    document.head.appendChild(script);
  }, []);

  const initMap = useCallback(() => {
    if (!mapRef.current || leafletMap.current) return;
    const L = window.L;

    leafletMap.current = L.map(mapRef.current, {
      center: [20, 0],
      zoom: 2,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '© <a href="https://openstreetmap.org">OpenStreetMap</a>',
      maxZoom: 18,
    }).addTo(leafletMap.current);
  }, []);

  // When pointA or pointB change, draw ghost path + markers
  useEffect(() => {
    const L = window.L;
    if (!L || !leafletMap.current) return;
    const map = leafletMap.current;

    // Clean up old layers
    Object.values(layers.current).forEach((l) => l && map.removeLayer(l));
    layers.current = {};
    allPoints.current = [];

    if (!pointA || !pointB || !routePoints || routePoints.length === 0) return;

    const pts = routePoints;
    allPoints.current = pts;
    const latlngs = pts.map((p) => [p.lat, p.lon]);

    // Ghost (dashed full path)
    layers.current.ghost = L.polyline(latlngs, {
      color: "#cdd9b5",
      weight: 2,
      dashArray: "6 5",
      opacity: 0.8,
    }).addTo(map);

    // Animated route (initially empty)
    layers.current.route = L.polyline([], {
      color: "#185FA5",
      weight: 4,
      lineCap: "round",
      lineJoin: "round",
      opacity: 0.9,
    }).addTo(map);

    // Origin marker — green pin with label
    const originIcon = L.divIcon({
      html: `<div style="
        display:flex;align-items:center;gap:6px;
        background:rgba(29,158,117,0.92);border-radius:20px;
        padding:4px 10px 4px 6px;
        box-shadow:0 2px 10px rgba(0,0,0,0.35);
        border:2px solid #fff;
        white-space:nowrap;
      ">
        <span style="font-size:16px">📍</span>
        <span style="font-size:11px;font-weight:700;color:#fff;font-family:system-ui;letter-spacing:0.3px">${pointA.name}</span>
      </div>`,
      className: "",
      iconSize: [0, 0],
      iconAnchor: [14, 14],
    });
    layers.current.markerA = L.marker([pointA.lat, pointA.lon], { icon: originIcon })
      .addTo(map)
      .bindPopup(
        `<div style="font-weight:600;font-size:13px;margin-bottom:4px">📍 Origin</div><div style="font-size:12px;opacity:0.7">${pointA.name}</div>`
      );

    // Destination marker — red flag with label
    const destIcon = L.divIcon({
      html: `<div style="
        display:flex;align-items:center;gap:6px;
        background:rgba(216,90,48,0.92);border-radius:20px;
        padding:4px 10px 4px 6px;
        box-shadow:0 2px 10px rgba(0,0,0,0.35);
        border:2px solid #fff;
        white-space:nowrap;
        opacity:0.6;
        transition:opacity 0.3s;
      " class="dest-label">
        <span style="font-size:16px">🏁</span>
        <span style="font-size:11px;font-weight:700;color:#fff;font-family:system-ui;letter-spacing:0.3px">${pointB.name}</span>
      </div>`,
      className: "",
      iconSize: [0, 0],
      iconAnchor: [14, 14],
    });
    layers.current.markerB = L.marker([pointB.lat, pointB.lon], { icon: destIcon })
      .addTo(map)
      .bindPopup(
        `<div style="font-weight:600;font-size:13px;margin-bottom:4px">🏁 Destination</div><div style="font-size:12px;opacity:0.7">${pointB.name}</div>`
      );

    // Fit bounds with padding
    map.fitBounds(
      L.latLngBounds(
        [pointA.lat, pointA.lon],
        [pointB.lat, pointB.lon]
      ),
      { padding: [60, 60] }
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointA, pointB, routePoints]);

  // ── Shared rendering logic ──────────────────────────────────────
  const renderProgress = useCallback((t: number) => {
    const L = window.L;
    if (!L || !leafletMap.current) return;
    const pts = allPoints.current;
    if (!pts.length) return;

    const drawn = Math.floor(t * (pts.length - 1));
    const latlngs = pts.slice(0, drawn + 1).map((p) => [p.lat, p.lon]);

    if (layers.current.route) layers.current.route.setLatLngs(latlngs);

    const curIdx = Math.min(drawn, pts.length - 1);
    const cur = pts[curIdx];
    if (layers.current.dot) {
      layers.current.dot.setLatLng([cur.lat, cur.lon]);
      // Flip inner img when heading west
      const nextIdx = Math.min(curIdx + 1, pts.length - 1);
      if (curIdx !== nextIdx) {
        const angle = getBearing(cur, pts[nextIdx]);
        const el = layers.current.dot.getElement();
        if (el) {
          const img = el.querySelector('.bike-rider-img') as HTMLElement;
          if (img) {
            img.style.transform = angle > 180 ? 'scaleX(-1)' : 'scaleX(1)';
          }
        }
      }
    }

    // Brighten destination marker when close
    if (drawn > pts.length * 0.9 && layers.current.markerB) {
      const el = layers.current.markerB.getElement();
      if (el) {
        const inner = el.querySelector(".dest-label") as HTMLElement;
        if (inner) inner.style.opacity = "1";
      }
    }
  }, []);

  // ── Expose handle via callback prop ──────────────────────────────────────
  useEffect(() => {
    if (!onHandleReady) return;
    const handle: RouteMapHandle = {
      renderAtProgress(t: number) {
        renderProgress(t);
      },
      createBikeMarker() {
        const L = window.L;
        if (!L || !leafletMap.current) return;
        const map = leafletMap.current;
        const pts = allPoints.current;
        if (!pts.length) return;

        if (layers.current.dot) map.removeLayer(layers.current.dot);
        const bikeIcon = L.divIcon({
          html: '<img src="/bike-rider.svg" class="bike-rider-img" width="56" height="56" />',
          className: 'bike-mascot-wrapper',
          iconSize: [56, 56],
          iconAnchor: [28, 48],
        });
        layers.current.dot = L.marker([pts[0].lat, pts[0].lon], { icon: bikeIcon, zIndexOffset: 1000 }).addTo(map);
      },
      removeBikeMarker() {
        if (!leafletMap.current) return;
        if (layers.current.dot) {
          leafletMap.current.removeLayer(layers.current.dot);
          layers.current.dot = undefined;
        }
      },
      getContainer() {
        return mapRef.current;
      },
    };
    onHandleReady(handle);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHandleReady, renderProgress]);

  // ── Real-time animation loop ────────────────────────────────────
  useEffect(() => {
    const L = window.L;
    if (!isAnimating || !L || !leafletMap.current || !pointA || !pointB) return;

    const map = leafletMap.current;
    const pts = allPoints.current;
    if (!pts.length) return;

    const dist = Math.sqrt(
      (pointB.lat - pointA.lat) ** 2 + (pointB.lon - pointA.lon) ** 2
    );
    const duration = Math.min(Math.max(dist * 120 + 2000, 3000), 8000);

    startTimeRef.current = null;

    // Create bike marker for real-time animation
    if (layers.current.dot) map.removeLayer(layers.current.dot);
    const bikeIcon = L.divIcon({
      html: '<img src="/bike-rider.svg" class="bike-rider-img" width="56" height="56" />',
      className: 'bike-mascot-wrapper',
      iconSize: [56, 56],
      iconAnchor: [28, 48],
    });
    layers.current.dot = L.marker([pts[0].lat, pts[0].lon], { icon: bikeIcon, zIndexOffset: 1000 }).addTo(map);

    function easeInOut(t: number) {
      return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
    }

    function tick(ts: number) {
      if (!startTimeRef.current) startTimeRef.current = ts;
      const elapsed = ts - startTimeRef.current;
      const rawT = Math.min(elapsed / duration, 1);
      const t = easeInOut(rawT);

      renderProgress(t);

      if (rawT < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        if (layers.current.dot) map.removeLayer(layers.current.dot);
        layers.current.dot = undefined;
        onAnimationEnd?.();
      }
    }

    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAnimating]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return (
    <div
      ref={mapRef}
      className="w-full h-full"
      style={{ minHeight: "420px" }}
    />
  );
}
