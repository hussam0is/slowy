import type {
  ActiveSectionTelemetry,
  SlowyEvaluation,
  SpeedUnits,
  TripTelemetry,
} from '../types/slowy';
import { displaySpeed, formatDistance, formatDuration, unitLabel } from './geo';

let lastSpokenAt = 0;

export function speakSlowy(text: string, enabled: boolean, force = false): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  const now = Date.now();
  if (!force && now - lastSpokenAt < 8000) return;
  lastSpokenAt = now;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.pitch = 1.05;
    utter.volume = 0.9;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore browser speech synthesis restrictions silently.
  }
}

export type QuickAskId = 'why_color' | 'beat_camera' | 'stats' | 'how_works';

export function answerQuickAsk(
  id: QuickAskId,
  params: {
    evaluation: SlowyEvaluation;
    telemetry: TripTelemetry;
    section: ActiveSectionTelemetry | null;
    units: SpeedUnits;
    activeLimitKmh: number;
  },
): string {
  const { evaluation, telemetry, section, units, activeLimitKmh } = params;
  const u = unitLabel(units);

  if (id === 'why_color') {
    if (evaluation.mood === 'red') {
      return `I'm Red right now because: ${evaluation.headline}. ${evaluation.subline}`;
    }
    if (evaluation.mood === 'green') {
      return `I'm Green! You're cruising smoothly at ${displaySpeed(telemetry.currentSpeedKmh, units)} ${u} within the ${displaySpeed(activeLimitKmh, units)} ${u} limit with gentle braking and acceleration.`;
    }
    return `I'm Yellow — standby or caution. ${evaluation.subline}`;
  }

  if (id === 'beat_camera') {
    if (!section) {
      return 'You are not inside an average-speed camera zone right now. Start a route with the training corridor or report a real corridor with "+ Report" and I will calculate your exact safe exit pace.';
    }
    if (section.phase === 'approaching') {
      return `${section.zone.title} starts in ${formatDistance(section.distanceToEntryMeters, units)}. Enter at or below ${displaySpeed(section.zone.speedLimitKmh, units)} ${u} so you never build a speed debt.`;
    }
    if (section.recoveryCritical) {
      return `Your elapsed time is already tight — slow safely toward ${displaySpeed(section.recommendedCruiseKmh, units)} ${u} where traffic allows over the remaining ${formatDistance(section.remainingMeters, units)} to bring your corridor average back down.`;
    }
    return `Hold ${displaySpeed(section.recommendedCruiseKmh, units)} ${u} or less for the next ${formatDistance(section.remainingMeters, units)} (${formatDuration(section.remainingMinSeconds)} min legal time left). Your section avg is ${displaySpeed(section.sectionAvgSpeedKmh, units)} ${u} vs the ${displaySpeed(section.zone.speedLimitKmh, units)} ${u} limit.`;
  }

  if (id === 'stats') {
    return `Score ${telemetry.behaviorScore}/100 · Trip Avg ${displaySpeed(telemetry.tripAvgSpeedKmh, units)} ${u} · Peak ${displaySpeed(telemetry.maxSpeedKmh, units)} ${u} · Distance ${formatDistance(telemetry.distanceMeters, units)} · Harsh events: ${telemetry.harshEventsCount} · Cameras cleared safely: ${telemetry.cameraZonesClearedSafely}/${telemetry.cameraZonesPassed}.`;
  }

  return 'Average-speed cameras photograph your car at Entry and Exit gantries, then divide distance by elapsed time. Even if you brake before the exit camera, speeding early leaves a speed debt. I track your real-time section average and calculate the safe cruise speed to exit fine-free.';
}
