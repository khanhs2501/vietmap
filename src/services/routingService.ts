import type {
  LatLng,
  ManeuverIconType,
  RouteOption,
  RouteStep,
  TravelMode,
} from '../types/map';
import { translateManeuver, type OsrmStepRaw } from './maneuverTranslator';
import { decodePolyline6 } from '../utils/polyline';

export class RoutingError extends Error {
  code: 'NO_ROUTE' | 'RATE_LIMITED' | 'NETWORK' | 'INVALID_POINTS' | 'ABORTED';

  constructor(code: RoutingError['code'], message: string) {
    super(message);
    this.name = 'RoutingError';
    this.code = code;
  }
}

interface OsrmLegRaw {
  distance: number;
  duration: number;
  summary?: string;
  steps?: OsrmStepRaw[];
}

interface OsrmRouteRaw {
  distance: number;
  duration: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  legs: OsrmLegRaw[];
}

interface OsrmResponse {
  code: string;
  message?: string;
  routes?: OsrmRouteRaw[];
}

interface ValhallaManeuverRaw {
  type: number;
  instruction: string;
  street_names?: string[];
  length: number; // km
  time: number; // seconds
  begin_shape_index: number;
  end_shape_index: number;
  roundabout_exit_count?: number;
  bearing_after?: number;
  sign?: {
    exit_number_elements?: { text?: string }[];
    exit_toward_elements?: { text?: string }[];
    guide_toward_elements?: { text?: string }[];
  };
}

interface ValhallaLegRaw {
  shape: string;
  summary: {
    length: number;
    time: number;
  };
  maneuvers: ValhallaManeuverRaw[];
}

interface ValhallaTripRaw {
  legs: ValhallaLegRaw[];
  summary: {
    length: number; // km
    time: number; // seconds
    min_lat: number;
    min_lon: number;
    max_lat: number;
    max_lon: number;
    has_highway?: boolean;
    has_toll?: boolean;
    has_ferry?: boolean;
  };
}

interface ValhallaResponse {
  trip?: ValhallaTripRaw;
  alternates?: Array<{ trip: ValhallaTripRaw }>;
}

const OSRM_MODE_ENDPOINTS: Record<
  Exclude<TravelMode, 'motorcycle'>,
  Array<{ proxy: string; direct: string }>
> = {
  driving: [
    {
      proxy: '/api/osrm/driving-de',
      direct: 'https://routing.openstreetmap.de/routed-car/route/v1/driving',
    },
    {
      proxy: '/api/osrm/driving-main',
      direct: 'https://router.project-osrm.org/route/v1/driving',
    },
  ],
  cycling: [
    {
      proxy: '/api/osrm/cycling',
      direct: 'https://routing.openstreetmap.de/routed-bike/route/v1/bike',
    },
  ],
  walking: [
    {
      proxy: '/api/osrm/walking',
      direct: 'https://routing.openstreetmap.de/routed-foot/route/v1/foot',
    },
  ],
};

function canUseSameOriginProxy(): boolean {
  return typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol);
}

async function fetchWithProxyFallback(
  proxyUrl: string,
  directUrl: string,
  init: RequestInit,
): Promise<Response> {
  if (canUseSameOriginProxy()) {
    try {
      const proxied = await fetch(proxyUrl, init);
      if (proxied.ok || (proxied.status !== 404 && proxied.status < 500)) {
        return proxied;
      }
    } catch {
      if (init.signal?.aborted) throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
    }
  }
  return fetch(directUrl, init);
}

