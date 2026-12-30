import type { LatLng, MapBounds, Place } from '../types/map';
import { formatCoords, haversineDistance, parseCoordinateInput } from '../utils/formatters';

export class GeocodingError extends Error {
  code: 'NOT_FOUND' | 'NETWORK' | 'RATE_LIMITED' | 'ABORTED';

  constructor(code: GeocodingError['code'], message: string) {
    super(message);
    this.name = 'GeocodingError';
    this.code = code;
  }
}

interface PhotonFeature {
  geometry: {
    coordinates: [number, number];
  };
  properties: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    district?: string;
    suburb?: string;
    locality?: string;
    city?: string;
    county?: string;
    state?: string;
    country?: string;
    countrycode?: string;
    osm_value?: string;
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

interface NominatimAddress {
  amenity?: string;
  building?: string;
  tourism?: string;
  shop?: string;
  house_number?: string;
  road?: string;
  quarter?: string;
  neighbourhood?: string;
  suburb?: string;
  village?: string;
  town?: string;
  city_district?: string;
  county?: string;
  city?: string;
  state?: string;
  country?: string;
  country_code?: string;
}

interface NominatimItem {
  place_id: number;
  osm_id?: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  type?: string;
  category?: string;
  address?: NominatimAddress;
}

interface PopularPlaceEntry extends Place {
  aliases: string[];
}

const searchCache = new Map<string, Place[]>();
const MAX_CACHE_ENTRIES = 120;

const VN_POPULAR_PLACES: PopularPlaceEntry[] = [
  {
    id: 'vn_ho_hoan_kiem',
    name: 'Hồ Hoàn Kiếm',
    address: 'Phường Hàng Trống, Quận Hoàn Kiếm, Hà Nội, Việt Nam',
    lat: 21.028511,
    lng: 105.854165,
    category: 'Hồ / Sông',
    aliases: ['ho guom', 'bo ho', 'hoan kiem', 'kiem ho'],
  },
  {
    id: 'vn_lang_bac',
    name: 'Lăng Chủ tịch Hồ Chí Minh',
    address: 'Số 2 Hùng Vương, Điện Biên, Ba Đình, Hà Nội, Việt Nam',
    lat: 21.036781,
    lng: 105.834644,
    category: 'Di tích',
    aliases: ['lang bac', 'lang ho chu tich', 'quang truong ba dinh', 'ba dinh'],
  },
  {
    id: 'vn_noi_bai',
    name: 'Sân bay Quốc tế Nội Bài',
    address: 'Phú Minh, Sóc Sơn, Hà Nội, Việt Nam',
    lat: 21.221192,
    lng: 105.807178,
    category: 'Sân bay',
    aliases: ['noi bai', 'han', 'sb noi bai', 'san bay ha noi'],
  },
  {
    id: 'vn_tan_son_nhat',
    name: 'Sân bay Quốc tế Tân Sơn Nhất',
    address: 'Đường Trường Sơn, Phường 2, Quận Tân Bình, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.818797,
    lng: 106.651856,
    category: 'Sân bay',
    aliases: ['tsn', 'tan son nhat', 'sgn', 'sb tan son nhat', 'san bay tphcm', 'san bay sai gon'],
  },
  {
    id: 'vn_da_nang_airport',
    name: 'Sân bay Quốc tế Đà Nẵng',
    address: 'Đường Nguyễn Văn Linh, Hải Châu, Đà Nẵng, Việt Nam',
    lat: 16.053903,
    lng: 108.199188,
    category: 'Sân bay',
    aliases: ['dad', 'sb da nang', 'san bay da nang'],
  },
  {
    id: 'vn_ben_thanh',
    name: 'Chợ Bến Thành',
    address: 'Đường Lê Lợi, Phường Bến Thành, Quận 1, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.772547,
    lng: 106.698021,
    category: 'Chợ',
    aliases: ['ben thanh', 'cho ben thanh q1', 'sai gon'],
  },
  {
    id: 'vn_landmark_81',
    name: 'Landmark 81',
    address: '720A Điện Biên Phủ, Phường 22, Quận Bình Thạnh, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.794995,
    lng: 106.721857,
    category: 'Điểm tham quan',
    aliases: ['lm81', 'landmark', 'vinhomes central park'],
  },
  {
    id: 'vn_dinh_doc_lap',
    name: 'Dinh Độc Lập',
    address: '135 Nam Kỳ Khởi Nghĩa, Bến Thành, Quận 1, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.776994,
    lng: 106.695302,
    category: 'Di tích',
    aliases: ['dinh doc lap', 'hoi truong thong nhat'],
  },
  {
    id: 'vn_cau_rong',
    name: 'Cầu Rồng Đà Nẵng',
    address: 'Đường Nguyễn Văn Linh, Phước Ninh, Hải Châu, Đà Nẵng, Việt Nam',
    lat: 16.06104,
    lng: 108.227031,
    category: 'Điểm tham quan',
    aliases: ['cau rong', 'dragon bridge'],
  },
  {
    id: 'vn_hoi_an',
    name: 'Phố cổ Hội An',
    address: 'Thành phố Hội An, Quảng Nam, Việt Nam',
    lat: 15.880058,
    lng: 108.338047,
    category: 'Di tích',
    aliases: ['hoi an', 'pho co hoi an'],
  },
  {
    id: 'vn_ha_long',
    name: 'Vịnh Hạ Long',
    address: 'Thành phố Hạ Long, Quảng Ninh, Việt Nam',
    lat: 20.910051,
    lng: 107.183902,
    category: 'Điểm tham quan',
    aliases: ['ha long', 'bai chay', 'vinh ha long'],
  },
  {
    id: 'vn_hust',
    name: 'Đại học Bách Khoa Hà Nội',
    address: 'Số 1 Đại Cồ Việt, Bách Khoa, Hai Bà Trưng, Hà Nội, Việt Nam',
    lat: 21.005012,
    lng: 105.843133,
    category: 'Đại học',
    aliases: ['bk', 'bkhn', 'hust', 'bach khoa', 'dh bach khoa'],
  },
  {
    id: 'vn_bach_mai',
    name: 'Bệnh viện Bạch Mai',
    address: '78 Giải Phóng, Phương Mai, Đống Đa, Hà Nội, Việt Nam',
    lat: 21.002292,
    lng: 105.840736,
    category: 'Bệnh viện',
    aliases: ['bv bach mai', 'bach mai'],
  },
  {
    id: 'vn_bx_my_dinh',
    name: 'Bến xe Mỹ Đình',
    address: '20 Phạm Hùng, Mỹ Đình 2, Nam Từ Liêm, Hà Nội, Việt Nam',
    lat: 21.028219,
    lng: 105.778379,
    category: 'Bến xe',
    aliases: ['bx my dinh', 'my dinh'],
  },
  {
    id: 'vn_bx_mien_dong',
    name: 'Bến xe Miền Đông Mới',
    address: '501 Hoàng Hữu Nam, Long Bình, TP. Thủ Đức, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.879484,
    lng: 106.814141,
    category: 'Bến xe',
    aliases: ['bx mien dong', 'mien dong moi'],
  },
  {
    id: 'vn_ecopark',
    name: 'Khu đô thị Ecopark',
    address: 'Xuân Quan, Văn Giang, Hưng Yên, Việt Nam',
    lat: 20.955479,
    lng: 105.932425,
    category: 'Đơn vị hành chính',
    aliases: ['ecopark', 'kdt ecopark'],
  },
  {
    id: 'vn_times_city',
    name: 'Vinhomes Times City',
    address: '458 Minh Khai, Vĩnh Tuy, Hai Bà Trưng, Hà Nội, Việt Nam',
    lat: 20.995027,
    lng: 105.868516,
    category: 'Đơn vị hành chính',
    aliases: ['times city', 'time city'],
  },
  {
    id: 'vn_royal_city',
    name: 'Vinhomes Royal City',
    address: '72A Nguyễn Trãi, Thượng Đình, Thanh Xuân, Hà Nội, Việt Nam',
    lat: 21.003152,
    lng: 105.815262,
    category: 'Đơn vị hành chính',
    aliases: ['royal city', 'royal'],
  },
  {
    id: 'vn_aeon_long_bien',
    name: 'AEON Mall Long Biên',
    address: '27 Cổ Linh, Long Biên, Hà Nội, Việt Nam',
    lat: 21.026894,
    lng: 105.899416,
    category: 'Siêu thị',
    aliases: ['aeon long bien', 'tttm aeon long bien'],
  },
  {
    id: 'vn_aeon_tan_phu',
    name: 'AEON Mall Tân Phú Celadon',
    address: '30 Tân Thắng, Sơn Kỳ, Tân Phú, TP. Hồ Chí Minh, Việt Nam',
    lat: 10.801686,
    lng: 106.617752,
    category: 'Siêu thị',
    aliases: ['aeon tan phu', 'tttm aeon tan phu'],
  },
  {
    id: 'vn_phu_quoc',
    name: 'Phú Quốc',
    address: 'Thành phố Phú Quốc, Kiên Giang, Việt Nam',
    lat: 10.228945,
    lng: 103.957161,
    category: 'Thành phố',
    aliases: ['dao phu quoc', 'duong dong'],
  },
  {
    id: 'vn_da_lat',
    name: 'Đà Lạt',
    address: 'Thành phố Đà Lạt, Lâm Đồng, Việt Nam',
    lat: 11.940419,
    lng: 108.458313,
    category: 'Thành phố',
    aliases: ['da lat', 'dalat', 'ho xuan huong'],
  },
  {
    id: 'vn_sapa',
    name: 'Sa Pa',
    address: 'Thị xã Sa Pa, Lào Cai, Việt Nam',
    lat: 22.336361,
    lng: 103.843785,
    category: 'Thành phố',
    aliases: ['sapa', 'sa pa', 'fansipan'],
  },
  {
    id: 'vn_nha_trang',
    name: 'Nha Trang',
    address: 'Thành phố Nha Trang, Khánh Hòa, Việt Nam',
    lat: 12.238791,
    lng: 109.196749,
    category: 'Thành phố',
    aliases: ['nha trang', 'khanh hoa'],
  },
  {
    id: 'vn_hue',
    name: 'Thành phố Huế',
    address: 'Thừa Thiên Huế, Việt Nam',
    lat: 16.463713,
    lng: 107.590866,
    category: 'Thành phố',
    aliases: ['hue', 'dai noi hue', 'kinh thanh hue'],
  },
  {
    id: 'vn_can_tho',
    name: 'Cần Thơ',
    address: 'Thành phố Cần Thơ, Việt Nam',
    lat: 10.045162,
    lng: 105.746854,
    category: 'Thành phố',
    aliases: ['can tho', 'ben ninh kieu'],
  },
  {
    id: 'vn_hai_phong',
    name: 'Hải Phòng',
    address: 'Thành phố Hải Phòng, Việt Nam',
    lat: 20.844912,
    lng: 106.688084,
    category: 'Thành phố',
    aliases: ['hai phong', 'hp', 'cat ba'],
  },
  {
    id: 'vn_vung_tau',
    name: 'Vũng Tàu',
    address: 'Thành phố Vũng Tàu, Bà Rịa - Vũng Tàu, Việt Nam',
    lat: 10.34599,
    lng: 107.084261,
    category: 'Thành phố',
    aliases: ['vung tau', 'ba ria vung tau', 'brvt'],
  },
];

export function stripVietnameseDiacritics(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandVietnameseQuery(raw: string): string {
  let q = ` ${raw.trim().replace(/\s+/g, ' ')} `;
  if (q.trim().length === 0) return '';

  // City & common abbreviation expansions (Unicode-safe boundaries for Đ/đ)
  q = q.replace(/(^|[\s,.;:()/-])(tphcm|tp\.?\s*hcm|hcm)(?=[\s,.;:()/-]|$)/gi, '$1Thành phố Hồ Chí Minh');
  q = q.replace(/(^|[\s,.;:()/-])tttm(?=[\s,.;:()/-]|$)/gi, '$1Trung tâm thương mại');
  q = q.replace(/(^|[\s,.;:()/-])(kđt|kdt)(?=[\s,.;:()/-]|$)/gi, '$1Khu đô thị');
  q = q.replace(/(^|[\s,.;:()/-])kcn(?=[\s,.;:()/-]|$)/gi, '$1Khu công nghiệp');

  // Prefix abbreviations only when followed by more text
  q = q.replace(/(^|[\s,.;:()/-])(đh|dh)(?=\s+\S)/gi, '$1Đại học');
  q = q.replace(/(^|[\s,.;:()/-])bv(?=\s+\S)/gi, '$1Bệnh viện');
  q = q.replace(/(^|[\s,.;:()/-])bx(?=\s+\S)/gi, '$1Bến xe');
  q = q.replace(/(^|[\s,.;:()/-])sb(?=\s+\S)/gi, '$1Sân bay');

  // Administrative & road abbreviations
  q = q.replace(/(^|[\s,.;:()/-])q\.?\s*(\d{1,2})(?=[\s,.;:()/-]|$)/gi, '$1Quận $2');
  q = q.replace(/(^|[\s,.;:()/-])p\.?\s*(\d{1,2})(?=[\s,.;:()/-]|$)/gi, '$1Phường $2');
  q = q.replace(/(^|[\s,.;:()/-])ql\.?\s*(\d+[a-z]?)(?=[\s,.;:()/-]|$)/gi, '$1Quốc lộ $2');
  q = q.replace(/(^|[\s,.;:()/-])ct\.?\s*(\d+)(?=[\s,.;:()/-]|$)/gi, '$1Cao tốc $2');

  return q.replace(/\s+/g, ' ').trim();
}

function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

function dmsToDecimal(
  deg: string,
  min: string,
  sec: string,
  dir: string,
): number {
  const value = Number(deg) + Number(min) / 60 + Number(sec) / 3600;
  const upper = dir.toUpperCase();
  return upper === 'S' || upper === 'W' ? -value : value;
}

export function parseSmartLocationInput(
  input: string,
): { lat: number; lng: number; label?: string } | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // 1) Standard decimal lat, lng pair
  const plain = parseCoordinateInput(trimmed);
  if (plain) return plain;

  // 2) Google Maps URL formats: !3dLAT!4dLNG, @LAT,LNG, ?q=LAT,LNG, ll=LAT,LNG
  const dataPinMatch = trimmed.match(/!3d(-?\d{1,2}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/);
  if (dataPinMatch) {
    const lat = Number(dataPinMatch[1]);
    const lng = Number(dataPinMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, label: 'Vị trí từ Google Maps' };
    }
  }

  const atMatch = trimmed.match(/@(-?\d{1,2}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, label: 'Vị trí từ Google Maps' };
    }
  }

