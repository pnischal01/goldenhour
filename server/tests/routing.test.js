import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getRouteEstimate, resetRoutingState } from '../src/services/routingService.js';

describe('Phase 3: Server-Side OSRM Road Routing, Caching, Throttling & Fallback', () => {
  beforeEach(() => {
    resetRoutingState();
  });

  it('returns OSRM road route and geometry when OSRM responds OK', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 3500,
            duration: 420,
            geometry: {
              type: 'LineString',
              coordinates: [
                [83.3065, 17.7285],
                [83.308, 17.72],
                [83.3046, 17.7072],
              ],
            },
          },
        ],
      }),
    });

    const route = await getRouteEstimate([83.3065, 17.7285], [83.3046, 17.7072], {
      osrmUrl: 'https://mock-osrm.local',
      minIntervalMs: 1000,
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(route.source).toBe('osrm');
    expect(route.isEstimate).toBe(false);
    expect(route.distanceKm).toBe(3.5);
    expect(route.etaMinutes).toBe(7);
    expect(route.geometry).toHaveLength(3);
    expect(route.label).toContain('OSRM');

    // Second call within TTL hits cache without calling fetch again
    const cachedRoute = await getRouteEstimate([83.30651, 17.72851], [83.30461, 17.70721], {
      osrmUrl: 'https://mock-osrm.local',
      minIntervalMs: 1000,
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cachedRoute.cached).toBe(true);
    expect(cachedRoute.source).toBe('osrm');
  });

  it('throttles rapid distinct requests within minIntervalMs and falls back to labelled distance estimate', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [{ distance: 2000, duration: 240, geometry: { coordinates: [[83.3, 17.7], [83.31, 17.71]] } }],
      }),
    });

    const first = await getRouteEstimate([83.3, 17.7], [83.31, 17.71], {
      osrmUrl: 'https://mock-osrm.local',
      minIntervalMs: 5000,
      fetchImpl: fetchMock,
    });
    expect(first.source).toBe('osrm');

    // Immediate different request is throttled -> distance fallback
    const second = await getRouteEstimate([83.32, 17.72], [83.35, 17.75], {
      osrmUrl: 'https://mock-osrm.local',
      minIntervalMs: 5000,
      fetchImpl: fetchMock,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second.source).toBe('distance_fallback');
    expect(second.throttled).toBe(true);
    expect(second.isEstimate).toBe(true);
    expect(second.label).toContain('distance-based');
  });

  it('falls back to labelled distance-based estimate on OSRM timeout or HTTP error', async () => {
    const errFetch = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    const res1 = await getRouteEstimate([83.3065, 17.7285], [83.3046, 17.7072], {
      osrmUrl: 'https://mock-osrm.local',
      minIntervalMs: 0,
      fetchImpl: errFetch,
    });
    expect(res1.source).toBe('distance_fallback');
    expect(res1.isEstimate).toBe(true);
    expect(res1.label).toContain('distance-based');

    const timeoutFetch = vi.fn().mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted')));
        })
    );
    const res2 = await getRouteEstimate([83.3065, 17.7285], [83.3175, 17.7645], {
      osrmUrl: 'https://mock-osrm.local',
      timeoutMs: 30,
      minIntervalMs: 0,
      fetchImpl: timeoutFetch,
    });
    expect(res2.source).toBe('distance_fallback');
    expect(res2.isEstimate).toBe(true);
  });
});