function computeBounds(coords: [number, number][]): [[number, number], [number, number]] {
  let minLat = coords[0][0];
  let maxLat = coords[0][0];
  let minLng = coords[0][1];
  let maxLng = coords[0][1];

  for (let i = 1; i < coords.length; i++) {
    const [lat, lng] = coords[i];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [
    [minLat, minLng],
    [maxLat, maxLng],
  ];
}

function buildOsrmRouteSummary(legs: OsrmLegRaw[], fallbackIndex: number): string {
  const summaries = legs
    .map((l) => l.summary?.trim())
    .filter((s): s is string => Boolean(s));
  if (summaries.length > 0) {
    return Array.from(new Set(summaries)).join(' → ');
  }
  for (const leg of legs) {
    const majorStep = leg.steps?.find((s) => s.name?.trim() && s.distance >= 200);
    if (majorStep?.name) return majorStep.name.trim();
  }
  return fallbackIndex === 0 ? 'Tuyến đường chính' : `Tuyến thay thế ${fallbackIndex}`;
}

function buildValhallaSummary(trip: ValhallaTripRaw, fallbackIndex: number): string {
  const roadDistances = new Map<string, number>();
  for (const leg of trip.legs) {
    for (const m of leg.maneuvers) {
      const road = m.street_names?.[0]?.trim();
      if (!road) continue;
      roadDistances.set(road, (roadDistances.get(road) ?? 0) + m.length);
    }
  }
  const top = Array.from(roadDistances.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([name]) => name);
  if (top.length > 0) return top.join(', ');
  return fallbackIndex === 0 ? '' : `Tuyến thay thế ${fallbackIndex}`;
}

function mapValhallaManeuverType(type: number, exitCount?: number): ManeuverIconType {
  switch (type) {
    case 1:
    case 2:
    case 3:
      return 'depart';
    case 4:
    case 5:
    case 6:
      return 'arrive';
    case 7:
    case 8:
    case 17:
    case 22:
    case 28:
      return 'straight';
    case 9:
      return 'slight-right';
    case 10:
      return 'right';
    case 11:
      return 'sharp-right';
    case 12:
      return 'uturn-right';
    case 13:
      return 'uturn';
    case 14:
      return 'sharp-left';
    case 15:
      return 'left';
    case 16:
      return 'slight-left';
    case 18:
    case 20:
      return 'ramp-right';
    case 19:
    case 21:
      return 'ramp-left';
    case 23:
      return 'fork-right';
    case 24:
      return 'fork-left';
    case 25:
      return 'merge';
    case 26:
    case 27:
      if (exitCount && exitCount > 0) {
        if (exitCount === 1) return 'roundabout-right';
        if (exitCount === 2) return 'roundabout-straight';
        if (exitCount === 3) return 'roundabout-left';
        return 'roundabout-uturn';
      }
      return 'roundabout';
    case 29:
    case 30:
    case 31:
    case 32:
      return 'ferry';
    case 33:
    case 34:
    case 35:
    case 36:
      return 'merge';
    case 37:
      return 'merge-right';
    case 38:
      return 'merge-left';
    default:
      return 'straight';
  }
}

function linkTimeout(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
  }, timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    },
  };
}

function extractOsrmLaneHint(step: OsrmStepRaw): string | undefined {
  const lanes = step.intersections?.[0]?.lanes;
  if (!lanes || lanes.length < 2) return undefined;
  const validIndices = lanes.flatMap((lane, idx) => (lane.valid ? [idx + 1] : []));
  if (validIndices.length > 0 && validIndices.length !== lanes.length) {
    return `Làn ${validIndices.join(', ')} từ trái`;
  }
  return undefined;
}

function parseOsrmRoutes(rawRoutes: OsrmRouteRaw[]): RouteOption[] {
  return rawRoutes.map((route, routeIdx) => {
    const coordinates: [number, number][] = route.geometry.coordinates.map(([lng, lat]) => [
      lat,
      lng,
    ]);
    const steps: RouteStep[] = [];
    const totalLegs = route.legs.length;

    route.legs.forEach((leg, legIndex) => {
      const legSteps = leg.steps ?? [];
      legSteps.forEach((step, stepIndex) => {
        const isLastLeg = legIndex === totalLegs - 1;
        const isArrival = step.maneuver.type === 'arrive';
        const isIntermediateArrival = isArrival && !isLastLeg;

        const { instruction, iconType, roundaboutExit, turnAngle, bearingAfter } =
          translateManeuver(step, {
            isIntermediateArrival,
            stopNumber: legIndex + 1,
          });
        const [stepLng, stepLat] = step.maneuver.location;
        const laneHint = extractOsrmLaneHint(step);

        steps.push({
          id: `r${routeIdx}_l${legIndex}_s${stepIndex}`,
          instruction,
          sign: step.destinations,
          ...(laneHint ? { laneHint } : {}),
          roadName: step.name?.trim() || step.ref?.trim() || '',
          distance: step.distance,
          duration: step.duration,
          location: { lat: stepLat, lng: stepLng },
          iconType,
          legIndex,
          ...(roundaboutExit !== undefined ? { roundaboutExit } : {}),
          ...(turnAngle !== undefined ? { turnAngle } : {}),
          ...(bearingAfter !== undefined ? { bearingAfter } : {}),
        });
      });
    });

    return {
      provider: 'OSRM',
      id: `route_${routeIdx}`,
      summary: buildOsrmRouteSummary(route.legs, routeIdx),
      distance: route.distance,
      duration: route.duration,
      coordinates,
      steps,
      bounds: computeBounds(coordinates),
    };
  });
}