  const queryParamMatch = trimmed.match(/[?&](?:q|query|ll)=(-?\d{1,2}(?:\.\d+)?)(?:,|%2C)\s*(-?\d{1,3}(?:\.\d+)?)/i);
  if (queryParamMatch) {
    const lat = Number(queryParamMatch[1]);
    const lng = Number(queryParamMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, label: 'Vị trí từ liên kết bản đồ' };
    }
  }

  // 3) DMS format e.g. 21°01'42.6"N 105°51'15.0"E
  const dmsMatch = trimmed.match(
    /(\d{1,2})\s*[°d]\s*(\d{1,2})\s*['’m]\s*(\d{1,2}(?:\.\d+)?)\s*["”s]?\s*([NS])\s*[,;\s]\s*(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['’m]\s*(\d{1,2}(?:\.\d+)?)\s*["”s]?\s*([EW])/i,
  );
  if (dmsMatch) {
    const lat = dmsToDecimal(dmsMatch[1], dmsMatch[2], dmsMatch[3], dmsMatch[4]);
    const lng = dmsToDecimal(dmsMatch[5], dmsMatch[6], dmsMatch[7], dmsMatch[8]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, label: 'Tọa độ DMS' };
    }
  }

  return null;
}

const NEARBY_PATTERNS: Array<{
  keywords: string[];
  categoryQuery: string;
  label: string;
}> = [
  { keywords: ['ca phe', 'cafe', 'coffee', 'tra sua'], categoryQuery: 'cafe', label: 'Quán cà phê' },
  {
    keywords: ['an uong', 'nha hang', 'quan an', 'pho', 'com', 'bun', 'do an', 'restaurant'],
    categoryQuery: 'restaurant',
    label: 'Nhà hàng / Quán ăn',
  },
  { keywords: ['cay xang', 'tram xang', 'do xang', 'fuel', 'petrol'], categoryQuery: 'fuel', label: 'Trạm xăng' },
  { keywords: ['benh vien', 'phong kham', 'cap cuu', 'hospital'], categoryQuery: 'hospital', label: 'Bệnh viện' },
  { keywords: ['nha thuoc', 'hieu thuoc', 'pharmacy'], categoryQuery: 'pharmacy', label: 'Nhà thuốc' },
  { keywords: ['khach san', 'nha nghi', 'homestay', 'hotel'], categoryQuery: 'hotel', label: 'Khách sạn' },
  { keywords: ['sieu thi', 'tap hoa', 'vinmart', 'winmart', 'bach hoa', 'supermarket'], categoryQuery: 'supermarket', label: 'Siêu thị' },
  { keywords: ['ngan hang', 'cay atm', 'rut tien', 'atm', 'bank'], categoryQuery: 'atm', label: 'ATM / Ngân hàng' },
  { keywords: ['bai do xe', 'gui xe', 'bai giu xe', 'dau xe', 'parking'], categoryQuery: 'parking', label: 'Bãi đỗ xe' },
  { keywords: ['cong vien', 'park'], categoryQuery: 'park', label: 'Công viên' },
];

