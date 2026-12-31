import { describe, test, expect } from 'bun:test';
import { translateManeuver } from '../maneuverTranslator';
import {
  computeBearing,
  computePolylineLength,
  formatDistance,
  formatDuration,
  formatEta,
  haversineDistance,
  parseCoordinateInput,
} from '../../utils/formatters';
import { buildUrlQuery, parseUrlState } from '../../utils/urlSync';
import { decodePolyline6 } from '../../utils/polyline';
import { parseOsmMaxspeed } from '../speedLimitService';
import {
  filterSignsAlongRoute,
  interpolateAlongRoute,
  trackPositionOnRoute,
} from '../../utils/navigationTracker';
import {
  buildMapLibreStyle,
  computeRouteLookaheadBearing,
  getCamera3DPreset,
  mobileSheetPadding,
  NAV_ZOOM_HOLD_MS,
  resolveNavigationZoom,
  resolveTravelHeading,
  shortestAngleDelta,
  stepSmoothNavCamera,
} from '../../utils/camera3d';
import { parseCustomCameraGeoJson } from '../../utils/customCameras';
import { analyzeRouteTolls, formatVnd } from '../tollService';
import { classifyGeolocationError } from '../../hooks/useGeolocation';
import {
  addWaypointStop,
  moveWaypointBy,
  removeWaypointAt,
  reorderWaypoints,
} from '../../utils/waypoints';
import {
  detectNearbyIntent,
  expandVietnameseQuery,
  parseSmartLocationInput,
  rankAndDedupePlaces,
  searchPopularVietnamPlaces,
  stripVietnameseDiacritics,
} from '../geocodingService';
import type { Place, RouteOption, SpeedSign, Waypoint } from '../../types/map';

describe('translateManeuver', () => {
  test('translates depart with bearing and road name', () => {
    const res = translateManeuver({
      name: 'Đường Đinh Tiên Hoàng',
      distance: 120,
      duration: 20,
      maneuver: { type: 'depart', bearing_after: 90, location: [105.854, 21.028] },
    });
    expect(res.iconType).toBe('depart');
    expect(res.instruction).toBe('Xuất phát về hướng Đông trên Đường Đinh Tiên Hoàng');
  });

  test('translates turns and uturn', () => {
    const left = translateManeuver({
      name: 'Phố Hai Bà Trưng',
      distance: 200,
      duration: 30,
      maneuver: { type: 'turn', modifier: 'left', location: [105.85, 21.02] },
    });
    expect(left.iconType).toBe('left');
    expect(left.instruction).toBe('Rẽ trái vào Phố Hai Bà Trưng');

    const uturn = translateManeuver({
      name: 'Đường Giải Phóng',
      distance: 100,
      duration: 20,
      maneuver: { type: 'turn', modifier: 'uturn', location: [105.84, 20.99] },
    });
    expect(uturn.iconType).toBe('uturn');
    expect(uturn.instruction).toBe('Quay đầu trên Đường Giải Phóng');
  });

  test('translates roundabout with exit number', () => {
    const res = translateManeuver({
      name: 'Đường Nguyễn Chí Thanh',
      rotary_name: 'Láng Hạ',
      distance: 80,
      duration: 15,
      maneuver: { type: 'roundabout', exit: 2, location: [105.81, 21.02] },
    });
    expect(res.iconType).toBe('roundabout-straight');
    expect(res.roundaboutExit).toBe(2);
    expect(res.instruction).toBe(
      'Vào vòng xuyến Láng Hạ, rẽ ra ở lối thoát thứ 2 vào Đường Nguyễn Chí Thanh',
    );
  });

  test('translates arrive and ferry mode', () => {
    const intermediate = translateManeuver(
      {
        name: '',
        distance: 0,
        duration: 0,
        maneuver: { type: 'arrive', modifier: 'right', location: [105.84, 21.03] },
      },
      { isIntermediateArrival: true, stopNumber: 1 },
    );
    expect(intermediate.instruction).toBe('Đến điểm dừng 1, điểm nằm ở bên phải');

    const ferry = translateManeuver({
      name: 'Phà Cát Lái',
      mode: 'ferry',
      distance: 600,
      duration: 300,
      maneuver: { type: 'turn', modifier: 'straight', location: [106.79, 10.76] },
    });
    expect(ferry.iconType).toBe('ferry');
    expect(ferry.instruction).toBe('Đi phà theo tuyến Phà Cát Lái');
  });
});

