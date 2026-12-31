import { describe, test, expect } from 'bun:test';
import { smoothGpsFix } from '../../hooks/useLiveTracking';
import { snapFixToRoute, updateOffRouteStreak } from '../../utils/navigationTracker';
import { analyzeRouteTolls, VEHICLE_TOLL_GROUPS } from '../tollService';
import { estimateTrafficAdjustedEta } from '../../utils/trafficEta';
import { collectCorridorTiles, latLngToTile } from '../../utils/offlineTiles';
import { VN_CURATED_CAMERAS } from '../../data/vnCameras';
import { resolveProxyTarget, TtlLruCache } from '../../../server-proxy-utils.mjs';
import type { CommunityReport, LiveGpsFix, NavigationProgress, RouteOption } from '../../types/map';

describe('smoothGpsFix', () => {
  test('rejects noisy teleport spikes and smooths position, speed, and 355->5 heading', () => {
    const prev: LiveGpsFix = {
      lat: 21.0285,
      lng: 105.8542,
      speedKmh: 40,
      heading: 355,
      accuracy: 10,
      timestamp: 1000,
    };

    const spike: LiveGpsFix = {
      lat: 21.0485, // ~2.2 km away in 1 second
      lng: 105.8542,
      speedKmh: 100,
      heading: 0,
      accuracy: 80,
      timestamp: 2000,
    };
    expect(smoothGpsFix(prev, spike)).toBeNull();

    const valid: LiveGpsFix = {
      lat: 21.0286,
      lng: 105.8542,
      speedKmh: 50,
      heading: 5,
      accuracy: 12,
      timestamp: 2000,
    };
    const smoothed = smoothGpsFix(prev, valid);
    expect(smoothed).not.toBeNull();
    expect(smoothed!.lat).toBeGreaterThan(prev.lat);
    expect(smoothed!.lat).toBeLessThan(valid.lat);
    expect(smoothed!.speedKmh).toBeCloseTo(43.5, 1);
    expect(smoothed!.heading!).toBeGreaterThan(355);
  });
});

describe('snapFixToRoute and updateOffRouteStreak', () => {
  const fix: LiveGpsFix = {
    lat: 21.0,
    lng: 105.8002,
    speedKmh: 36,
    heading: 0,
    accuracy: 10,
    timestamp: 5000,
  };
  const onRoute: NavigationProgress = {
    snappedPoint: { lat: 21.0, lng: 105.8 },
    nearestCoordIndex: 0,
    distanceFromRoute: 20,
    remainingDistance: 500,
    remainingDuration: 60,
    currentStepIndex: 0,
    distanceToNextStep: 200,
    isArrived: false,
    isOffRoute: false,
  };

  test('snaps only when on-route and within maxSnapMeters', () => {
    const snapped = snapFixToRoute(fix, onRoute, 35);
    expect(snapped.lat).toBe(21.0);
    expect(snapped.lng).toBe(105.8);

    const far = snapFixToRoute(fix, { ...onRoute, distanceFromRoute: 50 }, 35);
    expect(far.lng).toBe(105.8002);

    const off = snapFixToRoute(fix, { ...onRoute, isOffRoute: true }, 35);
    expect(off.lng).toBe(105.8002);
  });

  test('requires 3 consecutive off-route ticks or >120m accurate jump and ignores >50m accuracy', () => {
    const off: NavigationProgress = { ...onRoute, isOffRoute: true, distanceFromRoute: 80 };
    expect(updateOffRouteStreak(2, off, 80)).toEqual({ streak: 2, shouldReroute: false });
    expect(updateOffRouteStreak(0, off, 15)).toEqual({ streak: 1, shouldReroute: false });
    expect(updateOffRouteStreak(1, off, 15)).toEqual({ streak: 2, shouldReroute: false });
    expect(updateOffRouteStreak(2, off, 15)).toEqual({ streak: 3, shouldReroute: true });
    expect(updateOffRouteStreak(0, onRoute, 10)).toEqual({ streak: 0, shouldReroute: false });

    const bigOff: NavigationProgress = { ...onRoute, isOffRoute: true, distanceFromRoute: 150 };
    expect(updateOffRouteStreak(0, bigOff, 20)).toEqual({ streak: 1, shouldReroute: true });
  });
});

describe('expanded tollService vehicle groups', () => {
  test('scales tolls across groups 1-5 and detects newly added BOT plazas', () => {
    expect(VEHICLE_TOLL_GROUPS.map((g) => g.group)).toEqual([1, 2, 3, 4, 5]);

    const haiVanRoute: RouteOption = {
      id: 'hai_van',
      summary: 'Hầm Hải Vân',
      distance: 15_000,
      duration: 1200,
      coordinates: [
        [16.225, 108.1082],
        [16.2152, 108.1082],
        [16.195, 108.1082],
      ],
      bounds: [
        [16.195, 108.1],
        [16.225, 108.12],
      ],
      steps: [],
    };
    const g1 = analyzeRouteTolls(haiVanRoute, [], 1);
    const g5 = analyzeRouteTolls(haiVanRoute, [], 5);
    expect(g1[0]?.feeVnd).toBe(70_000);
    expect(g5[0]?.feeVnd).toBe(245_000);
    expect(g5[0]?.feeNote).toContain('Nhóm 5');
  });
});

