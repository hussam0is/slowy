import { LogIn, LogOut, Trash2, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { SpeedUnits, TripRecord } from '../types/slowy';
import { displaySpeed, formatDistance, formatDuration, unitLabel } from '../engine/geo';

interface TripsDrawerProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  trips: TripRecord[];
  units: SpeedUnits;
  onSignIn: () => void;
  onSignOut: () => void;
  onDeleteTrip: (id: string) => void;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
}

export function TripsDrawer({
  open,
  onClose,
  user,
  trips,
  units,
  onSignIn,
  onSignOut,
  onDeleteTrip,
  authError,
  showOpenInBrowser,
  standaloneUrl,
}: TripsDrawerProps) {
  if (!open) return null;
  const u = unitLabel(units);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="trips-title">
      <div className="modal-card modal-wide">
        <div className="modal-head">
          <h2 id="trips-title">Saved Trips &amp; Safety Scores</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close trips">
            <X size={18} />
          </button>
        </div>

        {!user ? (
          <div className="auth-empty">
            <p>Sign in with Google to view your private trip logs and average-speed camera stats.</p>
            <button type="button" className="primary-btn" onClick={onSignIn}>
              <LogIn size={16} />
              <span>Sign in with Google</span>
            </button>
            {authError && (
              <div className="inline-alert" role="alert">
                {authError}{' '}
                {showOpenInBrowser && (
                  <a href={standaloneUrl} target="_blank" rel="noopener noreferrer">
                    Open in Browser to Sign In
                  </a>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="user-bar">
              <span>Signed in as <strong>{user.displayName || user.email}</strong></span>
              <button type="button" className="text-btn" onClick={onSignOut}>
                <LogOut size={14} /> Sign out
              </button>
            </div>

            {trips.length === 0 ? (
              <div className="auth-empty">
                <p>No saved trips yet. Drive a route and tap <strong>Save</strong> in the cockpit bar.</p>
              </div>
            ) : (
              <div className="trips-list">
                {trips.map((trip) => (
                  <article key={trip.id} className="trip-row">
                    <div className={`trip-mood-dot mood-bg-${trip.dominantState}`} />
                    <div className="trip-details">
                      <strong>
                        {trip.originLabel} → {trip.destinationLabel}
                      </strong>
                      <span>
                        {formatDistance(trip.distanceMeters, units)} · {formatDuration(trip.durationSeconds)} · Avg{' '}
                        {displaySpeed(trip.avgSpeedKmh, units)} {u} · Max{' '}
                        {displaySpeed(trip.maxSpeedKmh, units)} {u}
                      </span>
                      <span className="trip-sub">
                        Score {trip.behaviorScore}/100 · Cameras cleared{' '}
                        {trip.cameraZonesClearedSafely}/{trip.cameraZonesPassed} · Harsh events{' '}
                        {trip.harshEventsCount} · {trip.mode === 'gps' ? 'Live GPS' : 'Test Drive'}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="icon-btn danger-hover"
                      onClick={() => onDeleteTrip(trip.id)}
                      aria-label="Delete trip"
                    >
                      <Trash2 size={16} />
                    </button>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
