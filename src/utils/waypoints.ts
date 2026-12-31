import type { Place, Waypoint } from '../types/map';

// Never silently skip an unfinished stop or promote a stop to destination.
export function resolveWaypoints(waypoints: Waypoint[]) {
  return waypoints.length >= 2 &&
    waypoints.every((w): w is Waypoint & { place: Place } => w.place !== null)
    ? waypoints
    : [];
}

/**
 * Reorder waypoints immutably so any waypoint (origin A, intermediate stop,
 * or destination B) can be moved to any position freely.
 */
export function reorderWaypoints(
  waypoints: Waypoint[],
  fromIndex: number,
  toIndex: number,
): Waypoint[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= waypoints.length ||
    toIndex >= waypoints.length
  ) {
    return waypoints;
  }
  const next = [...waypoints];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

/**
 * Move a waypoint one slot up (-1) or down (+1).
 */
export function moveWaypointBy(
  waypoints: Waypoint[],
  index: number,
  delta: -1 | 1,
): Waypoint[] {
  return reorderWaypoints(waypoints, index, index + delta);
}

/**
 * Add a new stop smartly (Google Maps behavior):
 * - If the current destination already has a place selected, append the new
 *   empty slot at the end so the old destination becomes a stop and the new
 *   slot becomes destination B.
 * - Otherwise, insert the new stop right before the empty destination slot.
 */
export function addWaypointStop(
  waypoints: Waypoint[],
  newWaypoint: Waypoint,
  maxCount = 8,
): Waypoint[] {
  if (waypoints.length >= maxCount) return waypoints;
  const next = [...waypoints];
  const last = next[next.length - 1];
  if (!last || last.place !== null) {
    next.push(newWaypoint);
  } else {
    next.splice(Math.max(0, next.length - 1), 0, newWaypoint);
  }
  return next;
}

/**
 * Remove any waypoint (origin, intermediate stop, or destination) when more
 * than 2 slots exist; remaining waypoints automatically relabel A, 1..n, B.
 * When only 2 slots exist, clear the targeted slot instead of shrinking below 2.
 */
export function removeWaypointAt(waypoints: Waypoint[], id: string): Waypoint[] {
  if (waypoints.length > 2) {
    return waypoints.filter((w) => w.id !== id);
  }
  return waypoints.map((w) => (w.id === id ? { ...w, label: '', place: null } : w));
}