function parseValhallaTrip(trip: ValhallaTripRaw, routeIdx: number): RouteOption {
  const allCoords: [number, number][] = [];
  const steps: RouteStep[] = [];

  trip.legs.forEach((leg, legIndex) => {
    const legCoords = decodePolyline6(leg.shape);
    if (legIndex === 0) {
      allCoords.push(...legCoords);
    } else if (legCoords.length > 1) {
      allCoords.push(...legCoords.slice(1));
    }

    leg.maneuvers.forEach((m, stepIdx) => {
      const coord = legCoords[m.begin_shape_index] ?? legCoords[0] ?? [0, 0];
      const cleanInstruction = m.instruction.replace(/\s+/g, ' ').replace(/\.$/, '').trim();
      const exitMatch = cleanInstruction.match(/lối\s+(?:ra|thoát)\s+thứ\s+(\d+)/i);
      const roundaboutExit =
        m.roundabout_exit_count && m.roundabout_exit_count > 0
          ? m.roundabout_exit_count
          : exitMatch
            ? Number.parseInt(exitMatch[1], 10)
            : undefined;
      const sign =
        [
          m.sign?.exit_number_elements?.[0]?.text,
          m.sign?.exit_toward_elements?.[0]?.text ?? m.sign?.guide_toward_elements?.[0]?.text,
        ]
          .filter(Boolean)
          .join(' · ') || undefined;

      steps.push({
        sign,
        id: `vh_r${routeIdx}_l${legIndex}_s${stepIdx}`,
        instruction: cleanInstruction,
        roadName: m.street_names?.join(' / ') || '',
        distance: m.length * 1000,
        duration: m.time,
        location: { lat: coord[0], lng: coord[1] },
        iconType: mapValhallaManeuverType(m.type, roundaboutExit),
        legIndex,
        ...(roundaboutExit ? { roundaboutExit } : {}),
        ...(m.bearing_after !== undefined && Number.isFinite(m.bearing_after)
          ? { bearingAfter: m.bearing_after }
          : {}),
      });
    });
  });

  const bounds: [[number, number], [number, number]] =
    allCoords.length > 0
      ? computeBounds(allCoords)
      : [
          [trip.summary.min_lat, trip.summary.min_lon],
          [trip.summary.max_lat, trip.summary.max_lon],
        ];

  return {
    provider: 'Valhalla',
    id: `vh_route_${routeIdx}`,
    summary: buildValhallaSummary(trip, routeIdx),
    distance: trip.summary.length * 1000,
    duration: trip.summary.time,
    coordinates: allCoords,
    steps,
    bounds,
    avoidsHighway:
      typeof trip.summary.has_highway === 'boolean' ? !trip.summary.has_highway : undefined,
    hasFerry: Boolean(trip.summary.has_ferry),
    hasToll: trip.summary.has_toll,
  };
}

export interface RouteCalculationOptions {
  avoidHighways?: boolean;
  avoidTolls?: boolean;
  refresh?: boolean;
}

