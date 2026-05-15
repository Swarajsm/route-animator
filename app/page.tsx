"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import dynamic from "next/dynamic";
import LocationInput from "@/components/LocationInput";
import StatCard from "@/components/StatCard";
import {
  geocode,
  haversineKm,
  compassBearing,
  bearingToCompass,
  getDrivingRoute,
  buildGreatCirclePoints,
  type GeoLocation,
} from "@/lib/geocode";
import {
  recordSteppedAnimation,
  supportsVideoEncoder,
} from "@/lib/videoExporter";
import type { RouteMapHandle } from "@/components/RouteMap";

// Load map client-side only (Leaflet needs window)
const RouteMap = dynamic(() => import("@/components/RouteMap"), {
  ssr: false,
  loading: () => (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{ background: "#e8eedc" }}
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className="w-8 h-8 rounded-full border-2 border-t-transparent animate-spin"
          style={{ borderColor: "#185FA5", borderTopColor: "transparent" }}
        />
        <span className="text-sm font-mono" style={{ color: "#5F5E5A" }}>
          Loading map…
        </span>
      </div>
    </div>
  ),
});

type Status = "idle" | "geocoding" | "animating" | "done" | "error" | "recording";

export default function Home() {
  const [locAInput, setLocAInput] = useState("");
  const [locBInput, setLocBInput] = useState("");
  const [pointA, setPointA] = useState<GeoLocation | null>(null);
  const [pointB, setPointB] = useState<GeoLocation | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [isAnimating, setIsAnimating] = useState(false);
  const [animProgress, setAnimProgress] = useState(0);
  const [routePoints, setRoutePoints] = useState<Array<{ lat: number; lon: number }>>([]);
  const [routeType, setRouteType] = useState<"driving" | "great-circle">("great-circle");
  const [stats, setStats] = useState<{
    dist: number;
    bearing: number;
    compass: string;
  } | null>(null);
  const [history, setHistory] = useState<
    Array<{ a: string; b: string; dist: number }>
  >([]);
  const [exportProgress, setExportProgress] = useState("");
  const routeMapHandle = useRef<RouteMapHandle | null>(null);

  const handleMapReady = useCallback((handle: RouteMapHandle) => {
    routeMapHandle.current = handle;
  }, []);

  const statusMessages: Record<Status, string> = {
    idle: "Enter two locations and press Animate",
    geocoding: "Looking up locations…",
    animating: "Animating route…",
    done: "Route complete",
    error: errorMsg,
    recording: exportProgress || "Preparing export…",
  };

  const handleAnimate = useCallback(async () => {
    const a = locAInput.trim();
    const b = locBInput.trim();
    if (!a || !b) {
      setErrorMsg("Please enter both a starting point and a destination.");
      setStatus("error");
      return;
    }

    setStatus("geocoding");
    setIsAnimating(false);
    setPointA(null);
    setPointB(null);
    setStats(null);
    setRoutePoints([]);

    const [geoA, geoB] = await Promise.all([geocode(a), geocode(b)]);

    if (!geoA) {
      setErrorMsg(`Could not find "${a}". Try a different name.`);
      setStatus("error");
      return;
    }
    if (!geoB) {
      setErrorMsg(`Could not find "${b}". Try a different name.`);
      setStatus("error");
      return;
    }

    const bear = compassBearing(geoA, geoB);
    const comp = bearingToCompass(bear);

    const drivingData = await getDrivingRoute(geoA, geoB);
    let dist = 0;
    let pathPoints: Array<{ lat: number; lon: number }> = [];
    let rType: "driving" | "great-circle" = "great-circle";

    if (drivingData) {
      dist = drivingData.distanceKm;
      pathPoints = drivingData.points;
      rType = "driving";
    } else {
      dist = haversineKm(geoA, geoB);
      pathPoints = buildGreatCirclePoints(geoA, geoB, 200);
      rType = "great-circle";
    }

    setPointA(geoA);
    setPointB(geoB);
    setRoutePoints(pathPoints);
    setRouteType(rType);
    setStats({ dist, bearing: bear, compass: comp });
    setStatus("animating");
    setAnimProgress(0);

    // Small delay to let map render first
    setTimeout(() => {
      setIsAnimating(true);
    }, 600);

    setHistory((prev) =>
      [{ a: geoA.name, b: geoB.name, dist }, ...prev].slice(0, 5)
    );
  }, [locAInput, locBInput]);

  const handleReset = useCallback(() => {
    setLocAInput("");
    setLocBInput("");
    setPointA(null);
    setPointB(null);
    setStats(null);
    setRoutePoints([]);
    setStatus("idle");
    setIsAnimating(false);
    setAnimProgress(0);
    setErrorMsg("");
  }, []);

  const handleAnimationEnd = useCallback(() => {
    setIsAnimating(false);
    if (status !== "recording") setStatus("done");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const handleExport = useCallback(async () => {
    if (!routeMapHandle.current || !pointA || !pointB) return;
    if (!supportsVideoEncoder()) {
      setErrorMsg("Your browser doesn't support VideoEncoder. Use Chrome 94+.");
      setStatus("error");
      return;
    }

    setStatus("recording");
    setExportProgress("Preparing…");
    setIsAnimating(false);

    // Wait for any ongoing animation to stop
    await new Promise((r) => setTimeout(r, 200));

    try {
      const blob = await recordSteppedAnimation(
        routeMapHandle.current,
        15, // fps
        6,  // duration in seconds
        (phase, p) => setExportProgress(`${phase}… ${Math.round(p * 100)}%`)
      );

      // Reset route to fully drawn after export
      routeMapHandle.current.renderAtProgress(1);

      // Trigger download
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `route-${pointA.name}-to-${pointB.name}.mp4`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setStatus("done");
      setExportProgress("");
    } catch (err) {
      console.error("Export failed:", err);
      setErrorMsg(`Export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
      setStatus("error");
      setExportProgress("");
    }
  }, [pointA, pointB]);

  const formatDist = (km: number) => {
    if (km < 1) return `${Math.round(km * 1000)} m`;
    if (km >= 1000) return `${(km / 1000).toFixed(1)}k km`;
    return `${Math.round(km)} km`;
  };

  const isLoading = status === "geocoding";
  const isRecording = status === "recording";
  const canAnimate = locAInput.trim() && locBInput.trim() && !isLoading && !isRecording;
  const canExport = pointA && pointB && routePoints.length > 0 && !isLoading && !isRecording && !isAnimating;

  return (
    <main className="min-h-screen flex flex-col" style={{ background: "#0a0a0a" }}>
      {/* Top nav */}
      <nav
        className="flex items-center justify-between px-6 py-4 border-b"
        style={{ borderColor: "rgba(240,240,232,0.07)" }}
      >
        <div className="flex items-center gap-3">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center text-sm"
            style={{ background: "#185FA5" }}
          >
            ⊕
          </div>
          <span className="font-bold text-base tracking-tight" style={{ color: "#f0f0e8" }}>
            Route Animator
          </span>
        </div>
        <span
          className="text-xs font-mono"
          style={{ color: "rgba(240,240,232,0.25)" }}
        >
          powered by OSM
        </span>
      </nav>

      <div className="flex flex-1 overflow-hidden" style={{ minHeight: "calc(100vh - 57px)" }}>
        {/* Sidebar */}
        <aside
          className="w-80 flex-shrink-0 flex flex-col gap-5 p-5 overflow-y-auto"
          style={{ borderRight: "1px solid rgba(240,240,232,0.07)" }}
        >
          {/* Title block */}
          <div className="pt-2">
            <h1
              className="text-2xl font-bold tracking-tight leading-tight"
              style={{ color: "#f0f0e8" }}
            >
              Plot your
              <br />
              <span style={{ color: "#185FA5" }}>journey.</span>
            </h1>
            <p
              className="text-sm mt-2"
              style={{ color: "rgba(240,240,232,0.4)" }}
            >
              Enter any two places on earth — cities, landmarks, addresses.
            </p>
          </div>

          {/* Inputs */}
          <div className="flex flex-col gap-3">
            <LocationInput
              label="Point A — Origin"
              placeholder="e.g. Mumbai, India"
              value={locAInput}
              onChange={setLocAInput}
              onEnter={canAnimate ? handleAnimate : undefined}
              dot="green"
              disabled={isLoading}
            />
            <div className="flex items-center gap-2 px-2">
              <div
                className="flex-1 h-px"
                style={{ background: "rgba(240,240,232,0.07)" }}
              />
              <span
                className="text-xs font-mono"
                style={{ color: "rgba(240,240,232,0.2)" }}
              >
                →
              </span>
              <div
                className="flex-1 h-px"
                style={{ background: "rgba(240,240,232,0.07)" }}
              />
            </div>
            <LocationInput
              label="Point B — Destination"
              placeholder="e.g. Pune, India"
              value={locBInput}
              onChange={setLocBInput}
              onEnter={canAnimate ? handleAnimate : undefined}
              dot="orange"
              disabled={isLoading}
            />
          </div>

          {/* Buttons */}
          <div className="flex gap-2">
            <button
              onClick={handleAnimate}
              disabled={!canAnimate}
              className="flex-1 py-3 rounded-xl font-bold text-sm transition-all duration-150 active:scale-95"
              style={{
                background: canAnimate ? "#185FA5" : "rgba(24,95,165,0.25)",
                color: canAnimate ? "#fff" : "rgba(255,255,255,0.3)",
                cursor: canAnimate ? "pointer" : "not-allowed",
                fontFamily: "var(--font-syne)",
              }}
            >
              {isLoading ? (
                <span className="flex items-center justify-center gap-2">
                  <span
                    className="inline-block w-3.5 h-3.5 rounded-full border-2 border-t-transparent animate-spin"
                    style={{ borderColor: "rgba(255,255,255,0.5)", borderTopColor: "transparent" }}
                  />
                  Locating…
                </span>
              ) : (
                "Animate Route →"
              )}
            </button>
            <button
              onClick={handleReset}
              className="px-4 py-3 rounded-xl text-sm transition-all duration-150 active:scale-95"
              style={{
                background: "rgba(240,240,232,0.05)",
                border: "1px solid rgba(240,240,232,0.1)",
                color: "rgba(240,240,232,0.5)",
                fontFamily: "var(--font-syne)",
                cursor: "pointer",
              }}
            >
              Reset
            </button>
          </div>

          {/* Export MP4 */}
          {canExport && (
            <button
              onClick={handleExport}
              className="w-full py-3 rounded-xl font-bold text-sm transition-all duration-150 active:scale-95 flex items-center justify-center gap-2"
              style={{
                background: "rgba(29,158,117,0.15)",
                border: "1px solid rgba(29,158,117,0.3)",
                color: "#1D9E75",
                cursor: "pointer",
                fontFamily: "var(--font-syne)",
              }}
            >
              <span>🎬</span> Export MP4
            </button>
          )}

          {/* Status */}
          <div
            className="text-xs font-mono px-3 py-2 rounded-lg"
            style={{
              background:
                status === "error"
                  ? "rgba(216,90,48,0.1)"
                  : status === "recording"
                  ? "rgba(29,158,117,0.1)"
                  : "rgba(240,240,232,0.04)",
              border:
                status === "error"
                  ? "1px solid rgba(216,90,48,0.25)"
                  : status === "recording"
                  ? "1px solid rgba(29,158,117,0.25)"
                  : "1px solid rgba(240,240,232,0.07)",
              color:
                status === "error"
                  ? "#D85A30"
                  : status === "done"
                  ? "#1D9E75"
                  : status === "recording"
                  ? "#1D9E75"
                  : "rgba(240,240,232,0.35)",
            }}
          >
            {(status === "animating" || status === "recording") && (
              <span
                className="inline-block w-1.5 h-1.5 rounded-full mr-2 animate-pulse"
                style={{ background: status === "recording" ? "#1D9E75" : "#185FA5" }}
              />
            )}
            {statusMessages[status]}
          </div>

          {/* Stats */}
          {stats && (
            <div className="flex flex-col gap-2">
              <p
                className="text-xs font-mono uppercase tracking-widest"
                style={{ color: "rgba(240,240,232,0.25)" }}
              >
                Route Stats
              </p>
              <div className="grid grid-cols-2 gap-2">
                <StatCard
                  label="Distance"
                  value={formatDist(stats.dist)}
                  sub={routeType === "driving" ? "driving route" : "great-circle"}
                />
                <StatCard
                  label="Bearing"
                  value={`${Math.round(stats.bearing)}°`}
                  sub={stats.compass}
                />
              </div>
              {pointA && pointB && (
                <div
                  className="rounded-xl px-4 py-3"
                  style={{
                    background: "rgba(240,240,232,0.03)",
                    border: "1px solid rgba(240,240,232,0.07)",
                  }}
                >
                  <div className="flex items-start gap-2 mb-2">
                    <span
                      className="mt-0.5 w-2 h-2 rounded-full flex-shrink-0"
                      style={{ background: "#1D9E75" }}
                    />
                    <div>
                      <p className="text-xs font-bold" style={{ color: "#f0f0e8" }}>
                        {pointA.name}
                      </p>
                      <p className="text-xs" style={{ color: "rgba(240,240,232,0.3)" }}>
                        {pointA.lat.toFixed(4)}°, {pointA.lon.toFixed(4)}°
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <span
                      className="mt-0.5 w-2 h-2 rounded-full flex-shrink-0"
                      style={{ background: "#D85A30" }}
                    />
                    <div>
                      <p className="text-xs font-bold" style={{ color: "#f0f0e8" }}>
                        {pointB.name}
                      </p>
                      <p className="text-xs" style={{ color: "rgba(240,240,232,0.3)" }}>
                        {pointB.lat.toFixed(4)}°, {pointB.lon.toFixed(4)}°
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* History */}
          {history.length > 0 && (
            <div className="flex flex-col gap-2">
              <p
                className="text-xs font-mono uppercase tracking-widest"
                style={{ color: "rgba(240,240,232,0.25)" }}
              >
                Recent Routes
              </p>
              {history.map((h, i) => (
                <button
                  key={i}
                  onClick={() => {
                    setLocAInput(h.a);
                    setLocBInput(h.b);
                  }}
                  className="text-left rounded-lg px-3 py-2 transition-all"
                  style={{
                    background: "rgba(240,240,232,0.03)",
                    border: "1px solid rgba(240,240,232,0.06)",
                    cursor: "pointer",
                  }}
                >
                  <p
                    className="text-xs font-medium"
                    style={{ color: "rgba(240,240,232,0.6)" }}
                  >
                    {h.a} → {h.b}
                  </p>
                  <p
                    className="text-xs font-mono mt-0.5"
                    style={{ color: "rgba(240,240,232,0.25)" }}
                  >
                    {formatDist(h.dist)}
                  </p>
                </button>
              ))}
            </div>
          )}

          {/* Legend */}
          <div
            className="mt-auto rounded-xl px-4 py-3 flex flex-col gap-2"
            style={{
              background: "rgba(240,240,232,0.03)",
              border: "1px solid rgba(240,240,232,0.07)",
            }}
          >
            <p
              className="text-xs font-mono uppercase tracking-widest"
              style={{ color: "rgba(240,240,232,0.25)" }}
            >
              Legend
            </p>
            <div className="flex items-center gap-2">
              <div className="w-4 h-0.5 rounded" style={{ background: "#185FA5" }} />
              <span className="text-xs" style={{ color: "rgba(240,240,232,0.4)" }}>
                Animated route
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div
                className="w-4 h-px rounded"
                style={{ background: "#cdd9b5", borderTop: "1px dashed #cdd9b5" }}
              />
              <span className="text-xs" style={{ color: "rgba(240,240,232,0.4)" }}>
                Full path preview
              </span>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono" style={{ color: "rgba(240,240,232,0.4)" }}>
                Uses {routeType === "driving" ? "driving" : "great-circle (shortest)"} path
              </span>
            </div>
          </div>
        </aside>

        {/* Map area */}
        <main className="flex-1 relative overflow-hidden" style={{ background: "#e8eedc" }}>
          {/* Empty state overlay */}
          {!pointA && !pointB && status === "idle" && (
            <div
              className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none"
              style={{ background: "rgba(232,238,220,0.6)" }}
            >
              <div
                className="rounded-2xl px-8 py-6 text-center max-w-xs pointer-events-auto"
                style={{
                  background: "rgba(10,10,10,0.88)",
                  border: "1px solid rgba(240,240,232,0.12)",
                  backdropFilter: "blur(12px)",
                }}
              >
                <div className="text-3xl mb-3">🗺️</div>
                <p
                  className="font-bold text-base mb-1"
                  style={{ color: "#f0f0e8" }}
                >
                  Your route will appear here
                </p>
                <p
                  className="text-sm"
                  style={{ color: "rgba(240,240,232,0.4)" }}
                >
                  Enter a start and end point in the panel, then hit Animate.
                </p>
              </div>
            </div>
          )}

          <RouteMap
            pointA={pointA}
            pointB={pointB}
            routePoints={routePoints}
            isAnimating={isAnimating}
            animationProgress={animProgress}
            onAnimationEnd={handleAnimationEnd}
            onHandleReady={handleMapReady}
          />
        </main>
      </div>
    </main>
  );
}
