import L from 'leaflet';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';
import type { RouteTollBooth, SpeedSign } from '../types/map';
import { formatVnd } from '../services/tollService';

/**
 * Fix lỗi thiếu icon Marker mặc định của Leaflet khi đóng gói bằng Vite.
 */
export function fixLeafletDefaultIcon(): void {
  delete (L.Icon.Default.prototype as { _getIconUrl?: unknown })._getIconUrl;
  L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createPlaceMarkerIcon(): L.DivIcon {
  return L.divIcon({
    className: 'vietmaps-pin-icon',
    html: `
      <div style="position:relative;width:36px;height:44px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 8px rgba(15,23,42,0.32));">
        <svg width="36" height="44" viewBox="0 0 36 44" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M18 2C9.163 2 2 9.163 2 18C2 29.25 18 42 18 42C18 42 34 29.25 34 18C34 9.163 26.837 2 18 2Z" fill="#EA4335" stroke="#FFFFFF" stroke-width="2.5"/>
          <circle cx="18" cy="17.5" r="6.5" fill="#FFFFFF"/>
          <circle cx="18" cy="17.5" r="3" fill="#B31412"/>
        </svg>
      </div>
    `,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38],
  });
}

export function createQuickPinIcon(): L.DivIcon {
  return L.divIcon({
    className: 'vietmaps-quick-pin',
    html: `
      <div style="position:relative;width:24px;height:30px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 2px 5px rgba(15,23,42,0.35));">
        <svg width="24" height="30" viewBox="0 0 24 30" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 2C6.477 2 2 6.477 2 12C2 19.5 12 28 12 28C12 28 22 19.5 22 12C22 6.477 17.523 2 12 2Z" fill="#475569" stroke="#FFFFFF" stroke-width="2"/>
          <circle cx="12" cy="11.5" r="3.5" fill="#FFFFFF"/>
        </svg>
      </div>
    `,
    iconSize: [24, 30],
    iconAnchor: [12, 28],
    popupAnchor: [0, -26],
  });
}

export function createWaypointIcon(
  type: 'origin' | 'destination' | 'stop',
  label: string,
): L.DivIcon {
  const palette = {
    origin: { bg: '#059669', ring: '#FFFFFF', text: '#FFFFFF', size: 32 },
    destination: { bg: '#DC2626', ring: '#FFFFFF', text: '#FFFFFF', size: 32 },
    stop: { bg: '#D97706', ring: '#FFFFFF', text: '#FFFFFF', size: 28 },
  }[type];

  const half = palette.size / 2;
  const safeLabel = escapeHtml(label);

  return L.divIcon({
    className: 'vietmaps-waypoint-icon',
    html: `
      <div style="
        width:${palette.size}px;
        height:${palette.size}px;
        border-radius:9999px;
        background:${palette.bg};
        color:${palette.text};
        border:3px solid ${palette.ring};
        display:flex;
        align-items:center;
        justify-content:center;
        font-family:'Be Vietnam Pro',system-ui,sans-serif;
        font-size:${type === 'stop' ? '11px' : '12px'};
        font-weight:700;
        box-shadow:0 3px 10px rgba(15,23,42,0.38);
        cursor:grab;
      ">${safeLabel}</div>
    `,
    iconSize: [palette.size, palette.size],
    iconAnchor: [half, half],
    popupAnchor: [0, -half - 4],
  });
}

