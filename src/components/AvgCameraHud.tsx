import { Camera, ShieldAlert, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ActiveSectionTelemetry, SpeedUnits } from '../types/slowy';
import { displaySpeed, formatDistance, formatDuration, unitLabel } from '../engine/geo';

interface AvgCameraHudProps {
  telemetry: ActiveSectionTelemetry;
  units: SpeedUnits;
}

export function AvgCameraHud({ telemetry, units }: AvgCameraHudProps) {
  const u = unitLabel(units);
  const progressPct = Math.min(
    100,
    Math.max(0, (telemetry.progressMeters / Math.max(telemetry.zone.corridorLengthMeters, 1)) * 100),
  );

  const badgeText =
    telemetry.phase === 'approaching'
      ? 'APPROACHING'
      : telemetry.status === 'fine_risk'
        ? 'FINE RISK'
        : telemetry.status === 'caution'
          ? 'CAUTION'
          : 'SAFE PACE';

  const StatusIcon =
    telemetry.status === 'fine_risk'
      ? ShieldAlert
      : telemetry.status === 'caution'
        ? TriangleAlert
        : ShieldCheck;

  return (
    <section
      className={`avg-cam-hud avg-status-${telemetry.phase === 'approaching' ? 'approaching' : telemetry.status}`}
      aria-live="polite"
      aria-label="Average speed camera corridor telemetry"
    >
      <div className="avg-cam-top">
        <div className="avg-cam-title">
          <Camera size={16} />
          <span>{telemetry.zone.title}</span>
        </div>
        <div className="avg-cam-badges">
          <span className="avg-limit-sign" title="Corridor speed limit">
            {displaySpeed(telemetry.zone.speedLimitKmh, units)}
          </span>
          <span className="avg-status-pill">
            <StatusIcon size={13} />
            {badgeText}
          </span>
        </div>
      </div>

      {telemetry.phase === 'approaching' ? (
        <div className="avg-approaching-body">
          <strong>Entry gantry in {formatDistance(telemetry.distanceToEntryMeters, units)}</strong>
          <span>
            Length {formatDistance(telemetry.zone.corridorLengthMeters, units)} · Enter at ≤{' '}
            {displaySpeed(telemetry.zone.speedLimitKmh, units)} {u}
          </span>
        </div>
      ) : (
        <>
          <div className="avg-cam-metrics">
            <div className="avg-metric primary">
              <span className="metric-label">Section Avg</span>
              <span className="metric-value">
                {displaySpeed(telemetry.sectionAvgSpeedKmh, units)}
                <small>{u}</small>
              </span>
            </div>
            <div className="avg-metric target">
              <span className="metric-label">Hold Target</span>
              <span className="metric-value">
                ≤ {displaySpeed(telemetry.recommendedCruiseKmh, units)}
                <small>{u}</small>
              </span>
            </div>
            <div className="avg-metric">
              <span className="metric-label">Exit Proj.</span>
              <span className="metric-value">
                {displaySpeed(telemetry.projectedExitAvgKmh, units)}
                <small>{u}</small>
              </span>
            </div>
          </div>

          <div className="corridor-progress-wrap">
            <div className="corridor-track">
              <div className="corridor-fill" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="corridor-meta">
              <span>{formatDistance(telemetry.remainingMeters, units)} to exit</span>
              <span>
                {telemetry.recoveryCritical
                  ? 'Shed avg speed safely now'
                  : `${formatDuration(telemetry.remainingMinSeconds)} min legal time left`}
              </span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
