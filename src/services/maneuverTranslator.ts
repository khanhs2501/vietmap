import type { ManeuverIconType } from '../types/map';

export interface OsrmManeuverRaw {
  type: string;
  modifier?: string;
  exit?: number;
  bearing_after?: number;
  bearing_before?: number;
  location: [number, number];
}

export interface OsrmStepRaw {
  name?: string;
  ref?: string;
  rotary_name?: string;
  destinations?: string;
  mode?: string;
  distance: number;
  duration: number;
  maneuver: OsrmManeuverRaw;
  intersections?: { lanes?: { valid?: boolean }[] }[];
}

export interface TranslateManeuverOptions {
  isIntermediateArrival?: boolean;
  stopNumber?: number;
}

function getRoadLabel(step: OsrmStepRaw): string {
  const cleanName = step.name?.trim() || '';
  const cleanRef = step.ref?.trim() || '';
  if (cleanName && cleanRef && !cleanName.includes(cleanRef)) {
    return `${cleanName} (${cleanRef})`;
  }
  return cleanName || cleanRef;
}

function getCardinalDirection(bearing?: number): string {
  if (bearing === undefined || !Number.isFinite(bearing)) return '';
  const normalized = ((bearing % 360) + 360) % 360;
  const directions = [
    'hướng Bắc',
    'hướng Đông Bắc',
    'hướng Đông',
    'hướng Đông Nam',
    'hướng Nam',
    'hướng Tây Nam',
    'hướng Tây',
    'hướng Tây Bắc',
  ];
  const index = Math.round(normalized / 45) % 8;
  return directions[index];
}

function getModifierInfo(modifier?: string): {
  verb: string;
  icon: ManeuverIconType;
  side: string;
} {
  switch (modifier) {
    case 'uturn':
      return { verb: 'Quay đầu', icon: 'uturn', side: '' };
    case 'sharp right':
      return { verb: 'Rẽ ngoặt sang phải', icon: 'sharp-right', side: 'bên phải' };
    case 'right':
      return { verb: 'Rẽ phải', icon: 'right', side: 'bên phải' };
    case 'slight right':
      return { verb: 'Chếch sang phải', icon: 'slight-right', side: 'bên phải' };
    case 'slight left':
      return { verb: 'Chếch sang trái', icon: 'slight-left', side: 'bên trái' };
    case 'left':
      return { verb: 'Rẽ trái', icon: 'left', side: 'bên trái' };
    case 'sharp left':
      return { verb: 'Rẽ ngoặt sang trái', icon: 'sharp-left', side: 'bên trái' };
    case 'straight':
    default:
      return { verb: 'Đi thẳng', icon: 'straight', side: '' };
  }
}

/**
 * Compute signed turn angle in [-180, 180] degrees:
 * positive = turning right (clockwise), negative = turning left (counter-clockwise).
 */
export function computeSignedTurnAngle(
  bearingBefore?: number,
  bearingAfter?: number,
): number | undefined {
  if (
    bearingBefore === undefined ||
    bearingAfter === undefined ||
    !Number.isFinite(bearingBefore) ||
    !Number.isFinite(bearingAfter)
  ) {
    return undefined;
  }
  let delta = ((bearingAfter - bearingBefore) % 360 + 540) % 360 - 180;
  if (delta === -180 && bearingAfter > bearingBefore) delta = 180;
  return delta;
}

export function classifyRoundaboutIcon(
  modifier?: string,
  turnAngle?: number,
  exit?: number,
): ManeuverIconType {
  if (modifier === 'uturn') return 'roundabout-uturn';
  if (modifier && modifier.includes('right')) return 'roundabout-right';
  if (modifier && modifier.includes('left')) return 'roundabout-left';
  if (modifier === 'straight') return 'roundabout-straight';

  if (turnAngle !== undefined && Number.isFinite(turnAngle)) {
    if (Math.abs(turnAngle) > 145) return 'roundabout-uturn';
    if (turnAngle >= 35) return 'roundabout-right';
    if (turnAngle <= -35) return 'roundabout-left';
    return 'roundabout-straight';
  }

  if (exit !== undefined && exit > 0) {
    if (exit === 1) return 'roundabout-right';
    if (exit === 2) return 'roundabout-straight';
    if (exit === 3) return 'roundabout-left';
    return 'roundabout-uturn';
  }

  return 'roundabout';
}