describe('formatters', () => {
  test('formatDistance and formatDuration', () => {
    expect(formatDistance(420.4)).toBe('420 m');
    expect(formatDistance(1540)).toBe('1,5 km');
    expect(formatDistance(12400)).toBe('12 km');
    expect(formatDuration(25)).toBe('< 1 phút');
    expect(formatDuration(900)).toBe('15 phút');
    expect(formatDuration(5400)).toBe('1 giờ 30 phút');
  });

  test('formatEta formats HH:mm properly', () => {
    const base = new Date(2026, 0, 1, 14, 10, 0).getTime();
    expect(formatEta(1500, base)).toBe('14:35');
  });

  test('parseCoordinateInput, haversineDistance, polyline length, bearing', () => {
    expect(parseCoordinateInput('21.0285, 105.8542')).toEqual({ lat: 21.0285, lng: 105.8542 });
    expect(parseCoordinateInput('95.0, 105.0')).toBeNull();
    const d = haversineDistance({ lat: 21.0285, lng: 105.8542 }, { lat: 10.7769, lng: 106.7009 });
    expect(d).toBeGreaterThan(1_100_000);
    expect(d).toBeLessThan(1_200_000);

    const polyLen = computePolylineLength([
      { lat: 21.0, lng: 105.8 },
      { lat: 21.001, lng: 105.8 },
      { lat: 21.002, lng: 105.8 },
    ]);
    expect(polyLen).toBeGreaterThan(215);
    expect(polyLen).toBeLessThan(230);

    const northBearing = computeBearing(
      { lat: 21.0, lng: 105.8 },
      { lat: 21.01, lng: 105.8 },
    );
    expect(northBearing).toBeCloseTo(0, 0);

    const eastBearing = computeBearing(
      { lat: 21.0, lng: 105.8 },
      { lat: 21.0, lng: 105.81 },
    );
    expect(eastBearing).toBeCloseTo(90, 0);
  });
});

describe('urlSync round-trip', () => {
  test('supports motorcycle mode in shared route links', () => {
    const query = buildUrlQuery({
      lat: 21.03,
      lng: 105.84,
      zoom: 13.5,
      layer: 'satellite',
      directions: {
        mode: 'motorcycle',
        waypoints: [
          { lat: 21.028511, lng: 105.854165, name: 'Hồ Hoàn Kiếm' },
          { lat: 20.91, lng: 105.915, name: 'Ecopark' },
        ],
      },
    });
    const parsed = parseUrlState(query);
    expect(parsed.layer).toBe('satellite');
    expect(parsed.directions?.mode).toBe('motorcycle');
    expect(parsed.directions?.waypoints.length).toBe(2);
    expect(parsed.directions?.waypoints[1].name).toBe('Ecopark');
  });
});

describe('decodePolyline6', () => {
  test('decodes precision-6 encoded coordinates accurately', () => {
    // Encode [21.0285, 105.8542] -> [21.0295, 105.8552]
    const encode6 = (pts: [number, number][]) => {
      const encVal = (v: number) => {
        let n = v < 0 ? ~(v << 1) : v << 1;
        let out = '';
        while (n >= 0x20) {
          out += String.fromCharCode((0x20 | (n & 0x1f)) + 63);
          n >>= 5;
        }
        return out + String.fromCharCode(n + 63);
      };
      let prevLat = 0;
      let prevLng = 0;
      let s = '';
      for (const [lat, lng] of pts) {
        const iLat = Math.round(lat * 1e6);
        const iLng = Math.round(lng * 1e6);
        s += encVal(iLat - prevLat) + encVal(iLng - prevLng);
        prevLat = iLat;
        prevLng = iLng;
      }
      return s;
    };

    const sample: [number, number][] = [
      [21.0285, 105.8542],
      [21.0295, 105.8552],
    ];
    const decoded = decodePolyline6(encode6(sample));
    expect(decoded.length).toBe(2);
    expect(decoded[0][0]).toBeCloseTo(21.0285, 5);
    expect(decoded[0][1]).toBeCloseTo(105.8542, 5);
    expect(decoded[1][0]).toBeCloseTo(21.0295, 5);
    expect(decoded[1][1]).toBeCloseTo(105.8552, 5);
  });
});

