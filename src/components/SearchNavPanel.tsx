import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  LocateFixed,
  Navigation,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Route as RouteIcon,
  Search,
  X,
} from 'lucide-react';
import type {
  ComputedRoute,
  DriveMode,
  LatLng,
  PlaceSuggestion,
  RouteStep,
  SelectedPlace,
  SpeedReadingInterval,
  SpeedUnits,
} from '../types/slowy';
import { displaySpeed, formatDistance, formatDuration, parseDurationString, unitLabel } from '../engine/geo';

interface SearchNavPanelProps {
  mode: DriveMode;
  onModeChange: (mode: DriveMode) => void;
  route: ComputedRoute | null;
  onRouteComputed: (route: ComputedRoute | null) => void;
  activeStep: RouteStep | null;
  remainingRouteMeters: number;
  viewportCenter: LatLng;
  units: SpeedUnits;
  simPlaying: boolean;
  onToggleSimPlay: () => void;
  onResetSim: () => void;
  simTargetSpeedKmh: number;
  onSimSpeedChange: (kmh: number) => void;
  onHarshBrakePulse: () => void;
  includeTrainingCorridor: boolean;
  onToggleTrainingCorridor: (enabled: boolean) => void;
  activeLimitKmh: number;
  gpsActive: boolean;
  gpsConsentGranted: boolean;
  onRequestGps: () => void;
  onStopGps: () => void;
  gpsError: string | null;
  currentGpsPosition: LatLng | null;
}

const QUICK_ROUTES = [
  { label: 'Tel Aviv → Jerusalem', origin: 'Tel Aviv-Yafo, Israel', dest: 'Jerusalem, Israel' },
  { label: 'Tel Aviv → Haifa', origin: 'Tel Aviv-Yafo, Israel', dest: 'Haifa, Israel' },
  { label: 'Herzliya → Ben Gurion', origin: 'Herzliya, Israel', dest: 'Ben Gurion Airport, Israel' },
];