describe('estimateTrafficAdjustedEta', () => {
  const route: RouteOption = {
    id: 'eta_test',
    summary: 'Phố Huế',
    distance: 5000,
    duration: 1000,
    coordinates: [
      [21.02, 105.85],
      [21.03, 105.85],
    ],
    bounds: [
      [21.02, 105.85],
      [21.03, 105.85],
    ],
    steps: [],
  };

  test('applies rush hour multiplier at 08:00 VN time vs off-peak 13:00 VN time and incident delay', () => {
    // 2026-12-30 01:00 UTC == 08:00 UTC+7 (Wednesday morning rush)
    const rush = estimateTrafficAdjustedEta(route, 'driving', [], new Date('2026-12-30T01:00:00Z'));
    expect(rush.isRushHour).toBe(true);
    expect(rush.minSeconds).toBe(1150);
    expect(rush.maxSeconds).toBe(1350);

    // 2026-12-30 06:00 UTC == 13:00 UTC+7 (off-peak)
    const offPeak = estimateTrafficAdjustedEta(route, 'driving', [], new Date('2026-12-30T06:00:00Z'));
    expect(offPeak.isRushHour).toBe(false);
    expect(offPeak.minSeconds).toBe(1000);
    expect(offPeak.maxSeconds).toBe(1000);

    const jam: CommunityReport = {
      id: 'rep_1',
      authorUid: 'u1',
      authorName: 'Tài xế',
      kind: 'traffic_jam',
      severity: 'high',
      lat: 21.025,
      lng: 105.8501,
      note: 'Ùn tắc',
      speedLimit: 0,
      confirmedBy: ['u1'],
      confirmCount: 1,
      resolvedBy: [],
      resolveCount: 0,
      status: 'active',
      createdAtMs: Date.parse('2026-12-30T05:50:00Z'),
      expiresAtMs: Date.parse('2026-12-30T08:00:00Z'),
    };
    const withJam = estimateTrafficAdjustedEta(route, 'driving', [jam], new Date('2026-12-30T06:00:00Z'));
    expect(withJam.corridorIncidents.length).toBe(1);
    expect(withJam.incidentDelaySeconds).toBe(480);
    expect(withJam.maxSeconds).toBe(1480);
  });
});

describe('offlineTiles and VN_CURATED_CAMERAS', () => {
  test('computes slippy tiles and respects max tile cap', () => {
    const t = latLngToTile(21.0285, 105.8542, 12);
    expect(t.x).toBeGreaterThan(3200);
    expect(t.y).toBeGreaterThan(1700);

    const tiles = collectCorridorTiles(
      [
        [21.0, 105.8],
        [20.8, 106.7],
      ],
      [11, 12, 13, 14],
      6,
    );
    expect(tiles.length).toBeLessThanOrEqual(6);
    expect(tiles[0]?.url).toContain('https://tile.openstreetmap.org/');
  });

  test('curated VN cameras dataset has unique IDs and valid Vietnam coordinates', () => {
    expect(VN_CURATED_CAMERAS.length).toBeGreaterThanOrEqual(40);
    const ids = new Set(VN_CURATED_CAMERAS.map((c) => c.id));
    expect(ids.size).toBe(VN_CURATED_CAMERAS.length);
    for (const cam of VN_CURATED_CAMERAS) {
      expect(cam.kind).toBe('camera');
      expect(cam.lat).toBeGreaterThanOrEqual(8);
      expect(cam.lat).toBeLessThanOrEqual(24);
      expect(cam.lng).toBeGreaterThanOrEqual(102);
      expect(cam.lng).toBeLessThanOrEqual(110);
    }
  });
});

describe('server-proxy-utils', () => {
  test('allowlists valid proxy endpoints and blocks SSRF attempts', () => {
    expect(resolveProxyTarget('POST', '/api/valhalla/route')?.urls[0]).toBe(
      'https://valhalla1.openstreetmap.de/route',
    );
    expect(resolveProxyTarget('POST', '/api/overpass')?.urls.length).toBeGreaterThanOrEqual(2);
    expect(
      resolveProxyTarget('GET', '/api/osrm/driving-de/105.8,21.0;105.9,21.1', '?overview=full')?.urls[0],
    ).toContain('https://routing.openstreetmap.de/routed-car/route/v1/driving/');

    // SSRF & unknown routes rejected
    expect(resolveProxyTarget('GET', '/api/evil/http://169.254.169.254')).toBeNull();
    expect(resolveProxyTarget('GET', '/api/osrm/driving-de/../admin')).toBeNull();
    expect(resolveProxyTarget('GET', '/api/osrm/driving-de/user@evil.com')).toBeNull();
    expect(resolveProxyTarget('GET', '/api/valhalla/route')).toBeNull();
  });

  test('TtlLruCache evicts oldest entries and honors TTL expiry', () => {
    const cache = new TtlLruCache(2);
    cache.set('a', 1, 1000, 0);
    cache.set('b', 2, 1000, 0);
    expect(cache.get('a', 100)).toBe(1); // touch 'a' so 'b' is oldest
    cache.set('c', 3, 1000, 200);
    expect(cache.get('b', 250)).toBeUndefined();
    expect(cache.get('a', 250)).toBe(1);
    expect(cache.get('a', 1200)).toBeUndefined(); // expired
  });
});
