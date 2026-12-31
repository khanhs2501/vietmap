import type { LatLng, LiveGpsFix, NavigationProgress, RouteOption, SpeedSign } from '../types/map';
import { computeBearing, haversineDistance } from './formatters';

interface RouteSpatialCache {
  cumDist: Float64Array;
  stepCoordIndices: Int32Array;
  signCoordCache: Map<string, number>;
}

const routeSpatialCache = new WeakMap<RouteOption, RouteSpatialCache>();
const coordCumDistCache = new WeakMap<[number, number][], Float64Array>();

function buildCumDist(coords: [number, number][]): Float64Array {
  const cum = new Float64Array(coords.length);
  for (let i = 1; i < coords.length; i++) {
    cum[i] =
      cum[i - 1] +
      haversineDistance(
        { lat: coords[i - 1][0], lng: coords[i - 1][1] },
        { lat: coords[i][0], lng: coords[i][1] },
      );
  }
  return cum;
}

function getCoordsCumDist(coords: [number, number][]): Float64Array {
  let cached = coordCumDistCache.get(coords);
  if (!cached) {
    cached = buildCumDist(coords);
    coordCumDistCache.set(coords, cached);
  }
  return cached;
}

function findNearestCoordIndex(target: LatLng, coords: [number, number][], startIndex = 0): number {
  let bestIdx = startIndex;
  let bestDistSq = Infinity;
  const cosLat = Math.cos((target.lat * Math.PI) / 180);
  for (let i = startIndex; i < coords.length; i++) {
    const dy = coords[i][0] - target.lat;
    const dx = (coords[i][1] - target.lng) * cosLat;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function getRouteSpatialCache(route: RouteOption): RouteSpatialCache {
  let cached = routeSpatialCache.get(route);
  if (cached) return cached;

  const coords = route.coordinates;
  const cumDist = getCoordsCumDist(coords);
  const stepCoordIndices = new Int32Array(route.steps.length);
  let searchStart = 0;
  for (let s = 0; s < route.steps.length; s++) {
    const idx = coords.length > 0 ? findNearestCoordIndex(route.steps[s].location, coords, searchStart) : 0;
    stepCoordIndices[s] = idx;
    searchStart = idx;
  }

  cached = {
    cumDist,
    stepCoordIndices,
    signCoordCache: new Map(),
  };
  routeSpatialCache.set(route, cached);
  return cached;
}

function projectPointOnSegment(
  p: LatLng,
  a: [number, number],
  b: [number, number],
  cosLat: number,
): { point: LatLng; distance: number; approxDistSq: number; t: number } {
  const ax = a[1] * cosLat;
  const ay = a[0];
  const bx = b[1] * cosLat;
  const by = b[0];
  const px = p.lng * cosLat;
  const py = p.lat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-18) {
    t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }

  const projLat = a[0] + (b[0] - a[0]) * t;
  const projLng = a[1] + (b[1] - a[1]) * t;
  const ry = projLat - p.lat;
  const rx = (projLng - p.lng) * cosLat;
  const approxDistSq = rx * rx + ry * ry;

  return {
    point: { lat: projLat, lng: projLng },
    distance: -1, // computed lazily only for winning segment or threshold checks
    approxDistSq,
    t,
  };
}

function scanSegmentRange(
  pos: LatLng,
  coords: [number, number][],
  fromIdx: number,
  toIdx: number,
  cosLat: number,
): { bestSegmentIndex: number; bestApproxSq: number; bestPoint: LatLng } {
  let bestSegmentIndex = fromIdx;
  let bestApproxSq = Infinity;
  let bestPoint: LatLng = { lat: coords[fromIdx][0], lng: coords[fromIdx][1] };

  for (let i = fromIdx; i <= toIdx; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    // Fast bbox pre-check in degrees squared
    const minLat = a[0] < b[0] ? a[0] : b[0];
    const maxLat = a[0] > b[0] ? a[0] : b[0];
    const minLng = a[1] < b[1] ? a[1] : b[1];
    const maxLng = a[1] > b[1] ? a[1] : b[1];
    const padY = pos.lat < minLat ? minLat - pos.lat : pos.lat > maxLat ? pos.lat - maxLat : 0;
    const padX =
      (pos.lng < minLng ? minLng - pos.lng : pos.lng > maxLng ? pos.lng - maxLng : 0) * cosLat;
    if (padX * padX + padY * padY >= bestApproxSq) continue;

    const proj = projectPointOnSegment(pos, a, b, cosLat);
    if (proj.approxDistSq < bestApproxSq) {
      bestApproxSq = proj.approxDistSq;
      bestSegmentIndex = i;
      bestPoint = proj.point;
    }
  }

  return { bestSegmentIndex, bestApproxSq, bestPoint };
}

/**
 * Filter speed limits, traffic lights, and enforcement cameras so ONLY alerts
 * sitting right on the active route corridor (and ahead of the vehicle during
 * live navigation) are shown. Uses cached per-route segment indices for O(signs) ticks.
 */
export function filterSignsAlongRoute(
  signs: SpeedSign[],
  route: RouteOption,
  options?: { fromCoordIndex?: number },
): SpeedSign[] {
  const coords = route.coordinates;
  if (signs.length === 0 || coords.length < 2) return [];

  const cache = getRouteSpatialCache(route);
  const [[minLat, minLng], [maxLat, maxLng]] = route.bounds;
  const padDeg = 0.001; // ~111m fast bounding-box pre-filter
  const startIdx = Math.max(0, Math.min(coords.length - 2, (options?.fromCoordIndex ?? 0) - 1));
  const result: SpeedSign[] = [];

  for (let sIdx = 0; sIdx < signs.length; sIdx++) {
    const sign = signs[sIdx];
    let matchedIdx = cache.signCoordCache.get(sign.id);

    if (matchedIdx === undefined) {
      matchedIdx = -1;
      if (
        sign.lat >= minLat - padDeg &&
        sign.lat <= maxLat + padDeg &&
        sign.lng >= minLng - padDeg &&
        sign.lng <= maxLng + padDeg
      ) {
        const thresholdMeters =
          sign.kind === 'traffic_light' ? 32 : sign.kind === 'maxspeed' ? 45 : 50;
        const cosLat = Math.cos((sign.lat * Math.PI) / 180);
        // Loose deg-sq pre-filter (~1.15x threshold to avoid false negatives)
        const approxDeg = (thresholdMeters * 1.15) / 111_000;
        const approxDegSq = approxDeg * approxDeg;

        for (let i = 0; i < coords.length - 1; i++) {
          const a = coords[i];
          const b = coords[i + 1];
          const sMinLat = a[0] < b[0] ? a[0] : b[0];
          const sMaxLat = a[0] > b[0] ? a[0] : b[0];
          const sMinLng = a[1] < b[1] ? a[1] : b[1];
          const sMaxLng = a[1] > b[1] ? a[1] : b[1];
          const dy = sign.lat < sMinLat ? sMinLat - sign.lat : sign.lat > sMaxLat ? sign.lat - sMaxLat : 0;
          const dx =
            (sign.lng < sMinLng ? sMinLng - sign.lng : sign.lng > sMaxLng ? sign.lng - sMaxLng : 0) *
            cosLat;
          if (dx * dx + dy * dy > approxDegSq) continue;

          const proj = projectPointOnSegment(sign, a, b, cosLat);
          if (proj.approxDistSq <= approxDegSq) {
            const exact = haversineDistance(sign, proj.point);
            if (exact <= thresholdMeters) {
              matchedIdx = i;
              break;
            }
          }
        }
      }
      cache.signCoordCache.set(sign.id, matchedIdx);
    }

    if (matchedIdx >= startIdx) {
      result.push(sign);
    }
  }

  return result;
}

export function trackPositionOnRoute(
  pos: LatLng,
  route: RouteOption,
  hintCoordIndex?: number,
): NavigationProgress {
  const coords = route.coordinates;
  if (coords.length < 2) {
    const fallback = coords[0] ? { lat: coords[0][0], lng: coords[0][1] } : pos;
    return {
      snappedPoint: fallback,
      nearestCoordIndex: 0,
      distanceFromRoute: haversineDistance(pos, fallback),
      remainingDistance: 0,
      remainingDuration: 0,
      currentStepIndex: 0,
      distanceToNextStep: 0,
      isArrived: Boolean(coords.length) && haversineDistance(pos, fallback) < 30,
      isOffRoute: haversineDistance(pos, fallback) > 65,
    };
  }

  const cache = getRouteSpatialCache(route);
  const { cumDist, stepCoordIndices } = cache;
  const maxSegIdx = coords.length - 2;
  const cosLat = Math.cos((pos.lat * Math.PI) / 180);

  let bestSegmentIndex = 0;
  let bestPoint: LatLng = { lat: coords[0][0], lng: coords[0][1] };
  let bestDist = Infinity;

  if (hintCoordIndex !== undefined && Number.isFinite(hintCoordIndex)) {
    const localStart = Math.max(0, Math.min(maxSegIdx, Math.floor(hintCoordIndex) - 8));
    const localEnd = Math.max(localStart, Math.min(maxSegIdx, Math.floor(hintCoordIndex) + 45));
    const localHit = scanSegmentRange(pos, coords, localStart, localEnd, cosLat);
    bestSegmentIndex = localHit.bestSegmentIndex;
    bestPoint = localHit.bestPoint;
    bestDist = haversineDistance(pos, bestPoint);

    if (bestDist > 50) {
      const fullHit = scanSegmentRange(pos, coords, 0, maxSegIdx, cosLat);
      bestSegmentIndex = fullHit.bestSegmentIndex;
      bestPoint = fullHit.bestPoint;
      bestDist = haversineDistance(pos, bestPoint);
    }
  } else {
    const fullHit = scanSegmentRange(pos, coords, 0, maxSegIdx, cosLat);
    bestSegmentIndex = fullHit.bestSegmentIndex;
    bestPoint = fullHit.bestPoint;
    bestDist = haversineDistance(pos, bestPoint);
  }

  const nextCoordIdx = bestSegmentIndex + 1;
  const distToNextVertex = haversineDistance(bestPoint, {
    lat: coords[nextCoordIdx][0],
    lng: coords[nextCoordIdx][1],
  });
  const totalRouteLen = cumDist[coords.length - 1];
  const remainingDistance = Math.max(0, distToNextVertex + (totalRouteLen - cumDist[nextCoordIdx]));

  const ratio = totalRouteLen > 0 ? Math.min(1, remainingDistance / totalRouteLen) : 0;
  const remainingDuration = route.duration * ratio;

  let currentStepIndex = Math.max(0, route.steps.length - 1);
  let distanceToNextStep = remainingDistance;

  if (route.steps.length > 0) {
    for (let s = 0; s < route.steps.length; s++) {
      const stepIdxOnLine = stepCoordIndices[s];
      if (stepIdxOnLine > bestSegmentIndex) {
        currentStepIndex = s;
        distanceToNextStep = Math.max(
          0,
          distToNextVertex + (cumDist[stepIdxOnLine] - cumDist[nextCoordIdx]),
        );
        break;
      }
    }
  }

  return {
    snappedPoint: bestPoint,
    nearestCoordIndex: bestSegmentIndex,
    distanceFromRoute: bestDist,
    remainingDistance,
    remainingDuration,
    currentStepIndex,
    distanceToNextStep,
    // Projection can land on the endpoint even when the vehicle is far past it.
    isArrived: remainingDistance < 30 && haversineDistance(pos, {
      lat: coords[coords.length - 1][0], lng: coords[coords.length - 1][1],
    }) < 30,
    isOffRoute: bestDist > 65,
  };
}

export function interpolateAlongRoute(
  coords: [number, number][],
  distanceMeters: number,
): { point: LatLng; heading: number; done: boolean } {
  if (coords.length === 0) {
    return { point: { lat: 0, lng: 0 }, heading: 0, done: true };
  }
  if (coords.length === 1 || distanceMeters <= 0) {
    const start = { lat: coords[0][0], lng: coords[0][1] };
    const next = coords[1] ? { lat: coords[1][0], lng: coords[1][1] } : start;
    return { point: start, heading: computeBearing(start, next), done: coords.length === 1 };
  }

  const cumDist = getCoordsCumDist(coords);
  const lastIdx = coords.length - 1;
  const totalLen = cumDist[lastIdx];

  if (distanceMeters >= totalLen) {
    const prev = { lat: coords[lastIdx - 1][0], lng: coords[lastIdx - 1][1] };
    const end = { lat: coords[lastIdx][0], lng: coords[lastIdx][1] };
    return { point: end, heading: computeBearing(prev, end), done: true };
  }

  // Binary search for segment i where cumDist[i] <= distanceMeters <= cumDist[i + 1]
  let lo = 0;
  let hi = lastIdx - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (cumDist[mid] <= distanceMeters) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  const a: LatLng = { lat: coords[lo][0], lng: coords[lo][1] };
  const b: LatLng = { lat: coords[lo + 1][0], lng: coords[lo + 1][1] };
  const segLen = cumDist[lo + 1] - cumDist[lo];
  const f = segLen > 0 ? Math.max(0, Math.min(1, (distanceMeters - cumDist[lo]) / segLen)) : 0;

  return {
    point: {
      lat: a.lat + (b.lat - a.lat) * f,
      lng: a.lng + (b.lng - a.lng) * f,
    },
    heading: computeBearing(a, b),
    done: false,
  };
}

/**
 * Snap displayed GPS fix onto the route centerline when accuracy is good and
 * deviation stays within maxSnapMeters, preventing arrow drift into buildings.
 */
export function snapFixToRoute(
  fix: LiveGpsFix,
  progress: NavigationProgress | null,
  maxSnapMeters = 35,
): LiveGpsFix {
  if (!progress || progress.isOffRoute || progress.distanceFromRoute > maxSnapMeters) {
    return fix;
  }
  return {
    ...fix,
    lat: progress.snappedPoint.lat,
    lng: progress.snappedPoint.lng,
  };
}

/**
 * Debounce off-route detection so a single noisy GPS reading never triggers rerouting.
 * Requires 3 consecutive off-route readings (or >120 m off with <=35 m GPS accuracy).
 */
export function updateOffRouteStreak(
  currentStreak: number,
  progress: NavigationProgress | null,
  accuracy: number | null,
): { streak: number; shouldReroute: boolean } {
  if (!progress?.isOffRoute) {
    return { streak: 0, shouldReroute: false };
  }
  if (accuracy !== null && accuracy > 50) {
    return { streak: currentStreak, shouldReroute: false };
  }
  const streak = currentStreak + 1;
  const shouldReroute =
    streak >= 3 || (progress.distanceFromRoute > 120 && (accuracy ?? 0) <= 35);
  return { streak, shouldReroute };
}