export function detectNearbyIntent(
  query: string,
): { categoryQuery: string; label: string } | null {
  const norm = stripVietnameseDiacritics(query);
  if (!/(gan day|gan toi|quanh day|xung quanh)/.test(norm)) return null;

  for (const entry of NEARBY_PATTERNS) {
    if (entry.keywords.some((kw) => norm.includes(kw))) {
      return { categoryQuery: entry.categoryQuery, label: entry.label };
    }
  }
  return null;
}

export function searchPopularVietnamPlaces(query: string): Place[] {
  const normQuery = stripVietnameseDiacritics(query);
  const expandedNorm = stripVietnameseDiacritics(expandVietnameseQuery(query));
  if (normQuery.length < 2) return [];

  const matched: Array<{ place: Place; score: number }> = [];
  for (const entry of VN_POPULAR_PLACES) {
    const normName = stripVietnameseDiacritics(entry.name);
    const normAddr = stripVietnameseDiacritics(entry.address);
    const normAliases = entry.aliases.map(stripVietnameseDiacritics);

    let score = 0;
    if (normName === normQuery || normName === expandedNorm) score = 120;
    else if (normAliases.includes(normQuery) || normAliases.includes(expandedNorm)) score = 110;
    else if (normName.startsWith(normQuery) || normName.startsWith(expandedNorm)) score = 85;
    else if (normAliases.some((a) => a.startsWith(normQuery))) score = 75;
    else if (normName.includes(normQuery) || normName.includes(expandedNorm)) score = 60;
    else if (normAliases.some((a) => a.includes(normQuery))) score = 50;
    else {
      const tokens = normQuery.split(' ').filter((t) => t.length >= 2);
      if (
        tokens.length >= 2 &&
        tokens.every(
          (t) =>
            normName.includes(t) ||
            normAddr.includes(t) ||
            normAliases.some((a) => a.includes(t)),
        )
      ) {
        score = 40;
      }
    }

    if (score > 0) {
      const { aliases: _, ...place } = entry;
      void _;
      matched.push({ place, score });
    }
  }

  return matched
    .sort((a, b) => b.score - a.score)
    .map((m) => m.place)
    .slice(0, 4);
}