export function createUserLocationIcon(): L.DivIcon {
  return L.divIcon({
    className: 'vietmaps-gps-icon',
    html: `
      <div class="gps-marker-wrapper">
        <div class="gps-marker-pulse"></div>
        <div class="gps-marker-dot"></div>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

export function createNavigationArrowIcon(headingDeg: number | null): L.DivIcon {
  const rotation = headingDeg !== null && Number.isFinite(headingDeg) ? headingDeg : 0;
  return L.divIcon({
    className: 'vietmaps-nav-arrow-icon',
    html: `
      <div class="nav-arrow-wrapper">
        <div class="nav-arrow-pulse"></div>
        <div class="nav-arrow-disc" style="transform: rotate(${rotation.toFixed(1)}deg);">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path d="M12 2.5L20 20L12 16.2L4 20L12 2.5Z" fill="#FFFFFF" stroke="#1d4ed8" stroke-width="1.2" stroke-linejoin="round"/>
          </svg>
        </div>
      </div>
    `,
    iconSize: [52, 52],
    iconAnchor: [26, 26],
  });
}

export function createManeuverHighlightIcon(): L.DivIcon {
  return L.divIcon({
    className: 'vietmaps-maneuver-icon',
    html: `
      <div class="maneuver-marker-wrapper">
        <div class="maneuver-marker-ring"></div>
        <div class="maneuver-marker-core"></div>
      </div>
    `,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
  });
}

export function createPoiMarkerIcon(color: string, active = false): L.DivIcon {
  const size = active ? 34 : 26;
  const half = size / 2;
  const safeColor = escapeHtml(color);
  return L.divIcon({
    className: 'vietmaps-poi-pin',
    html: `
      <div style="
        width:${size}px;
        height:${size}px;
        border-radius:9999px;
        background:${safeColor};
        border:${active ? '3px' : '2.5px'} solid #FFFFFF;
        box-shadow:0 3px 9px rgba(15,23,42,${active ? '0.42' : '0.28'});
        display:flex;
        align-items:center;
        justify-content:center;
        transition:transform 0.15s ease;
      ">
        <span style="width:${active ? 8 : 6}px;height:${active ? 8 : 6}px;border-radius:9999px;background:#FFFFFF;"></span>
      </div>
    `,
    iconSize: [size, size],
    iconAnchor: [half, half],
    popupAnchor: [0, -half - 2],
  });
}

export function createRouteCalloutIcon(
  durationText: string,
  distanceText: string,
  isActive: boolean,
): L.DivIcon {
  const safeDur = escapeHtml(durationText);
  const safeDist = escapeHtml(distanceText);
  const activeClass = isActive ? 'route-callout-active' : 'route-callout-alt';
  return L.divIcon({
    className: 'vietmaps-route-callout',
    html: `
      <div class="route-callout-pill ${activeClass}">
        <span class="route-callout-dur">${safeDur}</span>
        <span class="route-callout-sep">•</span>
        <span class="route-callout-dist">${safeDist}</span>
      </div>
    `,
    iconSize: [120, 28],
    iconAnchor: [60, 14],
  });
}

export function createSpeedSignIcon(sign: SpeedSign): L.DivIcon {
  if (sign.kind === 'traffic_light') {
    return L.divIcon({
      className: 'vietmaps-speed-sign',
      html: `
        <div style="
          width:18px;
          height:30px;
          border-radius:9px;
          background:#0f172a;
          border:2px solid #FFFFFF;
          box-shadow:0 2px 7px rgba(15,23,42,0.42);
          display:flex;
          flex-direction:column;
          align-items:center;
          justify-content:center;
          gap:2px;
        " title="Đèn tín hiệu giao thông">
          <span style="width:6px;height:6px;border-radius:9999px;background:#ef4444;"></span>
          <span style="width:6px;height:6px;border-radius:9999px;background:#facc15;"></span>
          <span style="width:6px;height:6px;border-radius:9999px;background:#22c55e;"></span>
        </div>
      `,
      iconSize: [18, 30],
      iconAnchor: [9, 15],
    });
  }

  if (sign.kind === 'camera') {
    return L.divIcon({
      className: 'vietmaps-speed-sign',
      html: `
        <div style="
          width:28px;
          height:28px;
          border-radius:9999px;
          background:#e11d48;
          border:2.5px solid #FFFFFF;
          box-shadow:0 2px 8px rgba(15,23,42,0.38);
          display:flex;
          align-items:center;
          justify-content:center;
        " title="Camera phạt nguội / bắn tốc độ">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
            <circle cx="12" cy="13" r="3"/>
          </svg>
        </div>
      `,
      iconSize: [28, 28],
      iconAnchor: [14, 14],
    });
  }

  const label = sign.speedLimit ? String(sign.speedLimit) : '!';
  const fontSize = label.length >= 3 ? '10px' : '11px';

  return L.divIcon({
    className: 'vietmaps-speed-sign',
    html: `
      <div style="
        width:28px;
        height:28px;
        border-radius:9999px;
        background:#FFFFFF;
        border:3.5px solid #DC2626;
        box-shadow:0 2px 8px rgba(15,23,42,0.35);
        display:flex;
        align-items:center;
        justify-content:center;
        font-family:'Be Vietnam Pro',system-ui,sans-serif;
        font-size:${fontSize};
        font-weight:800;
        color:#0F172A;
        line-height:1;
        letter-spacing:-0.02em;
      ">${escapeHtml(label)}</div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function createMeasureVertexIcon(index: number, isLast: boolean): L.DivIcon {
  const size = isLast ? 16 : 12;
  const half = size / 2;
  const bg = index === 0 ? '#059669' : isLast ? '#0f172a' : '#ffffff';
  const border = index === 0 ? '#ffffff' : '#0f172a';
  return L.divIcon({
    className: 'vietmaps-measure-vertex',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2.5px solid ${border};box-shadow:0 2px 6px rgba(15,23,42,0.3);"></div>`,
    iconSize: [size, size],
    iconAnchor: [half, half],
  });
}

export function createTollBoothIcon(booth: RouteTollBooth): L.DivIcon {
  const isEntry = booth.boothRole === 'entry';
  const hasFee = booth.feeVnd !== null && booth.feeVnd > 0;
  const bg = isEntry ? '#0d9488' : hasFee ? '#d97706' : '#b45309';
  const label = isEntry
    ? 'ETC Vào'
    : hasFee
      ? formatVnd(booth.feeVnd!)
      : 'Thu phí';
  const ticketSvg = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>`;

  return L.divIcon({
    className: 'vietmaps-toll-pin',
    html: `
      <div style="
        display:inline-flex;
        align-items:center;
        justify-content:center;
        gap:4px;
        height:24px;
        padding:0 8px;
        border-radius:9999px;
        background:${bg};
        color:#FFFFFF;
        border:2px solid #FFFFFF;
        box-shadow:0 3px 9px rgba(15,23,42,0.38);
        font-family:'Be Vietnam Pro',system-ui,sans-serif;
        font-size:10px;
        font-weight:800;
        white-space:nowrap;
        line-height:1;
        transform:translateX(-50%);
        position:relative;
        left:50%;
      ">
        ${ticketSvg}
        <span>${escapeHtml(label)}</span>
      </div>
    `,
    iconSize: [96, 26],
    iconAnchor: [48, 13],
  });
}