describe('parseOsmMaxspeed', () => {
  test('parses numeric, unit, Vietnam implicit, and mph speed limits', () => {
    expect(parseOsmMaxspeed('50')).toBe(50);
    expect(parseOsmMaxspeed('60 km/h')).toBe(60);
    expect(parseOsmMaxspeed('VN:urban')).toBe(50);
    expect(parseOsmMaxspeed('VN:rural')).toBe(80);
    expect(parseOsmMaxspeed('VN:motorway')).toBe(100);
    expect(parseOsmMaxspeed('40 mph')).toBe(64);
    expect(parseOsmMaxspeed('none')).toBeNull();
    expect(parseOsmMaxspeed('signals')).toBeNull();
    expect(parseOsmMaxspeed('invalid')).toBeNull();
  });
});

describe('navigationTracker', () => {
  const sampleRoute: RouteOption = {
    id: 'test_route',
    summary: 'Đường thử nghiệm',
    distance: 444,
    duration: 40,
    coordinates: [
      [21.0, 105.8],
      [21.002, 105.8],
      [21.004, 105.8],
    ],
    bounds: [
      [21.0, 105.8],
      [21.004, 105.8],
    ],
    steps: [
      {
        id: 's0',
        instruction: 'Xuất phát',
        roadName: 'A',
        distance: 222,
        duration: 20,
        location: { lat: 21.0, lng: 105.8 },
        iconType: 'depart',
        legIndex: 0,
      },
      {
        id: 's1',
        instruction: 'Đi thẳng',
        roadName: 'A',
        distance: 222,
        duration: 20,
        location: { lat: 21.002, lng: 105.8 },
        iconType: 'straight',
        legIndex: 0,
      },
      {
        id: 's2',
        instruction: 'Đến nơi',
        roadName: 'A',
        distance: 0,
        duration: 0,
        location: { lat: 21.004, lng: 105.8 },
        iconType: 'arrive',
        legIndex: 0,
      },
    ],
  };

  test('tracks on-route progress, off-route deviation, and arrival', () => {
    const mid = trackPositionOnRoute({ lat: 21.001, lng: 105.80005 }, sampleRoute);
    expect(mid.isOffRoute).toBe(false);
    expect(mid.isArrived).toBe(false);
    expect(mid.remainingDistance).toBeGreaterThan(300);
    expect(mid.currentStepIndex).toBe(1);

    const off = trackPositionOnRoute({ lat: 21.001, lng: 105.802 }, sampleRoute);
    expect(off.isOffRoute).toBe(true);
    expect(off.distanceFromRoute).toBeGreaterThan(150);

    const end = trackPositionOnRoute({ lat: 21.004, lng: 105.8 }, sampleRoute);
    expect(end.isArrived).toBe(true);
    expect(end.remainingDistance).toBeLessThan(5);
  });

  test('interpolates position and heading along route for simulation', () => {
    const start = interpolateAlongRoute(sampleRoute.coordinates, 0);
    expect(start.done).toBe(false);
    expect(start.heading).toBeCloseTo(0, 0);

    const halfway = interpolateAlongRoute(sampleRoute.coordinates, 222);
    expect(halfway.done).toBe(false);
    expect(halfway.point.lat).toBeCloseTo(21.002, 3);

    const finished = interpolateAlongRoute(sampleRoute.coordinates, 1000);
    expect(finished.done).toBe(true);
    expect(finished.point.lat).toBeCloseTo(21.004, 4);
  });

  test('filterSignsAlongRoute keeps only corridor alerts ahead of vehicle', () => {
    const signs: SpeedSign[] = [
      { id: 'on_limit', lat: 21.001, lng: 105.8001, speedLimit: 50, kind: 'maxspeed' },
      { id: 'on_light', lat: 21.003, lng: 105.80005, speedLimit: null, kind: 'traffic_light' },
      { id: 'on_cam', lat: 21.0035, lng: 105.8002, speedLimit: 60, kind: 'camera' },
      { id: 'off_parallel', lat: 21.002, lng: 105.8015, speedLimit: 40, kind: 'maxspeed' },
      { id: 'passed_behind', lat: 21.0001, lng: 105.8, speedLimit: 50, kind: 'maxspeed' },
    ];

    const full = filterSignsAlongRoute(signs, sampleRoute);
    expect(full.map((s) => s.id)).toEqual(['on_limit', 'on_light', 'on_cam', 'passed_behind']);

    const ahead = filterSignsAlongRoute(signs, sampleRoute, { fromCoordIndex: 2 });
    expect(ahead.map((s) => s.id)).toEqual(['on_light', 'on_cam']);
  });
});

