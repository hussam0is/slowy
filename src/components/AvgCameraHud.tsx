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
      ? 'AHEAD'
      : telemetry.status === 'fine_risk'
        ? 'FINE RISK'
        : telemetry.status === 'caution'
          ? 'CAUTION'
          : 'SAFE';

  const StatusIcon =
    telemetry.status === 'fine_risk'
      ? ShieldAlert
      : telemetry.status === 'caution'
        ? TriangleAlert
        : ShieldCheck;

  return (
    <section
      className={`avg-cam-strip avg-status-${telemetry.phase === 'approaching' ? 'approaching' : telemetry.status}`}
      aria-live="polite"
      aria-label="Average speed camera corridor telemetry"
    >
      <div className="avg-strip-head">
        <div className="avg-strip-title">
          <Camera size={14} />
          <span>{telemetry.zone.title}</span>
        </div>
        <div className="avg-strip-right">
          <span className="avg-limit-mini">{displaySpeed(telemetry.zone.speedLimitKmh, units)}</span>
          <span className="avg-pill-mini">
            <StatusIcon size={12} />
            {badgeText}
          </span>
        </div>
      </div>

      {telemetry.phase === 'approaching' ? (
        <div className="avg-strip-approach">
          <strong>Entry in {formatDistance(telemetry.distanceToEntryMeters, units)}</strong>
          <span>
            {formatDistance(telemetry.zone.corridorLengthMeters, units)} zone · Enter ≤{' '}
            {displaySpeed(telemetry.zone.speedLimitKmh, units)} {u}
          </span>
        </div>
      ) : (
        <>
          <div className="avg-strip-metrics">
            <div>
              <span className="metric-label">Avg</span>
              <span className="metric-value-sm">
                {displaySpeed(telemetry.sectionAvgSpeedKmh, units)}
                <small>{u}</small>
              </span>
            </div>
            <div>
              <span className="metric-label">Hold ≤</span>
              <span className="metric-value-sm">
                {displaySpeed(telemetry.recommendedCruiseKmh, units)}
                <small>{u}</small>
              </span>
            </div>
            <div>
              <span className="metric-label">Exit</span>
              <span className="metric-value-sm">
                {displaySpeed(telemetry.projectedExitAvgKmh, units)}
                <small>{u}</small>
              </span>
            </div>
          </div>

          <div className="corridor-track">
            <div className="corridor-fill" style={{ width: `${progressPct}%` }} />
          </div>
          <div className="corridor-meta">
            <span>{formatDistance(telemetry.remainingMeters, units)} left</span>
            <span>
              {telemetry.recoveryCritical
                ? 'Slow down safely now'
                : `${formatDuration(telemetry.remainingMinSeconds)} min legal`}
            </span>
          </div>
        </>
      )}
    </section>
  );
}
