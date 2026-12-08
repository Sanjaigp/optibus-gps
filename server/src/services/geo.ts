export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface OrderedStop extends GeoPoint {
  id: string;
  name: string;
  sequence: number;
}

const EARTH_RADIUS_METERS = 6371000;
export const STOP_REACHED_RADIUS_METERS = 60;

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function orderStopsForDirection<T extends { sequence: number }>(
  stops: T[],
  direction: string
): T[] {
  const sorted = [...stops].sort((a, b) => a.sequence - b.sequence);
  return direction === "inbound" ? sorted.reverse() : sorted;
}

/**
 * Finds the nearest stop within STOP_REACHED_RADIUS_METERS (60 m) that progresses
 * along the trip direction, returning the new lastPassedSequence if reached.
 */
export function detectPassedSequence(
  busPos: GeoPoint,
  stops: OrderedStop[],
  direction: string,
  currentLastPassedSequence: number | null
): number | null {
  if (stops.length === 0) return currentLastPassedSequence;

  const ordered = orderStopsForDirection(stops, direction);
  const currentIdx =
    currentLastPassedSequence === null
      ? -1
      : ordered.findIndex((s) => s.sequence === currentLastPassedSequence);

  let nearestEligible: { sequence: number; distance: number } | null = null;

  for (let i = Math.max(0, currentIdx); i < ordered.length; i++) {
    const stop = ordered[i];
    const dist = haversineMeters(busPos, stop);
    if (dist <= STOP_REACHED_RADIUS_METERS) {
      if (!nearestEligible || dist < nearestEligible.distance) {
        nearestEligible = { sequence: stop.sequence, distance: dist };
      }
    }
  }

  return nearestEligible ? nearestEligible.sequence : currentLastPassedSequence;
}

export function getNextStop<T extends OrderedStop>(
  stops: T[],
  direction: string,
  lastPassedSequence: number | null
): T | null {
  const ordered = orderStopsForDirection(stops, direction);
  if (ordered.length === 0) return null;
  if (lastPassedSequence === null) return ordered[0];

  const idx = ordered.findIndex((s) => s.sequence === lastPassedSequence);
  if (idx === -1) return ordered[0];
  if (idx + 1 < ordered.length) return ordered[idx + 1];
  return null;
}

export function distanceAlongRouteMeters(
  busPos: GeoPoint,
  stops: OrderedStop[],
  direction: string,
  lastPassedSequence: number | null,
  targetStopId: string
): number | null {
  const ordered = orderStopsForDirection(stops, direction);
  const targetIdx = ordered.findIndex((s) => s.id === targetStopId);
  if (targetIdx === -1) return null;

  const lastIdx =
    lastPassedSequence === null
      ? -1
      : ordered.findIndex((s) => s.sequence === lastPassedSequence);

  if (targetIdx <= lastIdx) {
    return null; // Already passed
  }

  const nextIdx = lastIdx + 1;
  let total = haversineMeters(busPos, ordered[nextIdx]);
  for (let i = nextIdx; i < targetIdx; i++) {
    total += haversineMeters(ordered[i], ordered[i + 1]);
  }
  return total;
}
