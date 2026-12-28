import { useEffect, useState } from 'react';
import { Camera, MapPin, ShieldAlert, Siren, TriangleAlert, X } from 'lucide-react';
import type { LatLng, ZoneKind } from '../types/slowy';
import { haversineMeters } from '../engine/geo';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  defaultPoint: LatLng;
  prefillStart?: { point: LatLng; title?: string; speedLimitKmh?: number } | null;
  pickMode: 'none' | 'start' | 'end';
  onSetPickMode: (mode: 'none' | 'start' | 'end') => void;
  pickedStart: LatLng | null;
  pickedEnd: LatLng | null;
  onClearPicked: () => void;
  onSubmit: (data: {
    kind: ZoneKind;
    title: string;
    speedLimitKmh: number;
    corridorLengthMeters: number;
    startLat: number;
    startLng: number;
    endLat: number;
    endLng: number;
    isPublic: boolean;
  }) => Promise<boolean>;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
}

export function ReportModal({
  open,
  onClose,
  defaultPoint,
  prefillStart,
  pickMode,
  onSetPickMode,
  pickedStart,
  pickedEnd,
  onClearPicked,
  onSubmit,
  authError,
  showOpenInBrowser,
  standaloneUrl,
}: ReportModalProps) {
  const [kind, setKind] = useState<ZoneKind>('avg_camera');
  const [title, setTitle] = useState('');
  const [speedLimitKmh, setSpeedLimitKmh] = useState(90);
  const [corridorLengthMeters, setCorridorLengthMeters] = useState(1500);
  const [isPublic, setIsPublic] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open && prefillStart) {
      setKind('avg_camera');
      if (prefillStart.title) setTitle(`${prefillStart.title} Corridor`);
      if (prefillStart.speedLimitKmh) setSpeedLimitKmh(prefillStart.speedLimitKmh);
    }
  }, [open, prefillStart]);

  const effectiveStart = pickedStart ?? prefillStart?.point ?? defaultPoint;
  const effectiveEnd =
    pickedEnd ??
    (kind === 'avg_camera'
      ? {
          lat: effectiveStart.lat + corridorLengthMeters / 111320,
          lng: effectiveStart.lng,
        }
      : effectiveStart);

  useEffect(() => {
    if (pickedStart && pickedEnd && kind === 'avg_camera') {
      const dist = Math.round(haversineMeters(pickedStart, pickedEnd));
      if (dist >= 100 && dist <= 50000) {
        setCorridorLengthMeters(dist);
      }
    }
  }, [pickedStart, pickedEnd, kind]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const ok = await onSubmit({
        kind,
        title:
          title.trim() ||
          (kind === 'avg_camera'
            ? 'Avg-Speed Corridor'
            : kind === 'fixed_camera'
              ? 'Fixed Speed Camera'
              : kind === 'police'
                ? 'Police Checkpoint'
                : 'Road Hazard'),
        speedLimitKmh,
        corridorLengthMeters: kind === 'avg_camera' ? corridorLengthMeters : 0,
        startLat: effectiveStart.lat,
        startLng: effectiveStart.lng,
        endLat: kind === 'avg_camera' ? effectiveEnd.lat : effectiveStart.lat,
        endLng: kind === 'avg_camera' ? effectiveEnd.lng : effectiveStart.lng,
        isPublic,
      });
      if (ok) {
        setTitle('');
        onClearPicked();
        onSetPickMode('none');
        onClose();
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
      <div className="modal-card">
        <div className="modal-head">
          <h2 id="report-modal-title">Report Road Alert</h2>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              onSetPickMode('none');
              onClose();
            }}
            aria-label="Close report dialog"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <div className="kind-grid">
            {(
              [
                { id: 'avg_camera', label: 'Avg Camera', icon: Camera },
                { id: 'fixed_camera', label: 'Fixed Cam', icon: ShieldAlert },
                { id: 'police', label: 'Police', icon: Siren },
                { id: 'hazard', label: 'Hazard', icon: TriangleAlert },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                className={`kind-chip ${kind === id ? 'selected' : ''}`}
                onClick={() => setKind(id)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <label className="field-label">
            <span>Label</span>
            <input
              type="text"
              maxLength={120}
              placeholder="e.g., Highway 1 North Section"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>

          <div className="field-row">
            <label className="field-label">
              <span>Speed Limit (km/h)</span>
              <input
                type="number"
                min={10}
                max={200}
                value={speedLimitKmh}
                onChange={(e) => setSpeedLimitKmh(Number(e.target.value))}
                required
              />
            </label>

            {kind === 'avg_camera' && (
              <label className="field-label">
                <span>Corridor Length (m)</span>
                <input
                  type="number"
                  min={100}
                  max={50000}
                  value={corridorLengthMeters}
                  onChange={(e) => setCorridorLengthMeters(Number(e.target.value))}
                  required
                />
              </label>
            )}
          </div>

          <div className="pick-row">
            <button
              type="button"
              className={`pick-btn ${pickMode === 'start' ? 'active' : ''}`}
              onClick={() => onSetPickMode(pickMode === 'start' ? 'none' : 'start')}
            >
              <MapPin size={14} />
              {pickedStart || prefillStart ? 'Entry set' : 'Pick Entry on Map'}
            </button>
            {kind === 'avg_camera' && (
              <button
                type="button"
                className={`pick-btn ${pickMode === 'end' ? 'active' : ''}`}
                onClick={() => onSetPickMode(pickMode === 'end' ? 'none' : 'end')}
              >
                <MapPin size={14} />
                {pickedEnd ? 'Exit set' : 'Pick Exit on Map'}
              </button>
            )}
          </div>

          <p className="coord-hint">
            Entry: {effectiveStart.lat.toFixed(4)}, {effectiveStart.lng.toFixed(4)}
            {kind === 'avg_camera'
              ? ` · Exit: ${effectiveEnd.lat.toFixed(4)}, ${effectiveEnd.lng.toFixed(4)}`
              : ''}
          </p>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
            />
            <span>Share publicly with signed-in Slowy drivers</span>
          </label>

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

          <button type="submit" className="primary-btn" disabled={submitting}>
            {submitting ? 'Saving alert…' : 'Save Alert'}
          </button>
        </form>
      </div>
    </div>
  );
}