function isInsideVietnam(lat: number, lng: number): boolean {
  return lat >= 8.18 && lat <= 23.39 && lng >= 102.14 && lng <= 109.46;
}

export function rankAndDedupePlaces(
  places: Place[],
  rawQuery: string,
  biasCenter?: LatLng,
): Place[] {
  const normQuery = stripVietnameseDiacritics(rawQuery);
  const normExpanded = stripVietnameseDiacritics(expandVietnameseQuery(rawQuery));
  const tokens = Array.from(
    new Set(
      normQuery
        .split(' ')
        .filter((t) => t.length >= 2),
    ),
  );
  const preferVietnam = !biasCenter || isInsideVietnam(biasCenter.lat, biasCenter.lng);

  // Deduplicate entries with the same normalized name within 150m OR any pair within 45m
  const deduped: Place[] = [];
  for (const candidate of places) {
    const candNormName = stripVietnameseDiacritics(candidate.name);
    const existingIdx = deduped.findIndex((existing) => {
      const dist = haversineDistance(existing, candidate);
      if (dist <= 45) return true;
      return dist <= 150 && stripVietnameseDiacritics(existing.name) === candNormName;
    });

    if (existingIdx === -1) {
      deduped.push(candidate);
    } else {
      const existing = deduped[existingIdx];
      const existingRichness = existing.address.length + (existing.category ? 12 : 0);
      const candRichness = candidate.address.length + (candidate.category ? 12 : 0);
      if (candRichness > existingRichness) {
        deduped[existingIdx] = candidate;
      }
    }
  }

  const scored = deduped.map((place, origIndex) => {
    const normName = stripVietnameseDiacritics(place.name);
    const normAddr = stripVietnameseDiacritics(place.address);
    let score = 0;

    if (normName === normQuery || normName === normExpanded) score += 100;
    else if (normName.startsWith(normQuery) || normName.startsWith(normExpanded)) score += 65;

    if (tokens.length > 0) {
      const allInName = tokens.every((t) => normName.includes(t));
      const allInAddr = tokens.every((t) => normName.includes(t) || normAddr.includes(t));
      if (allInName) score += 45;
      else if (allInAddr) score += 20;

      for (const t of tokens) {
        if (normName.includes(t)) score += 12;
        else if (normAddr.includes(t)) score += 5;
      }
    } else if (normQuery.length > 0) {
      if (normName.includes(normQuery)) score += 30;
      else if (normAddr.includes(normQuery)) score += 12;
    }

    if (preferVietnam && isInsideVietnam(place.lat, place.lng)) {
      score += 25;
    }

    if (biasCenter) {
      const distMeters = haversineDistance(biasCenter, place);
      if (distMeters < 2000) score += 30;
      else if (distMeters < 10000) score += 20;
      else if (distMeters < 50000) score += 12;
      else if (distMeters < 200000) score += 5;
    }

    if (place.category) score += 6;
    // Slight bonus for curated Vietnam landmarks
    if (place.id.startsWith('vn_')) score += 14;

    return { place, score, origIndex };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.origIndex - b.origIndex;
  });

  return scored.map((s) => s.place);
}

