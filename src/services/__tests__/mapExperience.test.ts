import { describe, expect, test } from 'bun:test';
import { coordinatePlace, searchPlaces } from '../geocodingService';
import { calculateRoutes } from '../routingService';
import { parseCoordinateInput } from '../../utils/formatters';
import { addWaypointStop, resolveWaypoints } from '../../utils/waypoints';
import { buildUrlQuery, parseUrlState } from '../../utils/urlSync';
import { trackPositionOnRoute } from '../../utils/navigationTracker';
import type { RouteOption, Waypoint } from '../../types/map';

const a = coordinatePlace('10.779, 106.7')!;
const b = coordinatePlace('10.775, 106.702')!;
const confirmed: Waypoint[] = [a, b].map(place => ({ id: place.id, label: place.name, place }));

describe('local coordinate search', () => {
  test('accepts Vietnamese decimal commas and Unicode minus', () => {
    expect(parseCoordinateInput('12,40104; 108,35587')).toEqual({ lat: 12.40104, lng: 108.35587 });
    expect(parseCoordinateInput('−12,40104 +108,35587')).toEqual({ lat: -12.40104, lng: 108.35587 });
  });

  test('rejects invalid minutes, seconds and out-of-range points', () => {
    for (const invalid of ['21°60′00″N 105°51′00″E', '21°00′00″N 105°51′60″E', '91, 30', '10, 181']) {
      expect(coordinatePlace(invalid)).toBeNull();
    }
  });

  test('resolves DMS directions, map pins and pasted coordinates without a network', async () => {
    const dms = coordinatePlace('21°30′00″S 105°15′00″W');
    expect(dms).toMatchObject({ lat: -21.5, lng: -105.25 });
    expect(coordinatePlace('https://maps.google.com/@1,2,15z/data=!3d10.779!4d106.7')).toMatchObject({ lat: a.lat, lng: a.lng, id: a.id });
    expect(await searchPlaces('10.779,106.7')).toEqual([a]);
  });

  test('suggestions never send keystrokes to Nominatim', async () => {
    const original = globalThis.fetch;
    const calls: string[] = [];
    try {
      globalThis.fetch = (async (url: string) => {
        calls.push(String(url));
        return Response.json({ features: [] });
      }) as typeof fetch;
      await searchPlaces('test local autocomplete', a, undefined, undefined, 'suggest');
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every(url => url.includes('photon'))).toBe(true);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('directions', () => {
  test('a new blank destination invalidates an existing two-point route', () => {
    expect(resolveWaypoints(confirmed)).toEqual(confirmed);
    expect(resolveWaypoints(addWaypointStop(confirmed, { id: 'c', label: '', place: null }))).toEqual([]);
  });

  test('an unconfirmed intermediate stop is never silently skipped', () => {
    const stop = { id: 'c', label: 'Đà Nẵng', place: null };
    expect(resolveWaypoints([confirmed[0], stop, confirmed[1]])).toEqual([]);
    expect(resolveWaypoints([stop, ...confirmed])).toEqual([]);
  });

  test('preserves both road preferences in a shared or saved driving route', () => {
    const directions = { mode: 'driving' as const, waypoints: [a, b], avoidTolls: true, avoidHighways: true };
    const state = parseUrlState(buildUrlQuery({ directions }));
    expect(state.directions?.avoidTolls).toBe(true);
    expect(state.directions?.avoidHighways).toBe(true);
    expect(buildUrlQuery(state)).toEqual(buildUrlQuery({ directions }));
    expect(buildUrlQuery({ directions: { ...directions, mode: 'walking' } })).not.toContain('notoll');
  });

  test('car route fallback name, cache separation, toll preference and turn icons', async () => {
    const original = globalThis.fetch;
    const bodies: any[] = [];
    const trip = {
      summary: { length: 1, time: 60, has_toll: true, has_highway: false },
      legs: [{ shape: '????_pR_pR', maneuvers: [
        { type: 1, instruction: 'Đi thẳng', length: 0.5, time: 30, begin_shape_index: 0 },
        { type: 10, instruction: 'Rẽ phải', length: 0.5, time: 30, begin_shape_index: 1 },
        { type: 4, instruction: 'Đến nơi', length: 0, time: 0, begin_shape_index: 2 },
      ] }],
    };
    try {
      globalThis.fetch = (async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        const alternate = { ...trip, summary: { ...trip.summary, time: 120, has_toll: false } };
        return Response.json({ trip, alternates: [{ trip: alternate }] });
      }) as typeof fetch;
      const routes = await calculateRoutes([a, b], 'driving');
      expect(routes[0].summary).toBe('Tuyến ô tô');
      expect(routes[0].steps.map(s => s.iconType)).toEqual(['depart', 'right', 'arrive']);
      const preferred = await calculateRoutes([a, b], 'driving', undefined, { avoidTolls: true });
      expect(bodies).toHaveLength(2);
      expect(bodies[1].costing_options.auto.use_tolls).toBe(0);
      expect(preferred[0].hasToll).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('navigation progress', () => {
  const route: RouteOption = {
    id: 'curve', summary: 'Curve', distance: 500, duration: 120,
    coordinates: [[0, 0], [0, 0.001], [0.001, 0.001], [0.001, 0.002]],
    bounds: [[0, 0], [0.001, 0.002]],
    steps: [
      { id: 'a', instruction: 'Đi thẳng', roadName: '', distance: 222, duration: 60,
        location: { lat: 0, lng: 0 }, iconType: 'depart', legIndex: 0 },
      { id: 'b', instruction: 'Rẽ phải', roadName: '', distance: 111, duration: 60,
        location: { lat: 0.001, lng: 0.001 }, iconType: 'right', legIndex: 0 },
    ],
  };

  test('uses the travelled path, not the straight-line distance to a turn', () => {
    const start = trackPositionOnRoute({ lat: 0, lng: 0 }, route);
    expect(start.distanceToNextStep).toBeCloseTo(222.39, 1);
    expect(start.remainingDuration).toBeCloseTo(120);
  });

  test('does not announce arrival when GPS projects onto a distant endpoint', () => {
    const far = trackPositionOnRoute({ lat: 0.003, lng: 0.002 }, route);
    expect(far.isOffRoute).toBe(true);
    expect(far.isArrived).toBe(false);
    expect(trackPositionOnRoute({ lat: 0.001, lng: 0.002 }, route).isArrived).toBe(true);
  });
});