describe('camera3d and heading-up / 30s zoom hold', () => {
  test('shortestAngleDelta wraps cleanly across 0/360', () => {
    expect(shortestAngleDelta(355, 5)).toBeCloseTo(10, 5);
    expect(shortestAngleDelta(5, 355)).toBeCloseTo(-10, 5);
    expect(shortestAngleDelta(90, 90)).toBeCloseTo(0, 5);
  });

  test('getCamera3DPreset supports 2D heading-up, North-Up, 3D-3, and 3D-1', () => {
    const nav2d = getCamera3DPreset('2d', {
      isNavigating: true,
      heading: 120,
      followHeading: true,
    });
    expect(nav2d.pitch).toBe(0);
    expect(nav2d.bearing).toBe(120);

    const northUp = getCamera3DPreset('3d-third', {
      isNavigating: true,
      heading: 120,
      followHeading: false,
    });
    expect(northUp.bearing).toBe(0);
    expect(northUp.pitch).toBe(62);

    const fp = getCamera3DPreset('3d-first', {
      isNavigating: true,
      heading: 45,
      followHeading: true,
    });
    expect(fp.pitch).toBe(78);
    expect(fp.bearing).toBe(45);
  });

  test('buildMapLibreStyle omits watermarked legacy tile host, restricts street overlay to minzoom 16, and uses globe projection', () => {
    const legacyHost = ['carto', 'cdn'].join('');
    const sat = buildMapLibreStyle('satellite', true);
    expect(typeof sat).toBe('object');
    if (typeof sat === 'object') {
      expect(JSON.stringify(sat).toLowerCase()).not.toContain(legacyHost);
      expect(sat.projection?.type).toBe('globe');
      const transportLayer = sat.layers.find((l) => l.id === 'satellite-street-labels');
      expect(transportLayer?.minzoom).toBe(16);
    }

    const dark = buildMapLibreStyle('dark', false);
    expect(typeof dark).toBe('object');
    if (typeof dark === 'object') {
      expect(JSON.stringify(dark).toLowerCase()).not.toContain(legacyHost);
      expect(dark.projection?.type).toBe('globe');
    }
  });

  test('resolveNavigationZoom holds user zoom for 30s then returns default', () => {
    const base = 1_000_000;
    const holdUntil = base + NAV_ZOOM_HOLD_MS;
    const held = resolveNavigationZoom(17.4, 14.2, holdUntil, base + 5_000);
    expect(held.holding).toBe(true);
    expect(held.zoom).toBe(14.2);
    expect(held.remainingSeconds).toBe(25);

    const expired = resolveNavigationZoom(17.4, 14.2, holdUntil, base + 30_001);
    expect(expired.holding).toBe(false);
    expect(expired.zoom).toBe(17.4);
    expect(expired.remainingSeconds).toBe(0);
  });

  test('computeRouteLookaheadBearing and resolveTravelHeading pick natural travel orientation', () => {
    const bearing = computeRouteLookaheadBearing(
      [
        [21.0, 105.8],
        [21.0, 105.801],
      ],
      0,
    );
    expect(bearing).not.toBeNull();
    expect(bearing!).toBeCloseTo(90, 0);

    // Moving fast -> GPS heading wins over compass
    expect(
      resolveTravelHeading({
        gpsHeading: 180,
        speedKmh: 35,
        deviceHeading: 20,
        routeBearing: 90,
        isSimulated: false,
      }),
    ).toBe(180);

    // Stopped -> device compass wins over stale GPS heading
    expect(
      resolveTravelHeading({
        gpsHeading: 180,
        speedKmh: 0,
        deviceHeading: 25,
        routeBearing: 90,
        isSimulated: false,
      }),
    ).toBe(25);

    // No GPS/compass -> route lookahead bearing fallback
    expect(
      resolveTravelHeading({
        gpsHeading: null,
        speedKmh: 0,
        deviceHeading: null,
        routeBearing: 90,
        isSimulated: false,
      }),
    ).toBe(90);
  });
});