async function calculateValhallaRoutes(
  points: LatLng[],
  costing: 'motorcycle' | 'auto',
  externalSignal?: AbortSignal,
  avoidHighways = false,
  avoidTolls = false,
): Promise<RouteOption[]> {
  const { signal, cleanup } = linkTimeout(11000, externalSignal);
  try {
    const payload = {
      // minimum_reachability + radius stop pins from snapping onto isolated / unreachable
      // road fragments (private yards, disconnected alleys) in dense residential areas.
      locations: points.map((p) => ({
        lat: p.lat,
        lon: p.lng,
        radius: 60,
        minimum_reachability: 200,
      })),
      costing,
      costing_options:
        costing === 'motorcycle'
          ? {
              motorcycle: {
                use_highways: 0.05,
                use_trails: 0.0,
                use_tracks: 0.0,
                service_penalty: 30,
                private_access_penalty: 1000,
                destination_only_penalty: 300,
                gate_penalty: 300,
                maneuver_penalty: 6,
              },
            }
          : {
              auto: {
                ...(avoidTolls ? { use_tolls: 0 } : {}),
                use_highways: avoidHighways ? 0.0 : 0.6,
                use_tracks: 0.0,
                use_living_streets: 0.0,
                // Narrow service alleys (hẻm) are heavily penalised for cars.
                service_penalty: 120,
                service_factor: 2.5,
                private_access_penalty: 1000,
                destination_only_penalty: 400,
                gate_penalty: 400,
                maneuver_penalty: 8,
              },
            },
      alternates: points.length === 2 ? 2 : 0,
      directions_options: {
        units: 'kilometers',
        language: 'vi-VN',
      },
    };

    const res = await fetchWithProxyFallback(
      '/api/valhalla/route',
      'https://valhalla1.openstreetmap.de/route',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal,
      },
    );

    if (res.status === 429) {
      throw new RoutingError(
        'RATE_LIMITED',
        costing === 'auto'
          ? 'Máy chủ chỉ đường ô tô đang quá tải.'
          : 'Máy chủ chỉ đường xe máy đang quá tải.',
      );
    }
    if (res.status === 400) {
      throw new RoutingError(
        'NO_ROUTE',
        costing === 'auto'
          ? 'Không tìm thấy đường ô tô phù hợp giữa các điểm đã chọn.'
          : 'Không tìm thấy đường đi phù hợp cho xe máy giữa các điểm đã chọn.',
      );
    }
    if (!res.ok) {
      throw new RoutingError(
        'NETWORK',
        costing === 'auto'
          ? 'Không thể kết nối máy chủ chỉ đường ô tô.'
          : 'Không thể kết nối máy chủ chỉ đường xe máy.',
      );
    }

    const data = (await res.json()) as ValhallaResponse;
    if (!data.trip) {
      throw new RoutingError(
        'NO_ROUTE',
        costing === 'auto'
          ? 'Không tìm thấy lộ trình ô tô khả dụng.'
          : 'Không tìm thấy lộ trình xe máy khả dụng.',
      );
    }

    const fallbackLabel =
      costing === 'auto'
        ? avoidHighways
          ? 'Tuyến ô tô tránh cao tốc'
          : 'Tuyến ô tô'
        : 'Tuyến đường xe máy';
    const routes: RouteOption[] = [
      {
        ...parseValhallaTrip(data.trip, 0),
        summary: buildValhallaSummary(data.trip, 0) || fallbackLabel,
      },
    ];
    if (data.alternates) {
      data.alternates.forEach((alt, idx) => {
        if (alt?.trip) {
          routes.push(parseValhallaTrip(alt.trip, idx + 1));
        }
      });
    }
    return routes;
  } finally {
    cleanup();
  }
}

async function calculateOsrmRoutes(
  points: LatLng[],
  endpoints: Array<{ proxy: string; direct: string }>,
  externalSignal?: AbortSignal,
): Promise<RouteOption[]> {
  const coordString = points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const query = `overview=full&geometries=geojson&steps=true&alternatives=${points.length === 2 ? 'true' : 'false'}`;

  let lastError: RoutingError | null = null;

  for (const endpoint of endpoints) {
    const { signal, cleanup } = linkTimeout(10000, externalSignal);
    try {
      const res = await fetchWithProxyFallback(
        `${endpoint.proxy}/${coordString}?${query}`,
        `${endpoint.direct}/${coordString}?${query}`,
        {
          signal,
          headers: { Accept: 'application/json' },
        },
      );

      if (res.status === 429) {
        lastError = new RoutingError(
          'RATE_LIMITED',
          'Hệ thống chỉ đường đang quá tải. Vui lòng thử lại sau ít giây.',
        );
        continue;
      }

      if (!res.ok) {
        lastError = new RoutingError(
          'NETWORK',
          'Không thể tính toán lộ trình lúc này. Vui lòng thử lại sau.',
        );
        continue;
      }

      const data = (await res.json()) as OsrmResponse;
      if (data.code === 'NoRoute' || data.code === 'NoSegment') {
        throw new RoutingError(
          'NO_ROUTE',
          'Không tìm thấy đường đi phù hợp giữa các điểm đã chọn. Hãy thử đổi phương tiện hoặc điểm gần đường hơn.',
        );
      }

      if (data.code !== 'Ok' || !data.routes || data.routes.length === 0) {
        lastError = new RoutingError(
          'NO_ROUTE',
          'Không tìm thấy lộ trình khả dụng cho yêu cầu này.',
        );
        continue;
      }

      return parseOsrmRoutes(data.routes);
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
      }
      if (err instanceof RoutingError && err.code === 'NO_ROUTE') {
        throw err;
      }
      lastError =
        err instanceof RoutingError
          ? err
          : new RoutingError(
              'NETWORK',
              'Không thể kết nối máy chủ chỉ đường. Vui lòng kiểm tra kết nối mạng và thử lại.',
            );
    } finally {
      cleanup();
    }
  }

  throw (
    lastError ??
    new RoutingError('NETWORK', 'Không thể tính toán lộ trình. Vui lòng thử lại sau.')
  );
}

