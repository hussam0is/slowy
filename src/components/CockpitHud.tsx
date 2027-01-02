import {
  ChevronDown,
  ChevronUp,
  History,
  LocateFixed,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings,
  X,
} from 'lucide-react';
import type {
  CoachMessage,
  ComputedRoute,
  DriveMode,
  LiveRoadInfo,
  SlowyEvaluation,
  SpeedUnits,
  TripTelemetry,
  UpcomingFixedCamera,
} from '../types/slowy';
import type { QuickAskId } from '../engine/slowyCoach';
import { displaySpeed, formatDistance, formatDuration, unitLabel } from '../engine/geo';
import { SlowyBot } from './SlowyBot';

interface CockpitHudProps {
  mode: DriveMode;
  onModeChange: (mode: DriveMode) => void;
  route: ComputedRoute | null;
  remainingRouteMeters: number;
  telemetry: TripTelemetry;
  evaluation: SlowyEvaluation;
  activeLimitKmh: number;
  limitSourceLabel: string;
  liveRoadInfo: LiveRoadInfo | null;
  upcomingCamera: UpcomingFixedCamera | null;
  units: SpeedUnits;
  inCameraZone: boolean;
  sheetExpanded: boolean;
  onToggleSheet: () => void;
  simPlaying: boolean;
  onToggleSimPlay: () => void;
  onResetSim: () => void;
  simTargetSpeedKmh: number;
  onSimSpeedChange: (kmh: number) => void;
  onHarshBrakePulse: () => void;
  includeTrainingCorridor: boolean;
  onToggleTrainingCorridor: (enabled: boolean) => void;
  gpsActive: boolean;
  onRequestGps: () => void;
  onStopGps: () => void;
  chatOpen: boolean;
  onToggleChat: () => void;
  messages: CoachMessage[];
  onQuickAsk: (id: QuickAskId) => void;
  onOpenReport: () => void;
  onOpenTrips: () => void;
  onOpenSettings: () => void;
  onSaveTrip: () => void;
  savingTrip: boolean;
}

