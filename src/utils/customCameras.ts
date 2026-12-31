import type { SpeedSign } from '../types/map';

interface RawGeoJsonFeature {
  type?: unknown;
  geometry?: {
    type?: unknown;
    coordinates?: unknown;
  };
  properties?: {
    maxspeed?: unknown;
  };
}

interface RawFeatureCollection {
  type?: unknown;
  features?: unknown;
}

export function parseCustomCameraGeoJson(text: string): SpeedSign[] {
  const parsed = JSON.parse(text) as RawFeatureCollection;
  if (
    parsed?.type !== 'FeatureCollection' ||
    !Array.isArray(parsed.features) ||
    parsed.features.length < 1 ||
    parsed.features.length > 2000
  ) {
    throw new Error('Cần một FeatureCollection chứa từ 1 đến 2.000 điểm camera.');
  }

  const deduped = new Map<string, SpeedSign>();
  for (const rawFeature of parsed.features as RawGeoJsonFeature[]) {
    const coords = rawFeature?.geometry?.coordinates;
    if (
      rawFeature?.type !== 'Feature' ||
      rawFeature.geometry?.type !== 'Point' ||
      !Array.isArray(coords) ||
      !Number.isFinite(coords[0]) ||
      !Number.isFinite(coords[1]) ||
      Math.abs(coords[0]) > 180 ||
      Math.abs(coords[1]) > 90
    ) {
      throw new Error('Mỗi camera cần tọa độ Point theo thứ tự kinh độ, vĩ độ.');
    }

    const [lng, lat] = coords as [number, number];
    const rawSpeed = Number(rawFeature.properties?.maxspeed);
    const speedLimit =
      Number.isInteger(rawSpeed) && rawSpeed >= 10 && rawSpeed <= 150 ? rawSpeed : undefined;
    const key = `${lng.toFixed(6)}_${lat.toFixed(6)}`;
    deduped.set(key, {
      id: `local_${key}_${speedLimit ?? 0}`,
      kind: 'camera',
      lat,
      lng,
      speedLimit,
      cameraNote: 'Camera từ tệp cá nhân',
    });
  }

  return Array.from(deduped.values());
}