export interface TranslatedManeuver {
  instruction: string;
  iconType: ManeuverIconType;
  roundaboutExit?: number;
  turnAngle?: number;
  bearingAfter?: number;
}

export function translateManeuver(
  step: OsrmStepRaw,
  options?: TranslateManeuverOptions,
): TranslatedManeuver {
  const { type, modifier, exit, bearing_before, bearing_after } = step.maneuver;
  const road = getRoadLabel(step);
  const roadSuffix = road ? ` vào ${road}` : '';
  const ontoRoad = road ? ` trên ${road}` : '';
  const destSuffix = step.destinations?.trim() ? ` về phía ${step.destinations.trim()}` : '';
  const mod = getModifierInfo(modifier);
  const turnAngle = computeSignedTurnAngle(bearing_before, bearing_after);
  const validExit = exit !== undefined && exit > 0 ? exit : undefined;
  const baseMeta = {
    ...(turnAngle !== undefined ? { turnAngle } : {}),
    ...(bearing_after !== undefined && Number.isFinite(bearing_after)
      ? { bearingAfter: bearing_after }
      : {}),
  };

  if (step.mode === 'ferry' && type !== 'arrive') {
    const ferryText = road ? `Đi phà theo tuyến ${road}` : 'Lên phà để tiếp tục hành trình';
    return { instruction: ferryText, iconType: 'ferry', ...baseMeta };
  }

  switch (type) {
    case 'depart': {
      const cardinal = getCardinalDirection(bearing_after);
      const heading = cardinal ? ` về ${cardinal}` : '';
      const instruction = road
        ? `Xuất phát${heading}${ontoRoad}`
        : `Xuất phát${heading}`;
      return { instruction, iconType: 'depart', ...baseMeta };
    }

    case 'arrive': {
      const sideText =
        modifier === 'left'
          ? ', điểm nằm ở bên trái'
          : modifier === 'right'
            ? ', điểm nằm ở bên phải'
            : '';
      if (options?.isIntermediateArrival) {
        const stopLabel = options.stopNumber ? `điểm dừng ${options.stopNumber}` : 'điểm dừng trung gian';
        return {
          instruction: `Đến ${stopLabel}${sideText}`,
          iconType: 'arrive',
          ...baseMeta,
        };
      }
      return {
        instruction: `Bạn đã đến nơi${sideText}`,
        iconType: 'arrive',
        ...baseMeta,
      };
    }

    case 'turn':
    case 'end of road': {
      if (modifier === 'uturn') {
        return {
          instruction: road ? `Quay đầu${ontoRoad}` : 'Quay đầu lại',
          iconType: 'uturn',
          ...baseMeta,
        };
      }
      if (type === 'end of road' && modifier === 'straight') {
        return {
          instruction: road ? `Đi tiếp đến cuối đường${roadSuffix}` : 'Đi thẳng tiếp',
          iconType: 'straight',
          ...baseMeta,
        };
      }
      return {
        instruction: `${mod.verb}${roadSuffix}`,
        iconType: mod.icon,
        ...baseMeta,
      };
    }

    case 'new name': {
      return {
        instruction: road ? `Đi tiếp vào ${road}` : 'Đi thẳng tiếp',
        iconType: modifier ? mod.icon : 'straight',
        ...baseMeta,
      };
    }

    case 'continue': {
      if (modifier === 'uturn') {
        return {
          instruction: road ? `Quay đầu và đi tiếp${ontoRoad}` : 'Quay đầu và đi tiếp',
          iconType: 'uturn',
          ...baseMeta,
        };
      }
      if (modifier && modifier !== 'straight') {
        return {
          instruction: `${mod.verb} để đi tiếp${roadSuffix}`,
          iconType: mod.icon,
          ...baseMeta,
        };
      }
      return {
        instruction: road ? `Đi thẳng tiếp${ontoRoad}` : 'Đi thẳng tiếp',
        iconType: 'straight',
        ...baseMeta,
      };
    }

    case 'merge': {
      const mergeDir = mod.side ? ` sang ${mod.side}` : '';
      const mergeIcon: ManeuverIconType =
        modifier && modifier.includes('left')
          ? 'merge-left'
          : modifier && modifier.includes('right')
            ? 'merge-right'
            : 'merge';
      return {
        instruction: `Nhập làn${mergeDir}${roadSuffix}`,
        iconType: mergeIcon,
        ...baseMeta,
      };
    }

    case 'on ramp': {
      const rampDir = modifier && modifier !== 'straight' ? ` (${mod.verb.toLowerCase()})` : '';
      const rampIcon: ManeuverIconType =
        modifier && modifier.includes('left')
          ? 'ramp-left'
          : modifier && modifier.includes('right')
            ? 'ramp-right'
            : 'merge';
      return {
        instruction: `Đi vào đường dẫn${rampDir}${roadSuffix}${destSuffix}`,
        iconType: rampIcon,
        ...baseMeta,
      };
    }

    case 'off ramp': {
      const exitDir = mod.side ? ` phía ${mod.side}` : '';
      const rampIcon: ManeuverIconType =
        modifier && modifier.includes('left')
          ? 'ramp-left'
          : modifier && modifier.includes('right')
            ? 'ramp-right'
            : 'fork';
      return {
        instruction: `Rẽ ra lối thoát${exitDir}${roadSuffix}${destSuffix}`,
        iconType: rampIcon,
        ...baseMeta,
      };
    }

    case 'fork': {
      const isLeft = modifier === 'left' || modifier === 'slight left' || modifier === 'sharp left';
      const isRight =
        modifier === 'right' || modifier === 'slight right' || modifier === 'sharp right';
      const forkVerb = isLeft
        ? 'Đi nhánh bên trái'
        : isRight
          ? 'Đi nhánh bên phải'
          : 'Đi thẳng theo nhánh chính';
      const forkIcon: ManeuverIconType = isLeft
        ? 'fork-left'
        : isRight
          ? 'fork-right'
          : 'fork';
      return {
        instruction: `${forkVerb} tại ngã rẽ${roadSuffix}`,
        iconType: forkIcon,
        ...baseMeta,
      };
    }

    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': {
      const rotaryLabel = step.rotary_name?.trim()
        ? `vòng xuyến ${step.rotary_name.trim()}`
        : type === 'rotary'
          ? 'bùng binh'
          : 'vòng xuyến';
      const iconType = classifyRoundaboutIcon(modifier, turnAngle, validExit);
      if (validExit) {
        return {
          instruction: `Vào ${rotaryLabel}, rẽ ra ở lối thoát thứ ${validExit}${roadSuffix}`,
          iconType,
          roundaboutExit: validExit,
          ...baseMeta,
        };
      }
      if (modifier && modifier !== 'straight') {
        return {
          instruction: `Vào ${rotaryLabel}, ${mod.verb.toLowerCase()}${roadSuffix}`,
          iconType,
          ...baseMeta,
        };
      }
      return {
        instruction: `Vào ${rotaryLabel}${roadSuffix}`,
        iconType,
        ...baseMeta,
      };
    }

    case 'exit roundabout':
    case 'exit rotary': {
      const rotaryName = step.rotary_name?.trim()
        ? `vòng xuyến ${step.rotary_name.trim()}`
        : 'vòng xuyến';
      return {
        instruction: `Rời ${rotaryName}${roadSuffix}`,
        iconType: classifyRoundaboutIcon(modifier, turnAngle, validExit),
        ...(validExit ? { roundaboutExit: validExit } : {}),
        ...baseMeta,
      };
    }

    case 'use lane': {
      return {
        instruction: road ? `Đi đúng làn đường${ontoRoad}` : 'Giữ đúng làn đường hiện tại',
        iconType: modifier ? mod.icon : 'straight',
        ...baseMeta,
      };
    }

    case 'notification': {
      return {
        instruction: road ? `Lưu ý tuyến đường${ontoRoad}` : 'Tiếp tục di chuyển cẩn thận',
        iconType: 'straight',
        ...baseMeta,
      };
    }

    default: {
      return {
        instruction: road ? `${mod.verb}${roadSuffix}` : mod.verb,
        iconType: mod.icon,
        ...baseMeta,
      };
    }
  }
}
