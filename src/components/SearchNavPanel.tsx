import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  LocateFixed,
  Navigation,
  RefreshCw,
  Search,
  Sparkles,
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
import { formatDistance, formatDuration, parseDurationString } from '../engine/geo';

interface SearchNavPanelProps {
  mode: DriveMode;
  onModeChange: (mode: DriveMode) => void;
  route: ComputedRoute | null;
  onRouteComputed: (route: ComputedRoute | null) => void;
  activeStep: RouteStep | null;
  remainingRouteMeters: number;
  viewportCenter: LatLng;
  units: SpeedUnits;
  gpsConsentGranted: boolean;
  onRequestGps: () => void;
  gpsError: string | null;
  currentGpsPosition: LatLng | null;
  searchOpen: boolean;
  onSetSearchOpen: (open: boolean) => void;
  onOpenTrips: () => void;
  onOpenSettings: () => void;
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
  gpsConsentGranted,
  onRequestGps,
  gpsError,
  currentGpsPosition,
  searchOpen,
  onSetSearchOpen,
  onOpenTrips,
  onOpenSettings,
}: SearchNavPanelProps) {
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
    if (!searchOpen || originInput.trim().length < 2 || originPlace?.name === originInput) {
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
  }, [searchOpen, originInput, originPlace, viewportCenter]);

  useEffect(() => {
    if (!searchOpen || destInput.trim().length < 2 || destPlace?.name === destInput) {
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
  }, [searchOpen, destInput, destPlace, viewportCenter]);

  async function selectPlace(target: 'origin' | 'dest', suggestion: PlaceSuggestion) {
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
      onSetSearchOpen(false);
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
    const dPayload = destPlace ? { placeId: destPlace.placeId } : destInput.trim();

    if (
      !oPayload ||
      !dPayload ||
      (typeof oPayload === 'string' && oPayload.length < 2) ||
      (typeof dPayload === 'string' && dPayload.length < 2)
    ) {
      setRouteError('Enter both a starting point and destination.');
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
    await runRouteRequest(
      preset.origin,
      preset.dest,
      preset.origin.replace(', Israel', ''),
      preset.dest.replace(', Israel', ''),
    );
  }

  async function handleRefreshTraffic() {
    const last = lastPayloadRef.current;
    if (!last || loadingRoute) return;
    await runRouteRequest(last.oPayload, last.dPayload, last.oLabel, last.dLabel, true);
  }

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
      ? `+${Math.max(1, delayMin)}m jam`
      : trafficTone === 'slow'
        ? `+${delayMin}m traffic`
        : 'Clear traffic';

  return (
    <>
      {/* TOP BAR: Either sleek glanceable Turn Banner OR minimal "Where to?" pill */}
      <header className="top-bar-slot">
        {route ? (
          <div className="turn-banner-v2">
            <div className="turn-arrow-badge">
              <Navigation size={21} />
            </div>
            <div className="turn-main-copy">
              <strong>{activeStep?.instruction || `Head to ${route.destinationLabel}`}</strong>
              <div className="turn-sub-row">
                <span>
                  {formatDistance(remainingRouteMeters || route.distanceMeters, units)} ·{' '}
                  {formatDuration(
                    remainingRouteMeters && route.distanceMeters
                      ? (remainingRouteMeters / route.distanceMeters) * route.durationSeconds
                      : route.durationSeconds,
                  )}
                </span>
                <span className={`traffic-chip chip-${trafficTone}`}>{trafficLabel}</span>
              </div>
            </div>
            <div className="turn-actions">
              <button
                type="button"
                className="top-icon-btn"
                onClick={handleRefreshTraffic}
                disabled={loadingRoute}
                aria-label="Refresh live traffic"
                title="Refresh traffic"
              >
                <RefreshCw size={16} className={loadingRoute ? 'spin' : ''} />
              </button>
              <button
                type="button"
                className="top-icon-btn"
                onClick={() => onSetSearchOpen(true)}
                aria-label="Edit route"
                title="Change route"
              >
                <Search size={16} />
              </button>
              <button
                type="button"
                className="top-icon-btn"
                onClick={() => {
                  lastRouteKeyRef.current = '';
                  lastPayloadRef.current = null;
                  onRouteComputed(null);
                }}
                aria-label="End navigation"
                title="End route"
              >
                <X size={17} />
              </button>
            </div>
          </div>
        ) : (
          <div className="search-pill-row">
            <button
              type="button"
              className="where-to-pill"
              onClick={() => onSetSearchOpen(true)}
              aria-label="Search destination"
            >
              <span className="brand-dot" aria-hidden="true" />
              <Search size={17} className="pill-search-icon" />
              <span className="pill-placeholder">Where to?</span>
              <span className="pill-brand">Slowy</span>
            </button>
          </div>
        )}
      </header>

      {/* EXPANDED SEARCH & ROUTE PLANNER OVERLAY SHEET */}
      {searchOpen && (
        <div
          className="search-sheet-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Plan a route"
        >
          <div className="search-sheet">
            <div className="search-sheet-head">
              <button
                type="button"
                className="top-icon-btn"
                onClick={() => onSetSearchOpen(false)}
                aria-label="Back to map"
              >
                <ChevronLeft size={20} />
              </button>
              <h2>Plan Your Drive</h2>
              <div className="mode-seg" role="tablist" aria-label="Tracking mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'simulation'}
                  className={mode === 'simulation' ? 'active' : ''}
                  onClick={() => onModeChange('simulation')}
                >
                  Sim
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'gps'}
                  className={mode === 'gps' ? 'active' : ''}
                  onClick={() => onModeChange('gps')}
                >
                  GPS
                </button>
              </div>
            </div>

            <form onSubmit={handleComputeRoute} className="sheet-route-form">
              <div className="field-box">
                <span className="route-node node-start" aria-hidden="true" />
                <input
                  type="text"
                  placeholder="Start (or tap locate)"
                  value={originInput}
                  onChange={(e) => {
                    setOriginInput(e.target.value);
                    setOriginPlace(null);
                  }}
                  aria-label="Starting location"
                />
                <button
                  type="button"
                  className="locate-chip"
                  onClick={useCurrentLocationAsOrigin}
                  title="Use current GPS location"
                  aria-label="Use my location"
                >
                  <LocateFixed size={15} />
                </button>
                {originSuggestions.length > 0 && (
                  <ul className="sheet-suggestions" role="listbox">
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

              <div className="field-box">
                <span className="route-node node-end" aria-hidden="true" />
                <input
                  type="text"
                  placeholder="Destination (e.g., Jerusalem, Haifa…)"
                  value={destInput}
                  onChange={(e) => {
                    setDestInput(e.target.value);
                    setDestPlace(null);
                  }}
                  aria-label="Destination"
                  autoFocus
                />
                {destSuggestions.length > 0 && (
                  <ul className="sheet-suggestions" role="listbox">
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

              <button type="submit" className="go-route-btn" disabled={loadingRoute}>
                <Navigation size={16} />
                <span>{loadingRoute ? 'Finding fastest route…' : 'Go'}</span>
              </button>
            </form>

            <div className="sheet-section">
              <span className="sheet-section-label">
                <Sparkles size={13} /> Quick Israel Drives
              </span>
              <div className="sheet-quick-list">
                {QUICK_ROUTES.map((qr) => (
                  <button
                    key={qr.label}
                    type="button"
                    className="sheet-quick-item"
                    onClick={() => handleQuickRoute(qr)}
                    disabled={loadingRoute}
                  >
                    <Navigation size={14} />
                    <span>{qr.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="sheet-footer-links">
              <button
                type="button"
                onClick={() => {
                  onSetSearchOpen(false);
                  onOpenTrips();
                }}
              >
                Saved Trips
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetSearchOpen(false);
                  onOpenSettings();
                }}
              >
                Preferences
              </button>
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
        </div>
      )}
    </>
  );
}