async function withRetry<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  const startedAt = Date.now();
  try {
    return await fn();
  } catch (err) {
    if (
      signal?.aborted ||
      Date.now() - startedAt > 4000 ||
      (err instanceof RoutingError && err.code !== 'NETWORK')
    ) {
      throw err;
    }
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        clearTimeout(timer);
        reject(new RoutingError('ABORTED', 'Đã hủy tính lộ trình.'));
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, 600);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    return fn();
  }
}

async function fetchRoutesUncached(
  points: LatLng[],
  mode: TravelMode,
  externalSignal?: AbortSignal,
  options?: RouteCalculationOptions,
): Promise<RouteOption[]> {
  if (points.length < 2) {
    throw new RoutingError('INVALID_POINTS', 'Cần ít nhất điểm đi và điểm đến để tính lộ trình.');
  }
  if (externalSignal?.aborted) {
    throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
  }

  if (mode === 'driving' || mode === 'motorcycle') {
    const isMoto = mode === 'motorcycle';
    try {
      const routes = await withRetry(
        () =>
          calculateValhallaRoutes(
            points,
            isMoto ? 'motorcycle' : 'auto',
            externalSignal,
            Boolean(options?.avoidHighways),
            !isMoto && Boolean(options?.avoidTolls),
          ),
        externalSignal,
      );
      // Valhalla's use_tolls is a preference, never a guarantee.
      if (!isMoto && options?.avoidTolls) {
        routes.sort((a, b) => Number(b.hasToll === false) - Number(a.hasToll === false));
      }
      if (!isMoto && !options?.avoidHighways) return routes;
      const verifiedNoHighway = routes.filter((r) => r.avoidsHighway === true);
      if (verifiedNoHighway.length > 0) return verifiedNoHighway;
      if (!isMoto) return routes;
      throw new RoutingError(
        'NO_ROUTE',
        'Chưa xác minh được tuyến xe máy tránh cao tốc. Hãy thử đổi điểm đi hoặc điểm đến.',
      );
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
      }
      if (err instanceof RoutingError && err.code === 'NO_ROUTE') {
        throw err;
      }
      if (isMoto) {
        throw new RoutingError(
          'NETWORK',
          'Dịch vụ chỉ đường xe máy tạm gián đoạn. Vui lòng thử lại sau.',
        );
      }
    }
  }

  const endpoints = OSRM_MODE_ENDPOINTS[mode];
  const runOsrm = () => calculateOsrmRoutes(points, endpoints, externalSignal);
  return endpoints.length > 1 ? runOsrm() : withRetry(runOsrm, externalSignal);
}

const routeCache = new Map<string, { routes: RouteOption[]; expires: number }>();

export async function calculateRoutes(
  points: LatLng[],
  mode: TravelMode,
  externalSignal?: AbortSignal,
  options?: RouteCalculationOptions,
): Promise<RouteOption[]> {
  if (externalSignal?.aborted) {
    throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
  }

  const cacheKey = JSON.stringify([
    mode,
    Boolean(options?.avoidHighways),
    Boolean(options?.avoidTolls),
    points.map((p) => [p.lat, p.lng]),
  ]);
  const cached = routeCache.get(cacheKey);
  if (cached && cached.expires > Date.now() && !options?.refresh) {
    return cached.routes;
  }

  const routes = await fetchRoutesUncached(points, mode, externalSignal, options);
  if (externalSignal?.aborted) {
    throw new RoutingError('ABORTED', 'Đã hủy tính lộ trình.');
  }
  if (routes.some((r) => r.coordinates.length < 2 || r.steps.length === 0)) {
    throw new RoutingError('NO_ROUTE', 'Dữ liệu tuyến chưa đầy đủ. Vui lòng thử lại.');
  }

  if (routeCache.size >= 12) {
    const oldest = routeCache.keys().next().value;
    if (oldest !== undefined) routeCache.delete(oldest);
  }
  const isDrivingFallback = mode === 'driving' && routes[0]?.provider === 'OSRM';
  routeCache.set(cacheKey, {
    routes,
    expires: Date.now() + (isDrivingFallback ? 15_000 : 120_000),
  });
  return routes;
}
