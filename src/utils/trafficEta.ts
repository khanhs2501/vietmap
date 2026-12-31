import type { CommunityReport, RouteOption, TravelMode } from '../types/map';
import { haversineDistance } from './formatters';

export interface TrafficEtaEstimate {
  baseSeconds: number;
  minSeconds: number;
  maxSeconds: number;
  isRushHour: boolean;
  rushLabel: string | null;
  corridorIncidents: CommunityReport[];
  incidentDelaySeconds: number;
}

const INCIDENT_KINDS = new Set(['traffic_jam', 'flood', 'accident', 'roadwork']);

const SEVERITY_DELAY_SECONDS: Record<CommunityReport['severity'], number> = {
  low: 90,
  medium: 240,
  high: 480,
};

function pointToSegmentDistMeters(
  lat: number,
  lng: number,
  a: [number, number],
  b: [number, number],
  cosLat: number,
): number {
  const ax = a[1] * cosLat;
  const ay = a[0];
  const bx = b[1] * cosLat;
  const by = b[0];
  const px = lng * cosLat;
  const py = lat;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-18) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }
  return haversineDistance(
    { lat, lng },
    { lat: a[0] + (b[0] - a[0]) * t, lng: a[1] + (b[1] - a[1]) * t },
  );
}

/**
 * Estimate Vietnam rush-hour ETA range (UTC+7) plus delays from active community reports
 * located within 120 m of the route corridor.
 */
export function estimateTrafficAdjustedEta(
  route: RouteOption,
  mode: TravelMode,
  reports: CommunityReport[],
  now = new Date(),
): TrafficEtaEstimate {
  const baseSeconds = Math.max(0, Math.round(route.duration));

  // Convert UTC timestamp to Vietnam local time (UTC+7, no DST)
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const day = vnTime.getUTCDay(); // 0=Sun, 1..6=Mon..Sat
  const hourFloat = vnTime.getUTCHours() + vnTime.getUTCMinutes() / 60;

  const isMonToSat = day >= 1 && day <= 6;
  const isMorningRush = isMonToSat && hourFloat >= 7.0 && hourFloat <= 9.0;
  const isEveningRush = isMonToSat && hourFloat >= 16.5 && hourFloat <= 19.5;
  const isRushHour = (mode === 'driving' || mode === 'motorcycle') && (isMorningRush || isEveningRush);

  let minMult = 1;
  let maxMult = 1;
  let rushLabel: string | null = null;
  if (isRushHour) {
    rushLabel = isMorningRush ? 'Giờ cao điểm sáng' : 'Giờ cao điểm chiều';
    if (mode === 'driving') {
      minMult = 1.15;
      maxMult = 1.35;
    } else if (mode === 'motorcycle') {
      minMult = 1.08;
      maxMult = 1.22;
    }
  }

  // Scan active traffic/flood/accident/roadwork reports within 120m of route polyline
  const coords = route.coordinates;
  const [[minLat, minLng], [maxLat, maxLng]] = route.bounds;
  const padDeg = 0.0014; // ~150m bbox padding
  const nowMs = now.getTime();
  const corridorIncidents: CommunityReport[] = [];
  let rawIncidentDelay = 0;

  if (coords.length >= 2 && reports.length > 0 && mode !== 'walking') {
    for (const report of reports) {
      if (report.status !== 'active' || !INCIDENT_KINDS.has(report.kind)) continue;
      if (report.expiresAtMs > 0 && report.expiresAtMs <= nowMs) continue;
      if (
        report.lat < minLat - padDeg ||
        report.lat > maxLat + padDeg ||
        report.lng < minLng - padDeg ||
        report.lng > maxLng + padDeg
      ) {
        continue;
      }

      const cosLat = Math.cos((report.lat * Math.PI) / 180);
      let near = false;
      for (let i = 0; i < coords.length - 1; i++) {
        const a = coords[i];
        const b = coords[i + 1];
        const sMinLat = Math.min(a[0], b[0]) - padDeg;
        const sMaxLat = Math.max(a[0], b[0]) + padDeg;
        const sMinLng = Math.min(a[1], b[1]) - padDeg;
        const sMaxLng = Math.max(a[1], b[1]) + padDeg;
        if (
          report.lat < sMinLat ||
          report.lat > sMaxLat ||
          report.lng < sMinLng ||
          report.lng > sMaxLng
        ) {
          continue;
        }
        if (pointToSegmentDistMeters(report.lat, report.lng, a, b, cosLat) <= 120) {
          near = true;
          break;
        }
      }

      if (near) {
        corridorIncidents.push(report);
        const factor = mode === 'motorcycle' ? 0.6 : mode === 'cycling' ? 0.35 : 1;
        rawIncidentDelay += Math.round(SEVERITY_DELAY_SECONDS[report.severity] * factor);
      }
    }
  }

  const incidentDelaySeconds = Math.min(2700, rawIncidentDelay);
  const minSeconds = Math.round(baseSeconds * minMult) + Math.round(incidentDelaySeconds * 0.75);
  const maxSeconds = Math.round(baseSeconds * maxMult) + incidentDelaySeconds;

  return {
    baseSeconds,
    minSeconds,
    maxSeconds: Math.max(minSeconds, maxSeconds),
    isRushHour,
    rushLabel,
    corridorIncidents,
    incidentDelaySeconds,
  };
}
