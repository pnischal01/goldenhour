import { env } from '../config/env.js';

/**
 * Haversine distance in kilometers between two [lng, lat] points.
 */
export function haversineKm([lng1, lat1], [lng2, lat2]) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Labelled distance-based ETA fallback (assuming average urban emergency speed ~35 km/h).
 */
export function buildDistanceFallback(fromCoords, toCoords) {
  if (!fromCoords || !toCoords) return null;
  const km = haversineKm(fromCoords, toCoords);
  const minutes = Math.max(1, Math.round((km / 35) * 60));
  return {
    distanceKm: Number(km.toFixed(2)),
    etaMinutes: minutes,
    isEstimate: true,
    source: 'distance_fallback',
    geometry: [fromCoords, toCoords],
    label: `Estimated ~${minutes} min (${km.toFixed(1)} km, distance-based)`,
  };
}

const routeCache = new Map();
const MAX_CACHE_ENTRIES = 500;
let lastOsrmRequestAt = 0;

function roundCoord(val) {
  return Number(val).toFixed(4);
}

function makeCacheKey(fromCoords, toCoords) {
  return `${roundCoord(fromCoords[0])},${roundCoord(fromCoords[1])}->${roundCoord(
    toCoords[0]
  )},${roundCoord(toCoords[1])}`;
}

export function resetRoutingState() {
  routeCache.clear();
  lastOsrmRequestAt = 0;
}

/**
 * Server-side OSRM route lookup with caching, usage-policy throttling, timeout,
 * and automatic fallback to labelled distance-based estimation.
 */
export async function getRouteEstimate(fromCoords, toCoords, options = {}) {
  if (!fromCoords || !toCoords) return null;
  const fallback = buildDistanceFallback(fromCoords, toCoords);

  const osrmUrl = options.osrmUrl !== undefined ? options.osrmUrl : env.osrmUrl;
  const timeoutMs = options.timeoutMs ?? env.osrmTimeoutMs;
  const minIntervalMs = options.minIntervalMs ?? env.osrmMinIntervalMs;
  const cacheTtlMs = options.cacheTtlMs ?? env.osrmCacheTtlMs;
  const fetchFn = options.fetchImpl || globalThis.fetch;

  const key = makeCacheKey(fromCoords, toCoords);
  const now = Date.now();
  const cached = routeCache.get(key);
  if (cached && cached.expiresAt > now) {
    return { ...cached.value, cached: true };
  }

  if (!osrmUrl || typeof fetchFn !== 'function') {
    return fallback;
  }

  // Enforce usage-policy throttling between live OSRM requests
  if (now - lastOsrmRequestAt < minIntervalMs) {
    return { ...fallback, throttled: true };
  }
  lastOsrmRequestAt = now;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const base = osrmUrl.replace(/\/+$/, '');
    const url = `${base}/route/v1/driving/${fromCoords[0]},${fromCoords[1]};${toCoords[0]},${toCoords[1]}?overview=full&geometries=geojson`;
    const res = await fetchFn(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'GoldenHour-Dispatch-Simulation/1.0',
      },
    });

    if (!res.ok) {
      return fallback;
    }

    const data = await res.json();
    const route = data?.routes?.[0];
    if (data?.code !== 'Ok' || !route || typeof route.duration !== 'number') {
      return fallback;
    }

    const distanceKm = Number((route.distance / 1000).toFixed(2));
    const etaMinutes = Math.max(1, Math.round(route.duration / 60));
    const geometry =
      Array.isArray(route.geometry?.coordinates) && route.geometry.coordinates.length >= 2
        ? route.geometry.coordinates
        : [fromCoords, toCoords];

    const result = {
      distanceKm,
      etaMinutes,
      isEstimate: false,
      source: 'osrm',
      geometry,
      label: `Road route ~${etaMinutes} min (${distanceKm.toFixed(1)} km, OSRM)`,
    };

    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = routeCache.keys().next().value;
      routeCache.delete(oldestKey);
    }
    routeCache.set(key, { value: result, expiresAt: Date.now() + cacheTtlMs });

    return result;
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