function linkAbortSignals(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => {
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      globalThis.clearTimeout(timeoutId);
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
    },
  };
}

function uniqueParts(parts: Array<string | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of parts) {
    const clean = part?.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function mapCategoryLabel(raw?: string): string | undefined {
  if (!raw) return undefined;
  const map: Record<string, string> = {
    cafe: 'Quán cà phê',
    restaurant: 'Nhà hàng',
    hotel: 'Khách sạn',
    hospital: 'Bệnh viện',
    pharmacy: 'Nhà thuốc',
    school: 'Trường học',
    university: 'Đại học',
    park: 'Công viên',
    supermarket: 'Siêu thị',
    fuel: 'Trạm xăng',
    bank: 'Ngân hàng',
    atm: 'ATM',
    parking: 'Bãi đỗ xe',
    museum: 'Bảo tàng',
    monument: 'Di tích',
    attraction: 'Điểm tham quan',
    bus_station: 'Bến xe',
    aerodrome: 'Sân bay',
    railway: 'Nhà ga',
    marketplace: 'Chợ',
    city: 'Thành phố',
    administrative: 'Đơn vị hành chính',
    water: 'Hồ / Sông',
  };
  return map[raw] || undefined;
}

function photonFeatureToPlace(feature: PhotonFeature): Place {
  const [lng, lat] = feature.geometry.coordinates;
  const p = feature.properties;
  const streetPart = uniqueParts([p.housenumber, p.street]).join(' ');
  const name = p.name?.trim() || streetPart || p.locality || p.city || formatCoords(lat, lng, 5);
  const addressParts = uniqueParts([
    p.name ? streetPart : undefined,
    p.suburb,
    p.district,
    p.locality,
    p.county,
    p.city,
    p.state,
    p.country,
  ]);
  const address = addressParts.join(', ') || formatCoords(lat, lng);

  return {
    id: `photon_${p.osm_type ?? 'n'}_${p.osm_id ?? `${lat.toFixed(5)}_${lng.toFixed(5)}`}`,
    name,
    address,
    lat,
    lng,
    category: mapCategoryLabel(p.osm_value),
  };
}

function nominatimItemToPlace(item: NominatimItem): Place {
  const lat = Number(item.lat);
  const lng = Number(item.lon);
  const addr = item.address;

  const streetPart = addr ? uniqueParts([addr.house_number, addr.road]).join(' ') : '';
  const fallbackName = item.display_name.split(',')[0]?.trim() || formatCoords(lat, lng, 5);
  const name =
    item.name?.trim() ||
    addr?.amenity ||
    addr?.tourism ||
    addr?.building ||
    addr?.shop ||
    fallbackName;

  const addressParts = addr
    ? uniqueParts([
        name !== streetPart ? streetPart : undefined,
        addr.quarter || addr.neighbourhood,
        addr.suburb || addr.village,
        addr.city_district || addr.town || addr.county,
        addr.city || addr.state,
        addr.country,
      ])
    : uniqueParts(item.display_name.split(','));

  return {
    id: `nom_${item.place_id}`,
    name,
    address: addressParts.join(', ') || item.display_name,
    lat,
    lng,
    category: mapCategoryLabel(item.type) || mapCategoryLabel(item.category),
  };
}

function setCache(key: string, value: Place[]): void {
  if (searchCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = searchCache.keys().next().value;
    if (oldestKey !== undefined) searchCache.delete(oldestKey);
  }
  searchCache.set(key, value);
}

async function fetchPhotonSearch(
  query: string,
  biasCenter: LatLng | undefined,
  signal: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams({
    q: query,
    limit: '8',
    lang: 'default',
  });
  if (biasCenter) {
    params.set('lat', biasCenter.lat.toFixed(4));
    params.set('lon', biasCenter.lng.toFixed(4));
  }

  const res = await fetch(`https://photon.komoot.io/api/?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Photon HTTP ${res.status}`);
  }
  const data = (await res.json()) as PhotonResponse;
  return (data.features ?? []).map(photonFeatureToPlace);
}

