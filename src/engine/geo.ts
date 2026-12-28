import type { LatLng, SpeedUnits } from '../types/slowy';

const EARTH_RADIUS_M = 6371008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineMeters(a: LatLng, b: LatLng): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearingDegrees(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;
  const dLng = (b.lng - a.lng) * DEG_TO_RAD;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360;
}

export function computeCumulativeDistances(path: LatLng[]): number[] {
  if (path.length === 0) return [];
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i += 1) {
    cum.push(cum[i - 1] + haversineMeters(path[i - 1], path[i]));
  }
  return cum;
}

export function interpolateAlongPolyline(
  path: LatLng[],
  cumDist: number[],
  targetMeters: number,
): { point: LatLng; headingDeg: number; segmentIndex: number } {
  if (path.length === 0) {
    return { point: { lat: 0, lng: 0 }, headingDeg: 0, segmentIndex: 0 };
  }
  if (path.length === 1 || targetMeters <= 0) {
    const headingDeg = path.length > 1 ? bearingDegrees(path[0], path[1]) : 0;
    return { point: path[0], headingDeg, segmentIndex: 0 };
  }
  const total = cumDist[cumDist.length - 1];
  if (targetMeters >= total) {
    const last = path.length - 1;
    return {
      point: path[last],
      headingDeg: bearingDegrees(path[last - 1], path[last]),
      segmentIndex: last - 1,
    };
  }

  let lo = 0;
  let hi = cumDist.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumDist[mid] <= targetMeters) lo = mid;
    else hi = mid;
  }

  const segStart = cumDist[lo];
  const segLen = Math.max(cumDist[hi] - segStart, 0.0001);
  const t = Math.min(1, Math.max(0, (targetMeters - segStart) / segLen));
  const a = path[lo];
  const b = path[hi];
  return {
    point: {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    },
    headingDeg: bearingDegrees(a, b),
    segmentIndex: lo,
  };
}

export function slicePolylineRange(
  path: LatLng[],
  cumDist: number[],
  startMeters: number,
  endMeters: number,
): LatLng[] {
  if (path.length < 2 || endMeters <= startMeters) return [];
  const start = interpolateAlongPolyline(path, cumDist, startMeters);
  const end = interpolateAlongPolyline(path, cumDist, endMeters);
  const slice: LatLng[] = [start.point];
  for (let i = 0; i < path.length; i += 1) {
    if (cumDist[i] > startMeters && cumDist[i] < endMeters) {
      slice.push(path[i]);
    }
  }
  slice.push(end.point);
  return slice;
}

export function projectPointOntoPolyline(
  point: LatLng,
  path: LatLng[],
  cumDist: number[],
): { distanceAlongMeters: number; distanceFromLineMeters: number } {
  if (path.length === 0) {
    return { distanceAlongMeters: 0, distanceFromLineMeters: Infinity };
  }
  if (path.length === 1) {
    return { distanceAlongMeters: 0, distanceFromLineMeters: haversineMeters(point, path[0]) };
  }

  let bestAlong = 0;
  let bestDist = Infinity;

  const cosLat = Math.cos(point.lat * DEG_TO_RAD);
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = path[i];
    const b = path[i + 1];
    const ax = (a.lng - point.lng) * cosLat;
    const ay = a.lat - point.lat;
    const bx = (b.lng - point.lng) * cosLat;
    const by = b.lat - point.lat;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    let t = 0;
    if (lenSq > 0) {
      t = Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lenSq));
    }
    const proj: LatLng = {
      lat: a.lat + (b.lat - a.lat) * t,
      lng: a.lng + (b.lng - a.lng) * t,
    };
    const d = haversineMeters(point, proj);
    if (d < bestDist) {
      bestDist = d;
      bestAlong = cumDist[i] + t * (cumDist[i + 1] - cumDist[i]);
    }
  }

  return { distanceAlongMeters: bestAlong, distanceFromLineMeters: bestDist };
}

export function displaySpeed(kmh: number, units: SpeedUnits): number {
  const safe = Number.isFinite(kmh) ? Math.max(0, kmh) : 0;
  return units === 'mph' ? Math.round(safe * 0.621371) : Math.round(safe);
}

export function unitLabel(units: SpeedUnits): string {
  return units === 'mph' ? 'mph' : 'km/h';
}

export function formatDistance(meters: number, units: SpeedUnits): string {
  const safe = Number.isFinite(meters) ? Math.max(0, meters) : 0;
  if (units === 'mph') {
    const miles = safe / 1609.344;
    if (miles < 0.2) return `${Math.round(safe * 3.28084)} ft`;
    return `${miles.toFixed(miles < 10 ? 1 : 0)} mi`;
  }
  if (safe < 1000) return `${Math.round(safe)} m`;
  const km = safe / 1000;
  return `${km.toFixed(km < 10 ? 1 : 0)} km`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const remSec = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${String(remSec).padStart(2, '0')}s`;
  return `${remSec}s`;
}

export function parseDurationString(duration?: string): number {
  if (!duration) return 0;
  const match = duration.match(/^([0-9.]+)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}
