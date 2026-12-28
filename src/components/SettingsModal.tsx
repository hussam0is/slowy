import { useEffect, useState } from 'react';
import { Volume2, VolumeX, X } from 'lucide-react';
import type { DriverSettings, SpeedUnits } from '../types/slowy';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: DriverSettings;
  onSave: (next: Omit<DriverSettings, 'uid' | 'updatedAt'>) => Promise<boolean>;
  gpsConsentGranted: boolean;
  onRevokeGpsConsent: () => void;
  authError: string | null;
  showOpenInBrowser: boolean;
  standaloneUrl: string;
}

export function SettingsModal({
  open,
  onClose,
  settings,
  onSave,
  gpsConsentGranted,
  onRevokeGpsConsent,
  authError,
  showOpenInBrowser,
  standaloneUrl,
}: SettingsModalProps) {
  const [units, setUnits] = useState<SpeedUnits>(settings.units);
  const [voiceEnabled, setVoiceEnabled] = useState(settings.voiceEnabled);
  const [defaultSpeedLimitKmh, setDefaultSpeedLimitKmh] = useState(settings.defaultSpeedLimitKmh);
  const [cameraToleranceKmh, setCameraToleranceKmh] = useState(settings.cameraToleranceKmh);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setUnits(settings.units);
    setVoiceEnabled(settings.voiceEnabled);
    setDefaultSpeedLimitKmh(settings.defaultSpeedLimitKmh);
    setCameraToleranceKmh(settings.cameraToleranceKmh);
  }, [settings]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const ok = await onSave({
        units,
        voiceEnabled,
        defaultSpeedLimitKmh,
        cameraToleranceKmh,
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <div className="modal-card">
        <div className="modal-head">
          <h2 id="settings-title">Driver Preferences</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <div className="field-label">
            <span>Speed &amp; Distance Units</span>
            <div className="mode-toggle wide-toggle">
              <button
                type="button"
                className={units === 'kmh' ? 'active' : ''}
                onClick={() => setUnits('kmh')}
              >
                km/h
              </button>
              <button
                type="button"
                className={units === 'mph' ? 'active' : ''}
                onClick={() => setUnits('mph')}
              >
                mph
              </button>
            </div>
          </div>

          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={voiceEnabled}
              onChange={(e) => setVoiceEnabled(e.target.checked)}
            />
            <span className="inline-icon-label">
              {voiceEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              Spoken Slowy voice coaching alerts
            </span>
          </label>

          <div className="field-row">
            <label className="field-label">
              <span>Fallback Limit (km/h)</span>
              <input
                type="number"
                min={20}
                max={160}
                value={defaultSpeedLimitKmh}
                onChange={(e) => setDefaultSpeedLimitKmh(Number(e.target.value))}
              />
            </label>
            <label className="field-label">
              <span>Tolerance Band (km/h)</span>
              <input
                type="number"
                min={0}
                max={15}
                value={cameraToleranceKmh}
                onChange={(e) => setCameraToleranceKmh(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="privacy-box">
            <strong>Location, Map Data &amp; Terms</strong>
            <p>
              Maps and live traffic are powered by Google Maps features subject to the{' '}
              <a
                href="https://maps.google.com/help/terms_maps/?utm_campaign=gmp_git_agentskills_v1"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google Maps End User Terms
              </a>{' '}
              and{' '}
              <a
                href="https://policies.google.com/privacy?utm_campaign=gmp_git_agentskills_v1"
                target="_blank"
                rel="noopener noreferrer"
              >
                Google Privacy Policy
              </a>
              . Street speed limits and camera locations include data from{' '}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noopener noreferrer"
              >
                OpenStreetMap contributors (ODbL)
              </a>
              . Live GPS tracking requires your explicit consent and can be revoked anytime.
            </p>
            {gpsConsentGranted && (
              <button type="button" className="text-btn" onClick={onRevokeGpsConsent}>
                Revoke GPS tracking consent
              </button>
            )}
          </div>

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

          <button type="submit" className="primary-btn" disabled={saving}>
            {saving ? 'Saving…' : 'Save Preferences'}
          </button>
        </form>
      </div>
    </div>
  );
}
