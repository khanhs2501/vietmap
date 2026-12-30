import type { LatLng, RouteOption, RouteTollBooth } from '../types/map';
import { haversineDistance } from '../utils/formatters';

interface ExpresswayTariff {
  id: string;
  name: string;
  kind: 'closed' | 'open';
  vndPerKm?: number;
  flatFeeVnd?: number;
}

interface CuratedTollPlaza {
  id: string;
  expresswayId: string;
  name: string;
  lat: number;
  lng: number;
}

export interface OsmTollElement {
  id: string;
  name?: string;
  lat: number;
  lng: number;
  charge?: string;
}

interface OverpassTollResponse {
  elements?: Array<{
    type: 'node' | 'way';
    id: number;
    lat?: number;
    lon?: number;
    center?: { lat: number; lon: number };
    tags?: Record<string, string>;
  }>;
}

// Verified 2025-2026 Group 1 (xe dưới 12 chỗ, xe tải < 2 tấn) published VEC/VIDIFI/BOT reference rates
const VIETNAM_EXPRESSWAY_TARIFFS: Record<string, ExpresswayTariff> = {
  ct04_hn_hp: {
    id: 'ct04_hn_hp',
    name: 'Cao tốc Hà Nội – Hải Phòng (CT.04)',
    kind: 'closed',
    vndPerKm: 2100,
  },
  bach_dang: {
    id: 'bach_dang',
    name: 'Cầu Bạch Đằng',
    kind: 'open',
    flatFeeVnd: 41000,
  },
  ct01_pv_cg_nb: {
    id: 'ct01_pv_cg_nb',
    name: 'Cao tốc Pháp Vân – Cầu Giẽ – Ninh Bình (CT.01)',
    kind: 'closed',
    vndPerKm: 1500,
  },
  ct05_nb_lc: {
    id: 'ct05_nb_lc',
    name: 'Cao tốc Nội Bài – Lào Cai (CT.05)',
    kind: 'closed',
    vndPerKm: 1500,
  },
  ct06_hl_mc: {
    id: 'ct06_hl_mc',
    name: 'Cao tốc Hạ Long – Vân Đồn – Móng Cái (CT.06)',
    kind: 'closed',
    vndPerKm: 2100,
  },
  ct01_bg_ls: {
    id: 'ct01_bg_ls',
    name: 'Cao tốc Bắc Giang – Lạng Sơn (CT.01)',
    kind: 'closed',
    vndPerKm: 2100,
  },
  ct01_dn_qn: {
    id: 'ct01_dn_qn',
    name: 'Cao tốc Đà Nẵng – Quảng Ngãi (CT.01)',
    kind: 'closed',
    vndPerKm: 1500,
  },
  ct01_hcm_lt_dg: {
    id: 'ct01_hcm_lt_dg',
    name: 'Cao tốc TP.HCM – Long Thành – Dầu Giây (CT.01)',
    kind: 'closed',
    vndPerKm: 2240,
  },
  ct01_tl_mt: {
    id: 'ct01_tl_mt',
    name: 'Cao tốc Trung Lương – Mỹ Thuận (CT.01)',
    kind: 'closed',
    vndPerKm: 2091,
  },
  ct01_bl_lt: {
    id: 'ct01_bl_lt',
    name: 'Cao tốc Bến Lức – Long Thành (CT.01)',
    kind: 'closed',
    vndPerKm: 2000,
  },
  ct01_pt_dg: {
    id: 'ct01_pt_dg',
    name: 'Cao tốc Bắc – Nam (CT.01)',
    kind: 'closed',
    vndPerKm: 1300,
  },
  ct20_lk_pr: {
    id: 'ct20_lk_pr',
    name: 'Cao tốc Liên Khương – Prenn (CT.20)',
    kind: 'open',
    flatFeeVnd: 35000,
  },
};