describe('waypoints helpers', () => {
  const mk = (id: string, name?: string): Waypoint => ({
    id,
    label: name ?? '',
    place: name
      ? { id: `p_${id}`, name, address: name, lat: 21.0, lng: 105.8 }
      : null,
  });

  test('reorders origin, intermediate stop, and destination freely', () => {
    const list = [mk('a', 'A'), mk('b', 'Stop'), mk('c', 'B')];
    expect(reorderWaypoints(list, 2, 0).map((w) => w.id)).toEqual(['c', 'a', 'b']);
    expect(moveWaypointBy(list, 0, 1).map((w) => w.id)).toEqual(['b', 'a', 'c']);
    expect(moveWaypointBy(list, 2, -1).map((w) => w.id)).toEqual(['a', 'c', 'b']);
  });

  test('adds stops without scrambling filled destination and removes any stop cleanly', () => {
    const filled = [mk('a', 'A'), mk('b', 'B')];
    const appended = addWaypointStop(filled, mk('c'));
    expect(appended.map((w) => w.id)).toEqual(['a', 'b', 'c']);

    const withEmptyDest = [mk('a', 'A'), mk('b')];
    const inserted = addWaypointStop(withEmptyDest, mk('c'));
    expect(inserted.map((w) => w.id)).toEqual(['a', 'c', 'b']);

    // Can delete origin when > 2 waypoints
    expect(removeWaypointAt(appended, 'a').map((w) => w.id)).toEqual(['b', 'c']);
    // Clears slot instead of shrinking below 2
    const cleared = removeWaypointAt(filled, 'a');
    expect(cleared.length).toBe(2);
    expect(cleared[0].place).toBeNull();
  });
});

describe('smart Vietnamese place search helpers', () => {
  test('strips diacritics and expands common abbreviations', () => {
    expect(stripVietnameseDiacritics('Đường Đinh Tiên Hoàng')).toBe('duong dinh tien hoang');
    expect(expandVietnameseQuery('ĐH Bách Khoa TPHCM')).toContain('Đại học');
    expect(expandVietnameseQuery('ĐH Bách Khoa TPHCM')).toContain('Thành phố Hồ Chí Minh');
    expect(expandVietnameseQuery('BV Bạch Mai Q1')).toContain('Bệnh viện');
    expect(expandVietnameseQuery('BV Bạch Mai Q1')).toContain('Quận 1');
  });

  test('parses plain coords, Google Maps URLs, and DMS coordinates', () => {
    expect(parseSmartLocationInput('21.0285, 105.8542')).toEqual({
      lat: 21.0285,
      lng: 105.8542,
    });
    const gmUrl = parseSmartLocationInput(
      'https://www.google.com/maps/place/Test/@21.028511,105.854165,17z/data=!3d21.0290!4d105.8550',
    );
    expect(gmUrl?.lat).toBeCloseTo(21.029, 4);
    expect(gmUrl?.lng).toBeCloseTo(105.855, 4);

    const dms = parseSmartLocationInput(`21°01'42.6"N 105°51'15.0"E`);
    expect(dms?.lat).toBeCloseTo(21.0285, 3);
    expect(dms?.lng).toBeCloseTo(105.8542, 3);
  });

  test('detects nearby Vietnamese intent and matches curated landmarks instantly', () => {
    expect(detectNearbyIntent('cây xăng gần đây')?.categoryQuery).toBe('fuel');
    expect(detectNearbyIntent('quan ca phe quanh day')?.categoryQuery).toBe('cafe');
    expect(detectNearbyIntent('Hồ Hoàn Kiếm')).toBeNull();

    const hits = searchPopularVietnamPlaces('ho guom');
    expect(hits[0]?.name).toBe('Hồ Hoàn Kiếm');

    const airport = searchPopularVietnamPlaces('tsn');
    expect(airport[0]?.name).toContain('Tân Sơn Nhất');
  });

  test('ranks exact/local matches ahead and deduplicates overlapping places', () => {
    const places: Place[] = [
      { id: 'far', name: 'Quán Hoàn Kiếm', address: 'Paris, France', lat: 48.85, lng: 2.35 },
      {
        id: 'dup_short',
        name: 'Hồ Hoàn Kiếm',
        address: 'Hà Nội',
        lat: 21.02851,
        lng: 105.85416,
      },
      {
        id: 'vn_ho_hoan_kiem',
        name: 'Hồ Hoàn Kiếm',
        address: 'Phường Hàng Trống, Quận Hoàn Kiếm, Hà Nội, Việt Nam',
        lat: 21.02852,
        lng: 105.85417,
        category: 'Hồ / Sông',
      },
    ];
    const ranked = rankAndDedupePlaces(places, 'ho hoan kiem', {
      lat: 21.0285,
      lng: 105.8542,
    });
    expect(ranked.length).toBe(2);
    expect(ranked[0].id).toBe('vn_ho_hoan_kiem');
  });
});