async function fetchNominatimSearch(
  query: string,
  countryCodes: string | undefined,
  signal: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    'accept-language': 'vi',
    addressdetails: '1',
    limit: '8',
  });
  if (countryCodes) {
    params.set('countrycodes', countryCodes);
  }

  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (res.status === 429) {
    throw new GeocodingError(
      'RATE_LIMITED',
      'Dịch vụ tìm kiếm đang quá tải, vui lòng thử lại sau ít giây.',
    );
  }
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const data = (await res.json()) as NominatimItem[];
  return data.map(nominatimItemToPlace);
}

export async function searchPlaces(
  query: string,
  biasCenter?: LatLng,
  externalSignal?: AbortSignal,
  bounds?: MapBounds,
): Promise<Place[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  // 1) Smart coordinates / Google Maps URL / DMS parser
  const parsedLoc = parseSmartLocationInput(trimmed);
  if (parsedLoc) {
    return [
      {
        id: `coord_${parsedLoc.lat.toFixed(6)}_${parsedLoc.lng.toFixed(6)}`,
        name: parsedLoc.label
          ? `${parsedLoc.label} (${formatCoords(parsedLoc.lat, parsedLoc.lng, 5)})`
          : `Tọa độ ${formatCoords(parsedLoc.lat, parsedLoc.lng, 5)}`,
        address: formatCoords(parsedLoc.lat, parsedLoc.lng),
        lat: parsedLoc.lat,
        lng: parsedLoc.lng,
        category: 'Tọa độ',
      },
    ];
  }

  // 2) Natural Vietnamese "gần đây" intent search (e.g. "cây xăng gần đây")
  const nearbyIntent = detectNearbyIntent(trimmed);
  if (nearbyIntent && (bounds || biasCenter)) {
    const center = biasCenter ?? {
      lat: (bounds!.north + bounds!.south) / 2,
      lng: (bounds!.east + bounds!.west) / 2,
    };
    const searchBounds: MapBounds = bounds ?? {
      north: center.lat + 0.04,
      south: center.lat - 0.04,
      east: center.lng + 0.04,
      west: center.lng - 0.04,
    };
    const nearbyPlaces = await searchNearbyCategory(
      nearbyIntent.categoryQuery,
      searchBounds,
      center,
      externalSignal,
    );
    return nearbyPlaces.slice(0, 10);
  }

  const cacheKey = `${stripVietnameseDiacritics(trimmed)}|${biasCenter ? `${biasCenter.lat.toFixed(2)},${biasCenter.lng.toFixed(2)}` : 'none'}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const expanded = expandVietnameseQuery(trimmed);
  const localMatches = searchPopularVietnamPlaces(trimmed);

  // 3) Parallel dual-engine lookup: Photon + Nominatim (Vietnam priority)
  const photonAbort = linkAbortSignals(3200, externalSignal);
  const nomAbort = linkAbortSignals(4200, externalSignal);

  let photonResults: Place[] = [];
  let nomResults: Place[] = [];
  let nomError: unknown = null;
  let photonFailed = false;
  let nomFailed = false;

  try {
    const [photonSettled, nomSettled] = await Promise.allSettled([
      fetchPhotonSearch(expanded, biasCenter, photonAbort.signal),
      fetchNominatimSearch(expanded, 'vn', nomAbort.signal),
    ]);

    if (externalSignal?.aborted) {
      throw new GeocodingError('ABORTED', 'Đã hủy tìm kiếm.');
    }

    if (photonSettled.status === 'fulfilled') {
      photonResults = photonSettled.value;
    } else {
      photonFailed = true;
    }

    if (nomSettled.status === 'fulfilled') {
      nomResults = nomSettled.value;
    } else {
      nomFailed = true;
      nomError = nomSettled.reason;
    }
  } finally {
    photonAbort.cleanup();
    nomAbort.cleanup();
  }

  let merged = [...localMatches, ...photonResults, ...nomResults];

  // 4) Global Nominatim fallback when nothing matches (enables searching Tokyo, Paris, New York on 3D Globe)
  if (merged.length === 0) {
    const globalAbort = linkAbortSignals(5500, externalSignal);
    try {
      const globalResults = await fetchNominatimSearch(expanded, undefined, globalAbort.signal);
      merged = globalResults;
      nomError = null;
    } catch (err) {
      if (externalSignal?.aborted) {
        throw new GeocodingError('ABORTED', 'Đã hủy tìm kiếm.');
      }
      if (photonFailed && nomFailed) {
        if (err instanceof GeocodingError) throw err;
        if (nomError instanceof GeocodingError) throw nomError;
        throw new GeocodingError(
          'NETWORK',
          'Không thể kết nối dịch vụ tìm kiếm địa điểm. Vui lòng kiểm tra mạng và thử lại.',
        );
      }
    } finally {
      globalAbort.cleanup();
    }
  }

  const ranked = rankAndDedupePlaces(merged, trimmed, biasCenter).slice(0, 10);
  if (ranked.length > 0 || (!photonFailed && !nomFailed)) {
    setCache(cacheKey, ranked);
  }
  return ranked;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  externalSignal?: AbortSignal,
): Promise<Place> {
  // Primary: Nominatim reverse (rich Vietnamese administrative breakdown)
  const nomAbort = linkAbortSignals(5500, externalSignal);
  try {
    const params = new URLSearchParams({
      format: 'jsonv2',
      lat: String(lat),
      lon: String(lng),
      zoom: '18',
      addressdetails: '1',
      'accept-language': 'vi',
    });
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?${params.toString()}`, {
      signal: nomAbort.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as NominatimItem & { error?: string };
      if (!data.error && data.display_name) {
        return {
          ...nominatimItemToPlace(data),
          id: `rev_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          lat,
          lng,
        };
      }
      if (data.error) {
        throw new GeocodingError('NOT_FOUND', 'Không tìm thấy địa chỉ tại vị trí này.');
      }
    }
  } catch (err) {
    if (externalSignal?.aborted) {
      nomAbort.cleanup();
      throw new GeocodingError('ABORTED', 'Đã hủy tra cứu địa chỉ.');
    }
    if (err instanceof GeocodingError && err.code === 'NOT_FOUND') {
      nomAbort.cleanup();
      throw err;
    }
  } finally {
    nomAbort.cleanup();
  }

  // Fallback: Photon reverse
  const photonAbort = linkAbortSignals(4000, externalSignal);
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${encodeURIComponent(String(lat))}&lon=${encodeURIComponent(String(lng))}`,
      {
        signal: photonAbort.signal,
        headers: { Accept: 'application/json' },
      },
    );
    if (res.ok) {
      const data = (await res.json()) as PhotonResponse;
      const first = data.features?.[0];
      if (first) {
        return {
          ...photonFeatureToPlace(first),
          id: `rev_${lat.toFixed(6)}_${lng.toFixed(6)}`,
          lat,
          lng,
        };
      }
      throw new GeocodingError('NOT_FOUND', 'Không tìm thấy địa chỉ tại vị trí này.');
    }
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new GeocodingError('ABORTED', 'Đã hủy tra cứu địa chỉ.');
    }
    if (err instanceof GeocodingError) throw err;
  } finally {
    photonAbort.cleanup();
  }

  throw new GeocodingError('NOT_FOUND', 'Không tìm thấy địa chỉ chi tiết tại vị trí này.');
}

