import type {
  ActiveSectionTelemetry,
  CameraZone,
  LatLng,
  SlowyEvaluation,
  SlowyMood,
} from '../types/slowy';
import {
  computeCumulativeDistances,
  interpolateAlongPolyline,
  slicePolylineRange,
} from './geo';

export function evaluateSectionZone(
  zone: CameraZone,
  progressMeters: number,
  elapsedSeconds: number,
  currentSpeedKmh: number,
  toleranceKmh: number,
  phase: 'approaching' | 'inside' = 'inside',
  distanceToEntryMeters = 0,
): ActiveSectionTelemetry {
  const corridorLen = Math.max(zone.corridorLengthMeters, 100);
  const safeProgress = Math.min(corridorLen, Math.max(0, progressMeters));
  const safeElapsed = Math.max(elapsedSeconds, 0.5);
  const sectionAvgSpeedKmh =
    phase === 'inside' ? (safeProgress / safeElapsed) * 3.6 : currentSpeedKmh;
  const remainingMeters = Math.max(0, corridorLen - safeProgress);
  const minTotalSeconds = corridorLen / (Math.max(zone.speedLimitKmh, 10) / 3.6);
  const remainingMinSeconds = minTotalSeconds - (phase === 'inside' ? safeElapsed : 0);

  let recoveryCritical = false;
  let recommendedCruiseKmh = zone.speedLimitKmh;
  if (phase === 'inside') {
    if (remainingMinSeconds <= 0) {
      recoveryCritical = true;
      recommendedCruiseKmh = Math.max(15, Math.round(zone.speedLimitKmh * 0.5));
    } else {
      const targetRaw = (remainingMeters / remainingMinSeconds) * 3.6;
      recommendedCruiseKmh = Math.max(
        15,
        Math.min(zone.speedLimitKmh, Math.round(targetRaw)),
      );
    }
  }

  const cruiseMps = Math.max(currentSpeedKmh, 5) / 3.6;
  const projectedTotalSeconds =
    (phase === 'inside' ? safeElapsed : 0) + remainingMeters / cruiseMps;
  const projectedExitAvgKmh =
    phase === 'inside'
      ? (corridorLen / Math.max(projectedTotalSeconds, 0.5)) * 3.6
      : currentSpeedKmh;

  const marginKmh = zone.speedLimitKmh - sectionAvgSpeedKmh;

  let status: 'safe' | 'caution' | 'fine_risk' = 'safe';
  if (phase === 'inside') {
    if (
      sectionAvgSpeedKmh > zone.speedLimitKmh ||
      projectedExitAvgKmh > zone.speedLimitKmh + toleranceKmh
    ) {
      status = 'fine_risk';
    } else if (
      currentSpeedKmh > zone.speedLimitKmh + 1 ||
      projectedExitAvgKmh > zone.speedLimitKmh
    ) {
      status = 'caution';
    }
  } else if (currentSpeedKmh > zone.speedLimitKmh + toleranceKmh) {
    status = 'caution';
  }

  return {
    zone,
    phase,
    distanceToEntryMeters: Math.max(0, distanceToEntryMeters),
    progressMeters: safeProgress,
    remainingMeters,
    elapsedSeconds: phase === 'inside' ? safeElapsed : 0,
    minTotalSeconds,
    remainingMinSeconds: Math.max(0, remainingMinSeconds),
    sectionAvgSpeedKmh,
    projectedExitAvgKmh,
    recommendedCruiseKmh,
    recoveryCritical,
    marginKmh,
    status,
  };
}