describe('parseCustomCameraGeoJson', () => {
  test('parses valid cameras, validates maxspeed bounds, and deduplicates coordinates', () => {
    const raw = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [105.854165, 21.028511] },
          properties: { maxspeed: 60 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [105.854165, 21.028511] },
          properties: { maxspeed: 50 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [106.7009, 10.7769] },
          properties: { maxspeed: 220 },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [108.2022, 16.0544] },
          properties: { maxspeed: 5 },
        },
      ],
    });
    const parsed = parseCustomCameraGeoJson(raw);
    expect(parsed.length).toBe(3);
    expect(parsed[0].speedLimit).toBe(50);
    expect(parsed[0].kind).toBe('camera');
    expect(parsed[1].speedLimit).toBeUndefined();
    expect(parsed[2].speedLimit).toBeUndefined();
  });

  test('rejects invalid GeoJSON collections and coordinates', () => {
    expect(() => parseCustomCameraGeoJson('{"type":"FeatureCollection","features":[]}')).toThrow();
    expect(() => parseCustomCameraGeoJson('{"type":"Point","coordinates":[0,0]}')).toThrow();
    expect(() =>
      parseCustomCameraGeoJson(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [] } }],
        }),
      ),
    ).toThrow();
    expect(() =>
      parseCustomCameraGeoJson(
        JSON.stringify({
          type: 'FeatureCollection',
          features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [200, 21] } }],
        }),
      ),
    ).toThrow();
  });
});

describe('urlSync edge cases', () => {
  test('supports nohw=1, globe zoom 0.8, malformed percent encoding, and rejects >8 waypoints', () => {
    const query = buildUrlQuery({
      lat: 21.0,
      lng: 105.8,
      zoom: 0.8,
      layer: 'standard',
      directions: {
        mode: 'driving',
        avoidHighways: true,
        waypoints: [
          { lat: 21.0, lng: 105.8, name: 'Điểm A' },
          { lat: 20.8, lng: 106.7, name: 'Điểm B' },
        ],
      },
    });
    expect(query).toContain('nohw=1');
    const parsed = parseUrlState(query);
    expect(parsed.zoom).toBeCloseTo(0.8, 1);
    expect(parsed.directions?.avoidHighways).toBe(true);

    const malformed = parseUrlState('?wp=21.0,105.8;20.8,106.7&wpn=%25E0%25A4%25A|Hải%20Phòng');
    expect(malformed.directions?.waypoints[0].name).toBe('%E0%A4%A');
    expect(malformed.directions?.waypoints[1].name).toBe('Hải Phòng');

    const rawInvalid = parseUrlState('?wp=21.0,105.8;20.8,106.7&wpn=%E0%A4%A|B');
    expect(rawInvalid.directions?.waypoints[0].name.length).toBeGreaterThan(0);

    const ninePts = Array.from({ length: 9 }, (_, i) => `21.${i},105.${i}`).join(';');
    expect(parseUrlState(`?wp=${ninePts}`).directions).toBeUndefined();
  });
});