async function fetchNominatimBounded(
  query: string,
  bounds: MapBounds,
  signal: AbortSignal,
): Promise<Place[]> {
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query,
    viewbox: `${bounds.west.toFixed(5)},${bounds.north.toFixed(5)},${bounds.east.toFixed(5)},${bounds.south.toFixed(5)}`,
    bounded: '1',
    'accept-language': 'vi',
    addressdetails: '1',
    limit: '15',
  });
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (res.status === 429) {
    throw new GeocodingError(
      'RATE_LIMITED',
      'Dịch vụ tìm kiếm đang quá tải, vui lòng thử lại sau ít giây.',
    );
  }
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const data = (await res.json()) as NominatimItem[];
  return data.map(nominatimItemToPlace);
}

export async function searchNearbyCategory(
  query: string,
  bounds: MapBounds,
  center: LatLng,
  externalSignal?: AbortSignal,
): Promise<Place[]> {
  const nomAbort = linkAbortSignals(7500, externalSignal);
  try {
    let items = await fetchNominatimBounded(query, bounds, nomAbort.signal);
    if (items.length < 3) {
      const halfLat = Math.max(0.025, ((bounds.north - bounds.south) / 2) * 1.8);
      const halfLng = Math.max(0.025, ((bounds.east - bounds.west) / 2) * 1.8);
      const expanded: MapBounds = {
        north: center.lat + halfLat,
        south: center.lat - halfLat,
        east: center.lng + halfLng,
        west: center.lng - halfLng,
      };
      const wider = await fetchNominatimBounded(query, expanded, nomAbort.signal);
      const seen = new Set(items.map((p) => p.id));
      for (const p of wider) {
        if (!seen.has(p.id)) {
          seen.add(p.id);
          items.push(p);
        }
      }
    }

    return items
      .map((place) => ({
        place,
        dist: haversineDistance(center, { lat: place.lat, lng: place.lng }),
      }))
      .sort((a, b) => a.dist - b.dist)
      .map((x) => x.place);
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new GeocodingError('ABORTED', 'Đã hủy tìm kiếm.');
    }
    if (err instanceof GeocodingError) throw err;
    throw new GeocodingError(
      'NETWORK',
      'Không thể tải danh sách địa điểm quanh đây. Vui lòng thử lại.',
    );
  } finally {
    nomAbort.cleanup();
  }
}
