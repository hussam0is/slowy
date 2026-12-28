import {
  Camera,
  Crosshair,
  History,
  MessageSquare,
  Plus,
  Save,
  Settings,
  X,
} from 'lucide-react';
import type {
  CoachMessage,
  LiveRoadInfo,
  SlowyEvaluation,
  SpeedUnits,
  TripTelemetry,
  UpcomingFixedCamera,
} from '../types/slowy';
import type { QuickAskId } from '../engine/slowyCoach';
import { displaySpeed, formatDistance, unitLabel } from '../engine/geo';
import { SlowyBot } from './SlowyBot';

interface CockpitHudProps {
  telemetry: TripTelemetry;
  evaluation: SlowyEvaluation;
  activeLimitKmh: number;
  limitSourceLabel: string;
  liveRoadInfo: LiveRoadInfo | null;
  upcomingCamera: UpcomingFixedCamera | null;
  units: SpeedUnits;
  inCameraZone: boolean;
  chatOpen: boolean;
  onToggleChat: () => void;
  messages: CoachMessage[];
  onQuickAsk: (id: QuickAskId) => void;
  onOpenReport: () => void;
  onOpenTrips: () => void;
  onOpenSettings: () => void;
  onRecenter: () => void;
  followVehicle: boolean;
  onSaveTrip: () => void;
  savingTrip: boolean;
}

export function CockpitHud({
  telemetry,
  evaluation,
  activeLimitKmh,
  limitSourceLabel,
  liveRoadInfo,
  upcomingCamera,
  units,
  inCameraZone,
  chatOpen,
  onToggleChat,
  messages,
  onQuickAsk,
  onOpenReport,
  onOpenTrips,
  onOpenSettings,
  onRecenter,
  followVehicle,
  onSaveTrip,
  savingTrip,
}: CockpitHudProps) {
  const u = unitLabel(units);
  const speedDisplay = displaySpeed(telemetry.currentSpeedKmh, units);
  const limitDisplay = displaySpeed(activeLimitKmh, units);
  const roadLabel = liveRoadInfo
    ? liveRoadInfo.roadNameHe
      ? `${liveRoadInfo.roadName} · ${liveRoadInfo.roadNameHe}`
      : liveRoadInfo.roadName
    : 'Scanning street…';

  const isSpeedingNearUpcoming =
    upcomingCamera && telemetry.currentSpeedKmh > upcomingCamera.effectiveLimitKmh + 2;

  return (
    <>
      {/* Upcoming Fixed / Red-Light Camera Proximity Card */}
      {upcomingCamera && (
        <section
          className={`upcoming-cam-card ${isSpeedingNearUpcoming ? 'cam-alert-red' : 'cam-alert-amber'}`}
          aria-live="polite"
          aria-label="Upcoming speed camera alert"
        >
          <div className="upcoming-cam-icon">
            <Camera size={18} />
          </div>
          <div className="upcoming-cam-copy">
            <strong>
              {upcomingCamera.camera.cameraSubtype === 'red_light_speed'
                ? 'Red-Light & Speed Camera'
                : upcomingCamera.camera.cameraSubtype === 'avg_camera'
                  ? 'Average-Speed Camera'
                  : 'Speed Camera'}
            </strong>
            <span>
              {upcomingCamera.camera.title} · in {formatDistance(upcomingCamera.distanceMeters, units)}
            </span>
          </div>
          <div className="avg-limit-sign" title="Camera speed limit">
            {displaySpeed(upcomingCamera.effectiveLimitKmh, units)}
          </div>
        </section>
      )}

      {/* Slowy interactive co-pilot chat card */}
      {chatOpen && (
        <aside className="slowy-chat-drawer" aria-label="Slowy AI Co-Pilot">
          <div className="slowy-chat-head">
            <div className="slowy-chat-title">
              <MessageSquare size={16} />
              <span>Slowy Co-Pilot</span>
            </div>
            <button type="button" className="icon-btn" onClick={onToggleChat} aria-label="Close co-pilot chat">
              <X size={16} />
            </button>
          </div>
          <div className="slowy-chat-log">
            {messages.map((m) => (
              <div key={m.id} className={`chat-bubble chat-${m.role}`}>
                {m.text}
              </div>
            ))}
          </div>
          <div className="quick-ask-grid">
            <button type="button" onClick={() => onQuickAsk('why_color')}>
              Why {evaluation.mood}?
            </button>
            <button type="button" onClick={() => onQuickAsk('beat_camera')}>
              Avg-cam advice
            </button>
            <button type="button" onClick={() => onQuickAsk('stats')}>
              My stats
            </button>
            <button type="button" onClick={() => onQuickAsk('how_works')}>
              How avg-cams work
            </button>
          </div>
        </aside>
      )}

      {/* Bottom floating cockpit bar */}
      <footer className={`cockpit-bar mood-${evaluation.mood}`}>
        {/* Digital Speedometer + Live Road Sign */}
        <div className="speedo-cluster">
          <div className="speedo-main">
            <span className="speed-num">{speedDisplay}</span>
            <span className="speed-unit">{u}</span>
          </div>
          <div className="limit-circle" aria-label={`Posted speed limit ${limitDisplay} ${u}`}>
            {limitDisplay}
          </div>
          <div className="road-strip">
            <strong className="road-name" title={roadLabel}>
              {roadLabel}
            </strong>
            <span className="road-source">
              {limitSourceLabel} · Avg {displaySpeed(telemetry.tripAvgSpeedKmh, units)} · Max{' '}
              {displaySpeed(telemetry.maxSpeedKmh, units)}
            </span>
          </div>
        </div>

        {/* Center Slowy AI Figure Bot + speech card */}
        <div className="slowy-dock">
          <SlowyBot
            mood={evaluation.mood}
            inCameraZone={inCameraZone}
            size={64}
            onClick={onToggleChat}
            ariaLabel={`Slowy is ${evaluation.mood}. Tap for AI co-pilot advice.`}
          />
          <button type="button" className="slowy-speech" onClick={onToggleChat}>
            <div className="slowy-speech-head">
              <strong>{evaluation.headline}</strong>
              <span className="score-tag">Score {telemetry.behaviorScore}</span>
            </div>
            <p>{evaluation.subline}</p>
          </button>
        </div>

        {/* Action rail */}
        <div className="action-rail">
          {!followVehicle && (
            <button
              type="button"
              className="rail-btn"
              onClick={onRecenter}
              title="Recenter on vehicle"
              aria-label="Recenter map"
            >
              <Crosshair size={18} />
            </button>
          )}
          <button
            type="button"
            className="rail-btn"
            onClick={onSaveTrip}
            disabled={savingTrip || telemetry.distanceMeters < 30}
            title="Finish & Save Trip"
            aria-label="Save trip"
          >
            <Save size={18} />
            <span>Save</span>
          </button>
          <button
            type="button"
            className="rail-btn"
            onClick={onOpenTrips}
            title="Saved Trips"
            aria-label="Open saved trips"
          >
            <History size={18} />
            <span>Trips</span>
          </button>
          <button
            type="button"
            className="rail-btn"
            onClick={onOpenSettings}
            title="Settings"
            aria-label="Open settings"
          >
            <Settings size={18} />
          </button>
          <button
            type="button"
            className="rail-btn report-fab"
            onClick={onOpenReport}
            title="Report camera or hazard"
            aria-label="Report road alert"
          >
            <Plus size={19} />
            <span>Report</span>
          </button>
        </div>
      </footer>
    </>
  );
}
