export interface GeoLocation {
  lat: number;
  lon: number;
  name: string;
  displayName: string;
}

const cache = new Map<string, GeoLocation | null>();

export async function geocode(query: string): Promise<GeoLocation | null> {
  const key = query.toLowerCase().trim();
  if (cache.has(key)) return cache.get(key)!;

  const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}&format=json&limit=1`;

  try {
    const res = await fetch(url, {
      headers: {
        "Accept-Language": "en",
        "User-Agent": "RouteAnimator/1.0 (educational project)",
      },
    });
    const data = await res.json();
    if (!data.length) {
      cache.set(key, null);
      return null;
    }
    const result: GeoLocation = {
      lat: parseFloat(data[0].lat),
      lon: parseFloat(data[0].lon),
      name: data[0].display_name.split(",")[0].trim(),
      displayName: data[0].display_name,
    };
    cache.set(key, result);
    return result;
  } catch {
    return null;
  }
}

export function haversineKm(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

export function compassBearing(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): number {
  const dLon = ((b.lon - a.lon) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
}

export function bearingToCompass(deg: number): string {
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  return dirs[Math.round(deg / 45) % 8];
}

/** Great-circle intermediate point (for arc animation) */
export function intermediatePoint(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  t: number
): { lat: number; lon: number } {
  const lat1 = (a.lat * Math.PI) / 180;
  const lon1 = (a.lon * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const lon2 = (b.lon * Math.PI) / 180;

  const d =
    2 *
    Math.asin(
      Math.sqrt(
        Math.sin((lat2 - lat1) / 2) ** 2 +
          Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2
      )
    );

  if (d === 0) return a;

  const A = Math.sin((1 - t) * d) / Math.sin(d);
  const B = Math.sin(t * d) / Math.sin(d);
  const x =
    A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
  const y =
    A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);

  return {
    lat: (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI,
    lon: (Math.atan2(y, x) * 180) / Math.PI,
  };
}

export function buildGreatCirclePoints(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
  steps = 120
): Array<{ lat: number; lon: number }> {
  const pts: Array<{ lat: number; lon: number }> = [];
  for (let i = 0; i <= steps; i++) {
    pts.push(intermediatePoint(a, b, i / steps));
  }
  return pts;
}

export interface RouteData {
  distanceKm: number;
  points: Array<{ lat: number; lon: number }>;
}

export async function getDrivingRoute(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number }
): Promise<RouteData | null> {
  const url = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`;
  try {
    const res = await fetch(url);
    const data = await res.json();
    if (data.code !== "Ok" || !data.routes || !data.routes.length) {
      return null;
    }
    const route = data.routes[0];
    const distanceKm = route.distance / 1000;
    // geojson coords are [lon, lat]
    const coords = route.geometry.coordinates;
    const points = coords.map((c: [number, number]) => ({ lat: c[1], lon: c[0] }));
    return { distanceKm, points };
  } catch {
    return null;
  }
}