export function evaluateSlowyMood(params: {
  currentSpeedKmh: number;
  activeLimitKmh: number;
  sectionTelemetry: ActiveSectionTelemetry | null;
  approachingZone: CameraZone | null;
  recentAccelMps2: number;
  isDriving: boolean;
  toleranceKmh: number;
}): SlowyEvaluation {
  const {
    currentSpeedKmh,
    activeLimitKmh,
    sectionTelemetry,
    approachingZone,
    recentAccelMps2,
    isDriving,
    toleranceKmh,
  } = params;

  const harshBrake = recentAccelMps2 < -3.5;
  const harshAccel = recentAccelMps2 > 3.2;

  if (sectionTelemetry?.phase === 'inside' && sectionTelemetry.status === 'fine_risk') {
    return {
      mood: 'red',
      headline: 'Slow down now — fine risk!',
      subline: sectionTelemetry.recoveryCritical
        ? `Hold near ${sectionTelemetry.recommendedCruiseKmh} km/h to shed avg speed before exit.`
        : `Section avg ${Math.round(sectionTelemetry.sectionAvgSpeedKmh)} km/h exceeds ${sectionTelemetry.zone.speedLimitKmh}. Cruise ≤ ${sectionTelemetry.recommendedCruiseKmh}.`,
      fineRisk: true,
    };
  }

  if (isDriving && currentSpeedKmh > activeLimitKmh + toleranceKmh + 2) {
    return {
      mood: 'red',
      headline: 'Over the limit',
      subline: `Ease off to ${activeLimitKmh} km/h to stay safe and keep your score green.`,
      fineRisk: true,
    };
  }

  if (isDriving && harshBrake) {
    return {
      mood: 'red',
      headline: 'Harsh braking detected',
      subline: 'Look further ahead and decelerate gradually to protect tires and passengers.',
      fineRisk: false,
    };
  }

  if (isDriving && harshAccel) {
    return {
      mood: 'red',
      headline: 'Hard acceleration spike',
      subline: 'Smooth throttle saves fuel and prevents overshooting the speed limit.',
      fineRisk: false,
    };
  }

  if (!isDriving || currentSpeedKmh < 8) {
    return {
      mood: 'yellow',
      headline: 'Slowy standing by',
      subline: approachingZone
        ? `${approachingZone.title} ahead (${approachingZone.speedLimitKmh} km/h avg zone).`
        : 'Set a route or start driving to activate live speed coaching.',
      fineRisk: false,
    };
  }

  if (approachingZone && currentSpeedKmh > approachingZone.speedLimitKmh) {
    return {
      mood: 'yellow',
      headline: 'Avg camera zone ahead',
      subline: `Drop to ${approachingZone.speedLimitKmh} km/h before the entry gantry.`,
      fineRisk: false,
    };
  }

  if (
    sectionTelemetry?.phase === 'inside' &&
    sectionTelemetry.status === 'caution'
  ) {
    return {
      mood: 'yellow',
      headline: 'Watch corridor average',
      subline: `Projected exit avg is ${Math.round(sectionTelemetry.projectedExitAvgKmh)} km/h. Hold ≤ ${sectionTelemetry.recommendedCruiseKmh}.`,
      fineRisk: false,
    };
  }

  if (currentSpeedKmh > activeLimitKmh + 1) {
    return {
      mood: 'yellow',
      headline: 'Slightly above limit',
      subline: `Trim back to ${activeLimitKmh} km/h to turn Slowy green again.`,
      fineRisk: false,
    };
  }

  return {
    mood: 'green',
    headline: sectionTelemetry?.phase === 'inside' ? 'Perfect corridor pace' : 'Smooth & safe driving',
    subline:
      sectionTelemetry?.phase === 'inside'
        ? `Section avg ${Math.round(sectionTelemetry.sectionAvgSpeedKmh)} km/h — well inside the ${sectionTelemetry.zone.speedLimitKmh} limit.`
        : `Cruising smoothly at ${Math.round(currentSpeedKmh)} km/h under the ${activeLimitKmh} limit.`,
    fineRisk: false,
  };
}

export function computeBehaviorScore(params: {
  greenSec: number;
  yellowSec: number;
  redSec: number;
  harshEvents: number;
  zonesClearedSafely: number;
  zonesViolated: number;
}): number {
  const total = params.greenSec + params.yellowSec + params.redSec;
  if (total < 1) return 100;
  const weighted =
    (params.greenSec * 100 + params.yellowSec * 78 + params.redSec * 22) / total;
  const penalty = params.harshEvents * 4 + params.zonesViolated * 10;
  const bonus = params.zonesClearedSafely * 3;
  return Math.max(0, Math.min(100, Math.round(weighted - penalty + bonus)));
}

export function getDominantMood(
  greenSec: number,
  yellowSec: number,
  redSec: number,
): SlowyMood {
  if (redSec >= greenSec && redSec >= yellowSec && redSec > 0) return 'red';
  if (greenSec >= yellowSec && greenSec > 0) return 'green';
  return 'yellow';
}

export function buildSimulatedCorridorOnRoute(
  decodedPath: LatLng[],
  speedLimitKmh: number,
): CameraZone | null {
  if (decodedPath.length < 2) return null;
  const cum = computeCumulativeDistances(decodedPath);
  const total = cum[cum.length - 1];
  if (total < 400) return null;

  const startDist = total * 0.22;
  const desiredEnd = total * 0.62;
  const maxLen = Math.min(6000, desiredEnd - startDist);
  const corridorLen = Math.max(Math.min(600, total * 0.4), maxLen);
  const endDist = Math.min(total - 80, startDist + corridorLen);
  if (endDist <= startDist + 100) return null;

  const startPt = interpolateAlongPolyline(decodedPath, cum, startDist).point;
  const endPt = interpolateAlongPolyline(decodedPath, cum, endDist).point;
  const polylinePath = slicePolylineRange(decodedPath, cum, startDist, endDist);

  return {
    id: 'sim-route-avg-camera',
    ownerId: 'training',
    reporterName: 'Slowy Route Trainer',
    kind: 'avg_camera',
    title: 'Training Avg-Speed Corridor',
    speedLimitKmh: Math.min(200, Math.max(20, Math.round(speedLimitKmh))),
    corridorLengthMeters: Math.round(endDist - startDist),
    startLat: startPt.lat,
    startLng: startPt.lng,
    endLat: endPt.lat,
    endLng: endPt.lng,
    isPublic: false,
    confirmCount: 0,
    confirmedBy: [],
    isSimulated: true,
    polylinePath,
    startDistanceOnRoute: startDist,
    endDistanceOnRoute: endDist,
  };
}