export function CockpitHud({
  mode,
  onModeChange,
  route,
  remainingRouteMeters,
  telemetry,
  evaluation,
  activeLimitKmh,
  limitSourceLabel,
  liveRoadInfo,
  upcomingCamera,
  units,
  inCameraZone,
  sheetExpanded,
  onToggleSheet,
  simPlaying,
  onToggleSimPlay,
  onResetSim,
  simTargetSpeedKmh,
  onSimSpeedChange,
  onHarshBrakePulse,
  includeTrainingCorridor,
  onToggleTrainingCorridor,
  gpsActive,
  onRequestGps,
  onStopGps,
  chatOpen,
  onToggleChat,
  messages,
  onQuickAsk,
  onOpenReport,
  onOpenTrips,
  onOpenSettings,
  onSaveTrip,
  savingTrip,
}: CockpitHudProps) {
  const u = unitLabel(units);
  const speedDisplay = displaySpeed(telemetry.currentSpeedKmh, units);
  const limitDisplay = displaySpeed(activeLimitKmh, units);
  const isOverLimit =
    telemetry.isDriving && telemetry.currentSpeedKmh > activeLimitKmh + 2;

  const roadLabel = liveRoadInfo
    ? liveRoadInfo.roadNameHe
      ? `${liveRoadInfo.roadName}`
      : liveRoadInfo.roadName
    : limitSourceLabel;

  const isSpeedingNearUpcoming =
    upcomingCamera && telemetry.currentSpeedKmh > upcomingCamera.effectiveLimitKmh + 2;

  const etaSec = route
    ? remainingRouteMeters && route.distanceMeters
      ? (remainingRouteMeters / route.distanceMeters) * route.durationSeconds
      : route.durationSeconds
    : 0;

  return (
    <>
      {/* Upcoming Fixed / A3 Red-Light Camera Alert Pill */}
      {upcomingCamera && (
        <section
          className={`cam-alert-strip ${isSpeedingNearUpcoming ? 'alert-red' : 'alert-amber'}`}
          aria-live="polite"
          aria-label="Upcoming speed camera alert"
        >
          <div className="cam-alert-sign">{displaySpeed(upcomingCamera.effectiveLimitKmh, units)}</div>
          <div className="cam-alert-copy">
            <strong>
              {upcomingCamera.camera.cameraSubtype === 'red_light_speed'
                ? 'A3 Red-Light & Speed Cam'
                : upcomingCamera.camera.cameraSubtype === 'avg_camera'
                  ? 'Average-Speed Camera'
                  : 'Speed Camera'}
            </strong>
            <span>{formatDistance(upcomingCamera.distanceMeters, units)} ahead</span>
          </div>
        </section>
      )}

      {/* Bottom-Left Classic Speedometer + Limit Ring Cluster */}
      <div className={`speed-widget ${isOverLimit ? 'is-over' : ''}`} aria-label="Speedometer">
        <div className="speed-widget-row">
          <div className="speed-circle-current">
            <span className="speed-big">{speedDisplay}</span>
            <span className="speed-small">{u}</span>
          </div>
          <div className="speed-circle-limit" aria-label={`Speed limit ${limitDisplay} ${u}`}>
            {limitDisplay}
          </div>
        </div>
        <div className="street-pill" title={liveRoadInfo?.roadNameHe || roadLabel}>
          {roadLabel}
        </div>
      </div>

      {/* Bottom-Right Iconic Slowy Quick Report FAB */}
      <button
        type="button"
        className="report-orb-fab"
        onClick={onOpenReport}
        aria-label="Report camera, police, or hazard"
        title="Report alert"
      >
        <Plus size={26} strokeWidth={2.6} />
      </button>

      {/* Slowy AI Co-Pilot Q&A Drawer */}
      {chatOpen && (
        <aside className="slowy-chat-drawer-v2" aria-label="Slowy AI Co-Pilot">
          <div className="slowy-chat-head">
            <div className="slowy-chat-title">
              <MessageSquare size={16} />
              <span>Slowy Co-Pilot</span>
            </div>
            <button
              type="button"
              className="top-icon-btn"
              onClick={onToggleChat}
              aria-label="Close co-pilot chat"
            >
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

      {/* Bottom-Center Collapsible Waze-Style Drive Sheet */}
      <section
        className={`drive-sheet mood-${evaluation.mood} ${sheetExpanded ? 'expanded' : ''}`}
        aria-label="Slowy status and drive controls"
      >
        <button
          type="button"
          className="sheet-handle-btn"
          onClick={onToggleSheet}
          aria-expanded={sheetExpanded}
          aria-label={sheetExpanded ? 'Collapse drive controls' : 'Expand drive controls'}
        >
          <span className="sheet-handle-bar" />
        </button>

        {/* Always-visible compact summary bar */}
        <div className="sheet-summary-row">
          <SlowyBot
            mood={evaluation.mood}
            inCameraZone={inCameraZone}
            size={48}
            onClick={onToggleChat}
            ariaLabel={`Slowy is ${evaluation.mood}. Tap for AI co-pilot advice.`}
          />

          <button type="button" className="sheet-status-btn" onClick={onToggleSheet}>
            <div className="sheet-status-top">
              <strong>
                {route && !sheetExpanded
                  ? `${formatDuration(etaSec)} · ${formatDistance(remainingRouteMeters || route.distanceMeters, units)}`
                  : evaluation.headline}
              </strong>
              <span className={`mood-score-badge score-${evaluation.mood}`}>
                {telemetry.behaviorScore}
              </span>
            </div>
            <span className="sheet-status-sub">{evaluation.subline}</span>
          </button>

          <div className="sheet-primary-action">
            {mode === 'simulation' ? (
              <button
                type="button"
                className={`drive-pill-btn ${simPlaying ? 'playing' : ''}`}
                onClick={onToggleSimPlay}
                disabled={!route}
                title={route ? (simPlaying ? 'Pause simulation' : 'Start test drive') : 'Pick a route first'}
                aria-label={simPlaying ? 'Pause drive' : 'Start drive'}
              >
                {simPlaying ? <Pause size={16} /> : <Play size={16} />}
                <span>{simPlaying ? 'Pause' : 'Drive'}</span>
              </button>
            ) : (
              <button
                type="button"
                className={`drive-pill-btn gps-pill ${gpsActive ? 'playing' : ''}`}
                onClick={gpsActive ? onStopGps : onRequestGps}
                aria-label={gpsActive ? 'Stop GPS' : 'Start GPS'}
              >
                <LocateFixed size={15} />
                <span>{gpsActive ? 'GPS On' : 'GPS'}</span>
              </button>
            )}
            <button
              type="button"
              className="sheet-chevron-btn"
              onClick={onToggleSheet}
              aria-label={sheetExpanded ? 'Hide controls' : 'Show controls'}
            >
              {sheetExpanded ? <ChevronDown size={17} /> : <ChevronUp size={17} />}
            </button>
          </div>
        </div>

        {/* Expanded tray: simulator throttle/presets OR GPS info + Trips/Save/Settings */}
        {sheetExpanded && (
          <div className="sheet-tray">
            <div className="tray-top-bar">
              <div className="mode-seg" role="tablist" aria-label="Drive mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'simulation'}
                  className={mode === 'simulation' ? 'active' : ''}
                  onClick={() => onModeChange('simulation')}
                >
                  Test Drive
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'gps'}
                  className={mode === 'gps' ? 'active' : ''}
                  onClick={() => onModeChange('gps')}
                >
                  Live GPS
                </button>
              </div>
              <div className="tray-stats-inline">
                <span>Avg {displaySpeed(telemetry.tripAvgSpeedKmh, units)} {u}</span>
                <span>Max {displaySpeed(telemetry.maxSpeedKmh, units)} {u}</span>
              </div>
            </div>

            {mode === 'simulation' ? (
              <div className="tray-sim-controls">
                <div className="sim-slider-row">
                  <span>Speed</span>
                  <input
                    type="range"
                    min={0}
                    max={160}
                    value={simTargetSpeedKmh}
                    onChange={(e) => onSimSpeedChange(Number(e.target.value))}
                    aria-label="Simulated target speed"
                  />
                  <strong>
                    {displaySpeed(simTargetSpeedKmh, units)} {u}
                  </strong>
                  <button
                    type="button"
                    className="top-icon-btn"
                    onClick={onResetSim}
                    disabled={!route}
                    aria-label="Reset test drive"
                    title="Reset"
                  >
                    <RotateCcw size={15} />
                  </button>
                </div>

                <div className="sim-presets-v2">
                  <button type="button" onClick={() => onSimSpeedChange(Math.max(20, activeLimitKmh - 10))}>
                    Safe
                  </button>
                  <button type="button" onClick={() => onSimSpeedChange(activeLimitKmh)}>
                    Limit {displaySpeed(activeLimitKmh, units)}
                  </button>
                  <button
                    type="button"
                    className="preset-warn"
                    onClick={() => onSimSpeedChange(Math.min(160, activeLimitKmh + 25))}
                  >
                    +25 Fast
                  </button>
                  <button type="button" className="preset-danger" onClick={onHarshBrakePulse}>
                    Hard Brake
                  </button>
                </div>

                <label className="trainer-check">
                  <input
                    type="checkbox"
                    checked={includeTrainingCorridor}
                    onChange={(e) => onToggleTrainingCorridor(e.target.checked)}
                  />
                  <span>Include training avg-speed camera zone on route</span>
                </label>
              </div>
            ) : (
              <p className="tray-gps-note">
                {gpsActive
                  ? 'Live GPS is tracking your real speed, street limits, and nearby Israel cameras. Data stays on your device until you save a trip.'
                  : 'Tap GPS above to enable real-time speed & camera monitoring.'}
              </p>
            )}

            <div className="tray-actions-row">
              <button
                type="button"
                className="tray-action-btn"
                onClick={onSaveTrip}
                disabled={savingTrip || telemetry.distanceMeters < 30}
              >
                <Save size={15} />
                <span>{savingTrip ? 'Saving…' : 'Save Trip'}</span>
              </button>
              <button type="button" className="tray-action-btn" onClick={onOpenTrips}>
                <History size={15} />
                <span>Trips</span>
              </button>
              <button type="button" className="tray-action-btn" onClick={onOpenSettings}>
                <Settings size={15} />
                <span>Settings</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