describe('mobileSheetPadding and stepSmoothNavCamera', () => {
  test('clamps mobile sheet padding for normal and short viewports', () => {
    expect(mobileSheetPadding(800)).toBe(436);
    expect(mobileSheetPadding(500)).toBe(345);
  });

  test('smoothly wraps bearing 355->5, respects lockZoom, and stops when converged', () => {
    const current = {
      lng: 105.8,
      lat: 21.0,
      bearing: 355,
      heading: 355,
      zoom: 14.5,
      pitch: 62,
      paddingTop: 200,
      paddingBottom: 96,
    };
    const target = {
      ...current,
      bearing: 5,
      heading: 5,
      zoom: 17.4,
    };
    const step = stepSmoothNavCamera(current, target, 0.016, { lockZoom: true });
    expect(step.changed).toBe(true);
    expect(step.state.bearing).toBeGreaterThan(355);
    expect(step.state.zoom).toBe(14.5);

    const done = stepSmoothNavCamera(current, current, 0.016);
    expect(done.changed).toBe(false);
  });
});

describe('tollService', () => {
  test('formats VND prices and analyzes closed ETC + open bridge tolls', () => {
    expect(formatVnd(41000)).toBe('41.000đ');
    expect(formatVnd(210000)).toBe('210.000đ');
    expect(formatVnd(0)).toBe('0đ');

    const route: RouteOption = {
      id: 'hn_hp_bridge',
      summary: 'CT.04 – Cầu Bạch Đằng',
      distance: 105_000,
      duration: 5400,
      coordinates: [
        [20.9968, 105.9445],
        [20.9163, 106.0504],
        [20.8588, 106.3086],
        [20.8184, 106.5646],
        [20.7931, 106.7094],
        [20.8318, 106.7848],
      ],
      bounds: [
        [20.7931, 105.9445],
        [20.9968, 106.7848],
      ],
      steps: [],
    };
    const booths = analyzeRouteTolls(route);
    expect(booths.some((b) => b.name.includes('đầu tuyến') && b.boothRole === 'entry')).toBe(true);
    const exit = booths.find((b) => b.name.includes('cuối tuyến'));
    expect(exit?.boothRole).toBe('exit');
    expect(exit?.feeVnd).toBeGreaterThan(100_000);
    const bridge = booths.find((b) => b.name.includes('Bạch Đằng'));
    expect(bridge?.feeVnd).toBe(41_000);
  });
});

describe('classifyGeolocationError', () => {
  test('distinguishes insecure HTTP, OS GPS off with granted permission, policy block, and timeout', () => {
    const insecure = classifyGeolocationError(1, 'Only secure origins', {
      isSecureContext: false,
      browserPermission: 'prompt',
    });
    expect(insecure.message).toContain('HTTPS');

    const osOff = classifyGeolocationError(1, 'User denied', {
      isSecureContext: true,
      browserPermission: 'granted',
    });
    expect(osOff.message).toContain('Dịch vụ vị trí');
    expect(osOff.nextPermission).toBeNull();

    const policy = classifyGeolocationError(1, 'Geolocation has been disabled by permissions policy', {
      isSecureContext: true,
      browserPermission: 'prompt',
    });
    expect(policy.message).toContain('chính sách');

    const denied = classifyGeolocationError(1, 'User denied Geolocation', {
      isSecureContext: true,
      browserPermission: 'prompt',
    });
    expect(denied.nextPermission).toBe('denied');

    expect(
      classifyGeolocationError(2, 'Unavailable', {
        isSecureContext: true,
        browserPermission: 'granted',
      }).message,
    ).toContain('tín hiệu');

    expect(
      classifyGeolocationError(3, 'Timeout', {
        isSecureContext: true,
        browserPermission: 'granted',
      }).message,
    ).toContain('Quá thời gian');
  });
});