const CURATED_VN_TOLL_PLAZAS: CuratedTollPlaza[] = [
  // CT.04 Hà Nội – Hải Phòng
  { id: 'plaza_hn_hp_start', expresswayId: 'ct04_hn_hp', name: 'Trạm đầu tuyến Hà Nội – Hải Phòng', lat: 20.9968, lng: 105.9445 },
  { id: 'plaza_hn_hp_ql39', expresswayId: 'ct04_hn_hp', name: 'Trạm thu phí QL39 Yên Mỹ', lat: 20.9163, lng: 106.0504 },
  { id: 'plaza_hn_hp_ql38b', expresswayId: 'ct04_hn_hp', name: 'Trạm thu phí QL38B Gia Lộc', lat: 20.8588, lng: 106.3086 },
  { id: 'plaza_hn_hp_ql10', expresswayId: 'ct04_hn_hp', name: 'Trạm thu phí QL10 An Lão', lat: 20.8184, lng: 106.5646 },
  { id: 'plaza_hn_hp_end', expresswayId: 'ct04_hn_hp', name: 'Trạm cuối tuyến Hải Phòng (ĐT353)', lat: 20.7931, lng: 106.7094 },
  // Cầu Bạch Đằng (BOT mở)
  { id: 'plaza_bach_dang', expresswayId: 'bach_dang', name: 'Trạm thu phí Cầu Bạch Đằng', lat: 20.8318, lng: 106.7848 },
  // CT.01 Pháp Vân – Cầu Giẽ – Ninh Bình
  { id: 'plaza_pv', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Pháp Vân', lat: 20.9542, lng: 105.8473 },
  { id: 'plaza_thuong_tin', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Thường Tín', lat: 20.8691, lng: 105.8629 },
  { id: 'plaza_van_diem', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Vạn Điểm', lat: 20.7689, lng: 105.8992 },
  { id: 'plaza_vuc_vong', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Vực Vòng', lat: 20.6401, lng: 105.9255 },
  { id: 'plaza_liem_tuyen', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Liêm Tuyền', lat: 20.5432, lng: 105.9516 },
  { id: 'plaza_cao_bo', expresswayId: 'ct01_pv_cg_nb', name: 'Trạm thu phí Cao Bồ', lat: 20.3037, lng: 106.0124 },
  // CT.05 Nội Bài – Lào Cai
  { id: 'plaza_nblc_km6', expresswayId: 'ct05_nb_lc', name: 'Trạm thu phí Km6 Nội Bài – Lào Cai', lat: 21.2256, lng: 105.7745 },
  { id: 'plaza_nblc_ic4', expresswayId: 'ct05_nb_lc', name: 'Trạm thu phí IC4 Tam Đảo', lat: 21.3372, lng: 105.5579 },
  { id: 'plaza_nblc_ic8', expresswayId: 'ct05_nb_lc', name: 'Trạm thu phí IC8 Phù Ninh', lat: 21.4488, lng: 105.3358 },
  { id: 'plaza_nblc_ic12', expresswayId: 'ct05_nb_lc', name: 'Trạm thu phí IC12 Yên Bái', lat: 21.6626, lng: 104.8805 },
  { id: 'plaza_nblc_km237', expresswayId: 'ct05_nb_lc', name: 'Trạm thu phí Km237 Lào Cai', lat: 22.4258, lng: 103.9721 },
  // CT.01 TP.HCM – Long Thành – Dầu Giây
  { id: 'plaza_long_phuoc', expresswayId: 'ct01_hcm_lt_dg', name: 'Trạm thu phí Long Phước', lat: 10.8037, lng: 106.8439 },
  { id: 'plaza_ql51_lt', expresswayId: 'ct01_hcm_lt_dg', name: 'Trạm thu phí QL51 Long Thành', lat: 10.7859, lng: 106.9708 },
  { id: 'plaza_dau_giay', expresswayId: 'ct01_hcm_lt_dg', name: 'Trạm thu phí Dầu Giây', lat: 10.9461, lng: 107.1436 },
  // CT.01 Trung Lương – Mỹ Thuận
  { id: 'plaza_tcn', expresswayId: 'ct01_tl_mt', name: 'Trạm thu phí Thân Cửu Nghĩa', lat: 10.4272, lng: 106.3095 },
  { id: 'plaza_cai_lay', expresswayId: 'ct01_tl_mt', name: 'Trạm thu phí Cai Lậy', lat: 10.4316, lng: 106.1204 },
  { id: 'plaza_an_thai_trung', expresswayId: 'ct01_tl_mt', name: 'Trạm thu phí An Thái Trung', lat: 10.3389, lng: 105.8938 },
  // CT.01 Đà Nẵng – Quảng Ngãi
  { id: 'plaza_tuy_loan', expresswayId: 'ct01_dn_qn', name: 'Trạm thu phí Túy Loan', lat: 15.9896, lng: 108.1333 },
  { id: 'plaza_tam_ky', expresswayId: 'ct01_dn_qn', name: 'Trạm thu phí Tam Kỳ', lat: 15.5417, lng: 108.4481 },
  { id: 'plaza_quang_ngai', expresswayId: 'ct01_dn_qn', name: 'Trạm thu phí Quảng Ngãi', lat: 15.1149, lng: 108.7634 },
  // CT.20 Liên Khương – Prenn
  { id: 'plaza_dinh_an', expresswayId: 'ct20_lk_pr', name: 'Trạm thu phí Định An', lat: 11.7734, lng: 108.4148 },
];

const OVERPASS_ENDPOINTS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const tollCache = new Map<string, RouteTollBooth[]>();
const MAX_TOLL_CACHE = 40;

export function formatVnd(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return '0đ';
  const rounded = Math.round(amount);
  return `${rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}đ`;
}

function parseOsmChargeVnd(raw?: string): number | null {
  if (!raw) return null;
  const normalized = raw.toLowerCase().replace(/[,.\s]/g, '');
  const match = normalized.match(/(\d{4,7})/);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num >= 1000 && num <= 2_000_000 ? num : null;
}

function buildCumulativeDistances(coords: [number, number][]): number[] {
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const prev = { lat: coords[i - 1][0], lng: coords[i - 1][1] };
    const curr = { lat: coords[i][0], lng: coords[i][1] };
    cum.push(cum[i - 1] + haversineDistance(prev, curr));
  }
  return cum;
}

function projectPointOnRoute(
  pt: LatLng,
  coords: [number, number][],
  cumDist: number[],
): { distanceToRoute: number; routeDistanceMeters: number; coordIndex: number } {
  const cosLat = Math.cos((pt.lat * Math.PI) / 180);
  let bestDist = Infinity;
  let bestRouteDist = 0;
  let bestIdx = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const ax = a[1] * cosLat;
    const ay = a[0];
    const bx = b[1] * cosLat;
    const by = b[0];
    const px = pt.lng * cosLat;
    const py = pt.lat;

    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 1e-18) {
      t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    }

    const projLat = a[0] + (b[0] - a[0]) * t;
    const projLng = a[1] + (b[1] - a[1]) * t;
    const d = haversineDistance(pt, { lat: projLat, lng: projLng });
    if (d < bestDist) {
      bestDist = d;
      const segLen = cumDist[i + 1] - cumDist[i];
      bestRouteDist = cumDist[i] + segLen * t;
      bestIdx = i;
    }
  }

  return {
    distanceToRoute: bestDist,
    routeDistanceMeters: bestRouteDist,
    coordIndex: bestIdx,
  };
}

interface MatchedCandidate {
  id: string;
  name: string;
  expresswayId?: string;
  expresswayName: string;
  lat: number;
  lng: number;
  routeDistanceMeters: number;
  coordIndex: number;
  chargeVnd: number | null;
  curated: boolean;
}

export function analyzeRouteTolls(
  route: RouteOption,
  osmTollElements: OsmTollElement[] = [],
): RouteTollBooth[] {
  const coords = route.coordinates;
  if (coords.length < 2) return [];

  const [[minLat, minLng], [maxLat, maxLng]] = route.bounds;
  const padDeg = 0.004; // ~440m bbox pre-filter
  const cumDist = buildCumulativeDistances(coords);
  const rawMatches: MatchedCandidate[] = [];

  for (const plaza of CURATED_VN_TOLL_PLAZAS) {
    if (
      plaza.lat < minLat - padDeg ||
      plaza.lat > maxLat + padDeg ||
      plaza.lng < minLng - padDeg ||
      plaza.lng > maxLng + padDeg
    ) {
      continue;
    }
    const proj = projectPointOnRoute(plaza, coords, cumDist);
    if (proj.distanceToRoute <= 200) {
      const tariff = VIETNAM_EXPRESSWAY_TARIFFS[plaza.expresswayId];
      rawMatches.push({
        id: plaza.id,
        name: plaza.name,
        expresswayId: plaza.expresswayId,
        expresswayName: tariff?.name ?? 'Đường cao tốc',
        lat: plaza.lat,
        lng: plaza.lng,
        routeDistanceMeters: proj.routeDistanceMeters,
        coordIndex: proj.coordIndex,
        chargeVnd: tariff?.flatFeeVnd ?? null,
        curated: true,
      });
    }
  }

  for (const el of osmTollElements) {
    if (
      el.lat < minLat - padDeg ||
      el.lat > maxLat + padDeg ||
      el.lng < minLng - padDeg ||
      el.lng > maxLng + padDeg
    ) {
      continue;
    }
    const proj = projectPointOnRoute(el, coords, cumDist);
    if (proj.distanceToRoute <= 200) {
      rawMatches.push({
        id: `osm_toll_${el.id}`,
        name: el.name?.trim() || 'Trạm thu phí BOT',
        expresswayName: 'Trạm thu phí trên tuyến',
        lat: el.lat,
        lng: el.lng,
        routeDistanceMeters: proj.routeDistanceMeters,
        coordIndex: proj.coordIndex,
        chargeVnd: parseOsmChargeVnd(el.charge),
        curated: false,
      });
    }
  }

  // Deduplicate booths within 700m, preferring curated/named records
  const deduped: MatchedCandidate[] = [];
  for (const cand of rawMatches) {
    const existingIdx = deduped.findIndex(
      (ex) => haversineDistance(ex, cand) <= 700,
    );
    if (existingIdx === -1) {
      deduped.push(cand);
    } else {
      const existing = deduped[existingIdx];
      if (!existing.curated && cand.curated) {
        deduped[existingIdx] = cand;
      } else if (
        existing.curated === cand.curated &&
        existing.name === 'Trạm thu phí BOT' &&
        cand.name !== 'Trạm thu phí BOT'
      ) {
        deduped[existingIdx] = cand;
      }
    }
  }

  deduped.sort((a, b) => a.routeDistanceMeters - b.routeDistanceMeters);

  // Group curated closed-expressway plazas so entry booth = 0đ, exit booth = segment distance * tariff
  const closedGroups = new Map<string, MatchedCandidate[]>();
  for (const c of deduped) {
    if (c.expresswayId) {
      const tariff = VIETNAM_EXPRESSWAY_TARIFFS[c.expresswayId];
      if (tariff?.kind === 'closed') {
        const arr = closedGroups.get(c.expresswayId) ?? [];
        arr.push(c);
        closedGroups.set(c.expresswayId, arr);
      }
    }
  }

  const results: RouteTollBooth[] = [];
  const handledClosedIds = new Set<string>();

  for (const c of deduped) {
    if (c.expresswayId) {
      const tariff = VIETNAM_EXPRESSWAY_TARIFFS[c.expresswayId];
      if (tariff?.kind === 'closed' && tariff.vndPerKm) {
        if (handledClosedIds.has(c.expresswayId)) continue;
        handledClosedIds.add(c.expresswayId);
        const group = closedGroups.get(c.expresswayId) ?? [c];
        if (group.length >= 2) {
          const entry = group[0];
          const exit = group[group.length - 1];
          const segKm = Math.max(
            1,
            (exit.routeDistanceMeters - entry.routeDistanceMeters) / 1000,
          );
          const feeVnd = Math.max(
            10000,
            Math.round((segKm * tariff.vndPerKm) / 1000) * 1000,
          );
          results.push({
            id: entry.id,
            name: entry.name,
            expresswayName: tariff.name,
            lat: entry.lat,
            lng: entry.lng,
            routeDistanceMeters: entry.routeDistanceMeters,
            coordIndex: entry.coordIndex,
            boothRole: 'entry',
            feeVnd: 0,
            feeNote: 'Quét thẻ ETC đầu vào (0đ)',
          });
          results.push({
            id: exit.id,
            name: exit.name,
            expresswayName: tariff.name,
            lat: exit.lat,
            lng: exit.lng,
            routeDistanceMeters: exit.routeDistanceMeters,
            coordIndex: exit.coordIndex,
            boothRole: 'exit',
            feeVnd,
            feeNote: `Thu phí kín ETC (~${Math.round(segKm)} km · Xe <12 chỗ)`,
          });
        } else {
          const single = group[0];
          const distFromStart = single.routeDistanceMeters;
          const distToEnd = Math.max(0, route.distance - single.routeDistanceMeters);
          const estMeters = Math.min(
            route.distance,
            Math.max(distFromStart, distToEnd),
          );
          const segKm = Math.max(1, estMeters / 1000);
          const feeVnd = Math.max(
            10000,
            Math.round((segKm * tariff.vndPerKm) / 1000) * 1000,
          );
          results.push({
            id: single.id,
            name: single.name,
            expresswayName: tariff.name,
            lat: single.lat,
            lng: single.lng,
            routeDistanceMeters: single.routeDistanceMeters,
            coordIndex: single.coordIndex,
            boothRole: 'exit',
            feeVnd,
            feeNote: `Ước tính thu phí kín ETC (~${Math.round(segKm)} km · Xe <12 chỗ)`,
          });
        }
        continue;
      }

      if (tariff?.kind === 'open' && tariff.flatFeeVnd) {
        results.push({
          id: c.id,
          name: c.name,
          expresswayName: tariff.name,
          lat: c.lat,
          lng: c.lng,
          routeDistanceMeters: c.routeDistanceMeters,
          coordIndex: c.coordIndex,
          boothRole: 'open',
          feeVnd: tariff.flatFeeVnd,
          feeNote: 'Trạm thu phí ETC lượt · Xe <12 chỗ',
        });
        continue;
      }
    }

    // Unlisted OSM toll booth
    results.push({
      id: c.id,
      name: c.name,
      expresswayName: c.expresswayName,
      lat: c.lat,
      lng: c.lng,
      routeDistanceMeters: c.routeDistanceMeters,
      coordIndex: c.coordIndex,
      boothRole: 'open',
      feeVnd: c.chargeVnd,
      feeNote:
        c.chargeVnd !== null
          ? 'Theo dữ liệu thẻ charge OpenStreetMap'
          : 'Trạm thu phí ETC (chưa có biểu giá)',
    });
  }

  return results.sort((a, b) => a.routeDistanceMeters - b.routeDistanceMeters);
}

function linkTollTimeout(timeoutMs: number, externalSignal?: AbortSignal) {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => {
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
      globalThis.clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener('abort', onAbort);
    },
  };
}

export async function fetchRouteTolls(
  route: RouteOption,
  externalSignal?: AbortSignal,
): Promise<RouteTollBooth[]> {
  const [[minLat, minLng], [maxLat, maxLng]] = route.bounds;
  const cacheKey = `${route.id}|${minLat.toFixed(3)},${minLng.toFixed(3)}|${maxLat.toFixed(3)},${maxLng.toFixed(3)}|${Math.round(route.distance / 100)}`;
  const cached = tollCache.get(cacheKey);
  if (cached) return cached;

  const baseTolls = analyzeRouteTolls(route);
  const spanLat = maxLat - minLat;
  const spanLng = maxLng - minLng;

  // Skip Overpass query for very long cross-country routes to avoid timeouts
  if (spanLat > 2.8 || spanLng > 2.8) {
    return baseTolls;
  }

  const bbox = `${(minLat - 0.006).toFixed(4)},${(minLng - 0.006).toFixed(4)},${(maxLat + 0.006).toFixed(4)},${(maxLng + 0.006).toFixed(4)}`;
  const query = `[out:json][timeout:6];(node["barrier"="toll_booth"](${bbox});way["barrier"="toll_booth"](${bbox}););out center tags 60;`;

  for (const endpoint of OVERPASS_ENDPOINTS) {
    const { signal, cleanup } = linkTollTimeout(6000, externalSignal);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: `data=${encodeURIComponent(query)}`,
        signal,
      });
      if (!res.ok) continue;

      const data = (await res.json()) as OverpassTollResponse;
      const osmItems: OsmTollElement[] = [];
      for (const el of data.elements ?? []) {
        const lat = el.type === 'node' ? el.lat : el.center?.lat;
        const lng = el.type === 'node' ? el.lon : el.center?.lon;
        if (lat === undefined || lng === undefined) continue;
        osmItems.push({
          id: `${el.type}_${el.id}`,
          name: el.tags?.name,
          lat,
          lng,
          charge: el.tags?.charge,
        });
      }

      const merged = analyzeRouteTolls(route, osmItems);
      if (tollCache.size >= MAX_TOLL_CACHE) {
        const oldest = tollCache.keys().next().value;
        if (oldest !== undefined) tollCache.delete(oldest);
      }
      tollCache.set(cacheKey, merged);
      return merged;
    } catch {
      if (externalSignal?.aborted) return baseTolls;
    } finally {
      cleanup();
    }
  }

  return baseTolls;
}