export function SearchNavPanel({
  mode,
  onModeChange,
  route,
  onRouteComputed,
  activeStep,
  remainingRouteMeters,
  viewportCenter,
  units,
  simPlaying,
  onToggleSimPlay,
  onResetSim,
  simTargetSpeedKmh,
  onSimSpeedChange,
  onHarshBrakePulse,
  includeTrainingCorridor,
  onToggleTrainingCorridor,
  activeLimitKmh,
  gpsActive,
  gpsConsentGranted,
  onRequestGps,
  onStopGps,
  gpsError,
  currentGpsPosition,
}: SearchNavPanelProps) {
  const [expanded, setExpanded] = useState(!route);
  const [originInput, setOriginInput] = useState('');
  const [destInput, setDestInput] = useState('');
  const [originSuggestions, setOriginSuggestions] = useState<PlaceSuggestion[]>([]);
  const [destSuggestions, setDestSuggestions] = useState<PlaceSuggestion[]>([]);
  const [originPlace, setOriginPlace] = useState<SelectedPlace | null>(null);
  const [destPlace, setDestPlace] = useState<SelectedPlace | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [loadingRoute, setLoadingRoute] = useState(false);

  const originSessionRef = useRef<string | null>(null);
  const destSessionRef = useRef<string | null>(null);
  const lastRouteKeyRef = useRef<string>('');
  const blockedRouteKeyRef = useRef<string>('');
  const lastPayloadRef = useRef<{ oPayload: unknown; dPayload: unknown; oLabel: string; dLabel: string } | null>(null);

  useEffect(() => {
    if (originInput.trim().length < 2 || originPlace?.name === originInput) {
      setOriginSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        originSessionRef.current ??= crypto.randomUUID();
        const resp = await fetch('/api/places/autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: originInput.trim(),
            sessionToken: originSessionRef.current,
            center: viewportCenter,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok) {
          setRouteError(data?.error || `Location search failed (${resp.status}).`);
          return;
        }
        const items: PlaceSuggestion[] = (data?.suggestions ?? [])
          .map((s: { placePrediction?: { placeId?: string; text?: { text?: string } } }) => ({
            placeId: s.placePrediction?.placeId ?? '',
            text: s.placePrediction?.text?.text ?? '',
          }))
          .filter((s: PlaceSuggestion) => s.placeId && s.text);
        setOriginSuggestions(items.slice(0, 5));
      } catch {
        setRouteError('Unable to reach route search service.');
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [originInput, originPlace, viewportCenter]);

  useEffect(() => {
    if (destInput.trim().length < 2 || destPlace?.name === destInput) {
      setDestSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        destSessionRef.current ??= crypto.randomUUID();
        const resp = await fetch('/api/places/autocomplete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: destInput.trim(),
            sessionToken: destSessionRef.current,
            center: viewportCenter,
          }),
        });
        const data = await resp.json().catch(() => null);
        if (!resp.ok) {
          setRouteError(data?.error || `Destination search failed (${resp.status}).`);
          return;
        }
        const items: PlaceSuggestion[] = (data?.suggestions ?? [])
          .map((s: { placePrediction?: { placeId?: string; text?: { text?: string } } }) => ({
            placeId: s.placePrediction?.placeId ?? '',
            text: s.placePrediction?.text?.text ?? '',
          }))
          .filter((s: PlaceSuggestion) => s.placeId && s.text);
        setDestSuggestions(items.slice(0, 5));
      } catch {
        setRouteError('Unable to reach destination search service.');
      }
    }, 280);
    return () => window.clearTimeout(timer);
  }, [destInput, destPlace, viewportCenter]);

  async function selectPlace(
    target: 'origin' | 'dest',
    suggestion: PlaceSuggestion,
  ) {
    setRouteError(null);
    const ref = target === 'origin' ? originSessionRef : destSessionRef;
    const token = ref.current ?? '';
    try {
      const qs = token ? `?sessionToken=${encodeURIComponent(token)}` : '';
      const resp = await fetch(`/api/places/${encodeURIComponent(suggestion.placeId)}${qs}`);
      const data = await resp.json().catch(() => null);
      ref.current = null;
      if (!resp.ok || !data?.location) {
        setRouteError(data?.error || 'Could not retrieve place details.');
        return;
      }
      const picked: SelectedPlace = {
        placeId: data.id || suggestion.placeId,
        name: data.displayName?.text || suggestion.text,
        address: data.formattedAddress || suggestion.text,
        location: { lat: data.location.latitude, lng: data.location.longitude },
      };
      if (target === 'origin') {
        setOriginPlace(picked);
        setOriginInput(picked.name);
        setOriginSuggestions([]);
      } else {
        setDestPlace(picked);
        setDestInput(picked.name);
        setDestSuggestions([]);
      }
    } catch {
      setRouteError('Network error while loading place details.');
    }
  }

  function useCurrentLocationAsOrigin() {
    if (!gpsConsentGranted || !currentGpsPosition) {
      onRequestGps();
      return;
    }
    setOriginPlace({
      placeId: 'gps-current',
      name: 'My Current Location',
      address: 'Live GPS',
      location: currentGpsPosition,
    });
    setOriginInput('My Current Location');
    setOriginSuggestions([]);
  }

  async function runRouteRequest(
    oPayload: unknown,
    dPayload: unknown,
    oLabel: string,
    dLabel: string,
    bypassDedupe = false,
  ) {
    const reqKey = JSON.stringify({ oPayload, dPayload });
    if (!bypassDedupe && blockedRouteKeyRef.current === reqKey) {
      setRouteError('Route request failed previously. Edit origin or destination to retry.');
      return;
    }
    if (loadingRoute || (!bypassDedupe && lastRouteKeyRef.current === reqKey)) return;

    setLoadingRoute(true);
    setRouteError(null);
    try {
      const resp = await fetch('/api/routes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ origin: oPayload, destination: dPayload }),
      });
      const data = await resp.json().catch(() => null);
      if (!resp.ok) {
        if (resp.status === 400 || resp.status === 403 || resp.status === 429) {
          blockedRouteKeyRef.current = reqKey;
        }
        setRouteError(data?.error || `Route calculation failed (${resp.status}).`);
        return;
      }
      const r = data?.routes?.[0];
      if (!r?.polyline?.encodedPolyline) {
        setRouteError('No driving route found between those locations.');
        return;
      }
      lastRouteKeyRef.current = reqKey;
      lastPayloadRef.current = { oPayload, dPayload, oLabel, dLabel };

      const durationSeconds = parseDurationString(r.duration);
      const staticDurationSeconds = parseDurationString(r.staticDuration) || durationSeconds;
      const trafficDelaySeconds = Math.max(0, durationSeconds - staticDurationSeconds);
      const rawIntervals = r.travelAdvisory?.speedReadingIntervals;
      const speedReadingIntervals: SpeedReadingInterval[] = Array.isArray(rawIntervals)
        ? rawIntervals.map(
            (iv: {
              startPolylinePointIndex?: number;
              endPolylinePointIndex?: number;
              speed?: SpeedReadingInterval['speed'];
            }) => ({
              startPolylinePointIndex: Number(iv.startPolylinePointIndex ?? 0),
              endPolylinePointIndex: Number(iv.endPolylinePointIndex ?? 0),
              speed:
                iv.speed === 'SLOW' || iv.speed === 'TRAFFIC_JAM' ? iv.speed : 'NORMAL',
            }),
          )
        : [];

      const steps: RouteStep[] = (r.legs?.[0]?.steps ?? []).map(
        (st: {
          navigationInstruction?: { instructions?: string; maneuver?: string };
          distanceMeters?: number;
          staticDuration?: string;
          startLocation?: { latLng?: { latitude: number; longitude: number } };
          endLocation?: { latLng?: { latitude: number; longitude: number } };
        }) => ({
          instruction: st.navigationInstruction?.instructions || 'Continue ahead',
          maneuver: st.navigationInstruction?.maneuver,
          distanceMeters: Number(st.distanceMeters ?? 0),
          durationSeconds: parseDurationString(st.staticDuration),
          startLocation: st.startLocation?.latLng
            ? { lat: st.startLocation.latLng.latitude, lng: st.startLocation.latLng.longitude }
            : undefined,
          endLocation: st.endLocation?.latLng
            ? { lat: st.endLocation.latLng.latitude, lng: st.endLocation.latLng.longitude }
            : undefined,
        }),
      );

      const firstStart = steps[0]?.startLocation ?? originPlace?.location ?? viewportCenter;
      const lastEnd =
        steps[steps.length - 1]?.endLocation ?? destPlace?.location ?? viewportCenter;
      const vp = r.viewport;

      onRouteComputed({
        originLabel: oLabel,
        destinationLabel: dLabel,
        origin: firstStart,
        destination: lastEnd,
        distanceMeters: Number(r.distanceMeters ?? 0),
        durationSeconds,
        staticDurationSeconds,
        trafficDelaySeconds,
        speedReadingIntervals,
        encodedPolyline: r.polyline.encodedPolyline,
        viewport:
          vp?.low && vp?.high
            ? {
                south: vp.low.latitude,
                west: vp.low.longitude,
                north: vp.high.latitude,
                east: vp.high.longitude,
              }
            : undefined,
        steps,
      });
      setExpanded(false);
    } catch {
      setRouteError('Unable to reach routing service.');
    } finally {
      setLoadingRoute(false);
    }
  }

  async function handleComputeRoute(e: React.FormEvent) {
    e.preventDefault();
    const oPayload = originPlace
      ? originPlace.placeId === 'gps-current'
        ? originPlace.location
        : { placeId: originPlace.placeId }
      : originInput.trim();
    const dPayload = destPlace
      ? { placeId: destPlace.placeId }
      : destInput.trim();

    if (
      !oPayload ||
      !dPayload ||
      (typeof oPayload === 'string' && oPayload.length < 2) ||
      (typeof dPayload === 'string' && dPayload.length < 2)
    ) {
      setRouteError('Enter both a starting location and destination.');
      return;
    }

    await runRouteRequest(
      oPayload,
      dPayload,
      originPlace?.name || originInput.trim(),
      destPlace?.name || destInput.trim(),
    );
  }

  async function handleQuickRoute(preset: (typeof QUICK_ROUTES)[number]) {
    setOriginPlace(null);
    setDestPlace(null);
    setOriginInput(preset.origin);
    setDestInput(preset.dest);
    setOriginSuggestions([]);
    setDestSuggestions([]);
    await runRouteRequest(preset.origin, preset.dest, preset.origin.replace(', Israel', ''), preset.dest.replace(', Israel', ''));
  }

  async function handleRefreshTraffic() {
    const last = lastPayloadRef.current;
    if (!last || loadingRoute) return;
    await runRouteRequest(last.oPayload, last.dPayload, last.oLabel, last.dLabel, true);
  }

  const u = unitLabel(units);
  const hasJam = route?.speedReadingIntervals.some((iv) => iv.speed === 'TRAFFIC_JAM') ?? false;
  const delayMin = route ? Math.round(route.trafficDelaySeconds / 60) : 0;
  const trafficTone =
    hasJam || (route && route.trafficDelaySeconds > 360)
      ? 'jam'
      : route && route.trafficDelaySeconds >= 60
        ? 'slow'
        : 'clear';
  const trafficLabel =
    trafficTone === 'jam'
      ? `+${Math.max(1, delayMin)} min heavy jam`
      : trafficTone === 'slow'
        ? `+${delayMin} min traffic`
        : 'Live Traffic · Clear';

  return (
    <aside className="nav-panel" aria-label="Navigation and drive mode">
      {/* Turn-by-turn banner when a route is active */}
      {route && (
        <div className="turn-banner">
          <div className="turn-icon">
            <Navigation size={19} />
          </div>
          <div className="turn-copy">
            <strong>{activeStep?.instruction || `Head toward ${route.destinationLabel}`}</strong>
            <div className="turn-meta-row">
              <span>
                {formatDistance(remainingRouteMeters || route.distanceMeters, units)} · ETA{' '}
                {formatDuration(
                  remainingRouteMeters && route.distanceMeters
                    ? (remainingRouteMeters / route.distanceMeters) * route.durationSeconds
                    : route.durationSeconds,
                )}
              </span>
              <span className={`traffic-pill traffic-${trafficTone}`}>{trafficLabel}</span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={handleRefreshTraffic}
            disabled={loadingRoute}
            title="Refresh live traffic"
            aria-label="Refresh live traffic"
          >
            <RefreshCw size={15} className={loadingRoute ? 'spin' : ''} />
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'Collapse route planner' : 'Expand route planner'}
          >
            {expanded ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              lastRouteKeyRef.current = '';
              lastPayloadRef.current = null;
              onRouteComputed(null);
              setExpanded(true);
            }}
            aria-label="Clear route"
          >
            <X size={17} />
          </button>
        </div>
      )}

      {/* Search / route planner */}
      {(!route || expanded) && (
        <div className="planner-card">
          <div className="planner-header">
            <div className="brand-mark">
              <RouteIcon size={18} />
              <span>Slowy</span>
            </div>
            <div className="mode-toggle" role="tablist" aria-label="Tracking mode">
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
          </div>

          <form onSubmit={handleComputeRoute} className="route-form">
            <div className="input-wrap">
              <Search size={15} className="input-icon" />
              <input
                type="text"
                placeholder="Start location (e.g., Tel Aviv)"
                value={originInput}
                onChange={(e) => {
                  setOriginInput(e.target.value);
                  setOriginPlace(null);
                }}
                aria-label="Starting location"
              />
              <button
                type="button"
                className="locate-mini"
                onClick={useCurrentLocationAsOrigin}
                title="Use my current location"
                aria-label="Use current GPS location"
              >
                <LocateFixed size={15} />
              </button>
              {originSuggestions.length > 0 && (
                <ul className="suggestions-list" role="listbox">
                  {originSuggestions.map((s) => (
                    <li key={s.placeId}>
                      <button type="button" onClick={() => selectPlace('origin', s)}>
                        {s.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="input-wrap">
              <Navigation size={15} className="input-icon" />
              <input
                type="text"
                placeholder="Where to?"
                value={destInput}
                onChange={(e) => {
                  setDestInput(e.target.value);
                  setDestPlace(null);
                }}
                aria-label="Destination"
              />
              {destSuggestions.length > 0 && (
                <ul className="suggestions-list" role="listbox">
                  {destSuggestions.map((s) => (
                    <li key={s.placeId}>
                      <button type="button" onClick={() => selectPlace('dest', s)}>
                        {s.text}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <button type="submit" className="route-submit" disabled={loadingRoute}>
              {loadingRoute ? 'Calculating live route…' : 'Start Route'}
            </button>
          </form>

          <div className="quick-routes-row" aria-label="Quick Israel routes">
            {QUICK_ROUTES.map((qr) => (
              <button
                key={qr.label}
                type="button"
                className="quick-route-chip"
                onClick={() => handleQuickRoute(qr)}
                disabled={loadingRoute}
              >
                {qr.label}
              </button>
            ))}
          </div>

          {routeError && (
            <div className="inline-alert" role="alert">
              {routeError}
            </div>
          )}

          {gpsError && (
            <div className="inline-alert" role="alert">
              {gpsError}
            </div>
          )}
        </div>
      )}

      {/* Drive mode controls strip */}
      <div className="drive-controls-bar">
        {mode === 'simulation' ? (
          <>
            <div className="sim-top-row">
              <button
                type="button"
                className="sim-play-btn"
                onClick={onToggleSimPlay}
                disabled={!route}
                title={route ? 'Start or pause simulated drive' : 'Set a route first'}
              >
                {simPlaying ? <Pause size={15} /> : <Play size={15} />}
                <span>{simPlaying ? 'Pause' : route ? 'Drive' : 'Route needed'}</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onResetSim}
                disabled={!route}
                aria-label="Reset test drive"
              >
                <RotateCcw size={15} />
              </button>
              <label className="corridor-toggle">
                <input
                  type="checkbox"
                  checked={includeTrainingCorridor}
                  onChange={(e) => onToggleTrainingCorridor(e.target.checked)}
                />
                <span>Avg-cam trainer</span>
              </label>
            </div>

            <div className="sim-slider-row">
              <span>Throttle</span>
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
            </div>

            <div className="sim-presets">
              <button type="button" onClick={() => onSimSpeedChange(Math.max(20, activeLimitKmh - 10))}>
                Cruise Safe
              </button>
              <button type="button" onClick={() => onSimSpeedChange(activeLimitKmh)}>
                Limit ({displaySpeed(activeLimitKmh, units)})
              </button>
              <button
                type="button"
                className="preset-warn"
                onClick={() => onSimSpeedChange(Math.min(160, activeLimitKmh + 25))}
              >
                Over +25
              </button>
              <button type="button" className="preset-danger" onClick={onHarshBrakePulse}>
                Hard Brake
              </button>
            </div>
          </>
        ) : (
          <div className="gps-row">
            <span className="gps-status">
              <LocateFixed size={15} />
              {gpsActive
                ? 'Live GPS active — device location stays private until you save a trip.'
                : 'Enable GPS to track real speed, street limits, and cameras.'}
            </span>
            <button
              type="button"
              className="gps-toggle-btn"
              onClick={gpsActive ? onStopGps : onRequestGps}
            >
              {gpsActive ? 'Stop GPS' : 'Allow GPS'}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
