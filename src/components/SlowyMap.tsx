import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import {
  Camera,
  Crosshair,
  Layers,
  Activity,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  ActiveSectionTelemetry,
  CameraZone,
  ComputedRoute,
  LatLng,
  LiveIsraelCamera,
  MapTheme,
  SlowyMood,
  TrafficSpeedCategory,
} from '../types/slowy';
import { formatDistance } from '../engine/geo';

interface SlowyMapProps {
  center: LatLng;
  vehiclePosition: LatLng;
  headingDeg: number;
  mood: SlowyMood;
  route: ComputedRoute | null;
  cameraZones: CameraZone[];
  liveCameras: LiveIsraelCamera[];
  showTraffic: boolean;
  onToggleTraffic: () => void;
  showLiveCameras: boolean;
  onToggleLiveCameras: () => void;
  mapTheme: MapTheme;
  onCycleMapTheme: () => void;
  voiceEnabled: boolean;
  onToggleVoice: () => void;
  onRecenter: () => void;
  activeSection: ActiveSectionTelemetry | null;
  followVehicle: boolean;
  onUserPan: () => void;
  onDecodedPath: (path: LatLng[]) => void;
  pickMode: 'none' | 'start' | 'end';
  pickedStart: LatLng | null;
  pickedEnd: LatLng | null;
  onPickPoint: (point: LatLng) => void;
  onStartCorridorFromCamera: (cam: LiveIsraelCamera) => void;
  currentUserId: string | null;
  units: 'kmh' | 'mph';
  onConfirmZone: (zoneId: string) => void;
  onDeleteZone: (zoneId: string) => void;
  onViewportCenterChange: (center: LatLng) => void;
  camerasLoading?: boolean;
}

const MOOD_COLOR: Record<SlowyMood, string> = {
  yellow: '#facc15',
  green: '#22c55e',
  red: '#ef4444',
};

const TRAFFIC_COLOR: Record<TrafficSpeedCategory, string> = {
  NORMAL: '#38bdf8',
  SLOW: '#f59e0b',
  TRAFFIC_JAM: '#ef4444',
};

const ZONE_META: Record<
  CameraZone['kind'],
  { label: string; glyph: string; bg: string; border: string }
> = {
  avg_camera: { label: 'Avg-Speed Camera', glyph: 'AVG', bg: '#f59e0b', border: '#92400e' },
  fixed_camera: { label: 'Speed Camera', glyph: 'CAM', bg: '#ef4444', border: '#7f1d1d' },
  police: { label: 'Police', glyph: 'POL', bg: '#3b82f6', border: '#1e3a8a' },
  hazard: { label: 'Road Hazard', glyph: '!', bg: '#f97316', border: '#7c2d12' },
};

function MapLayers({
  route,
  cameraZones,
  activeSection,
  vehiclePosition,
  followVehicle,
  showTraffic,
  mapTheme,
  onDecodedPath,
  pickMode,
  onPickPoint,
  onUserPan,
  onViewportCenterChange,
}: {
  route: ComputedRoute | null;
  cameraZones: CameraZone[];
  activeSection: ActiveSectionTelemetry | null;
  vehiclePosition: LatLng;
  followVehicle: boolean;
  showTraffic: boolean;
  mapTheme: MapTheme;
  onDecodedPath: (path: LatLng[]) => void;
  pickMode: 'none' | 'start' | 'end';
  onPickPoint: (point: LatLng) => void;
  onUserPan: () => void;
  onViewportCenterChange: (center: LatLng) => void;
}) {
  const map = useMap();
  const geometryLib = useMapsLibrary('geometry');
  const mapsLib = useMapsLibrary('maps');
  const routePolylinesRef = useRef<google.maps.Polyline[]>([]);
  const corridorPolylinesRef = useRef<google.maps.Polyline[]>([]);
  const trafficLayerRef = useRef<google.maps.TrafficLayer | null>(null);

  useEffect(() => {
    if (!map) return;
    map.setMapTypeId(mapTheme === 'satellite' ? 'hybrid' : 'roadmap');
  }, [map, mapTheme]);

  useEffect(() => {
    if (!map || !mapsLib) return;
    if (showTraffic) {
      if (!trafficLayerRef.current) {
        trafficLayerRef.current = new mapsLib.TrafficLayer();
      }
      trafficLayerRef.current.setMap(map);
    } else if (trafficLayerRef.current) {
      trafficLayerRef.current.setMap(null);
    }
    return () => {
      trafficLayerRef.current?.setMap(null);
    };
  }, [map, mapsLib, showTraffic]);

  useEffect(() => {
    if (!map) return;
    const dragListener = map.addListener('dragstart', onUserPan);
    const idleListener = map.addListener('idle', () => {
      const c = map.getCenter();
      if (c) onViewportCenterChange({ lat: c.lat(), lng: c.lng() });
    });
    return () => {
      dragListener.remove();
      idleListener.remove();
    };
  }, [map, onUserPan, onViewportCenterChange]);

  useEffect(() => {
    if (!map || pickMode === 'none') return;
    const clickListener = map.addListener('click', (ev: google.maps.MapMouseEvent) => {
      if (ev.latLng) {
        onPickPoint({ lat: ev.latLng.lat(), lng: ev.latLng.lng() });
      }
    });
    return () => clickListener.remove();
  }, [map, pickMode, onPickPoint]);

  useEffect(() => {
    if (!map || !geometryLib) return;
    for (const p of routePolylinesRef.current) p.setMap(null);
    routePolylinesRef.current = [];

    if (!route?.encodedPolyline) {
      onDecodedPath([]);
      return;
    }

    const path = geometryLib.encoding
      .decodePath(route.encodedPolyline)
      .map((pt) => ({ lat: pt.lat(), lng: pt.lng() }));
    onDecodedPath(path);

    const created: google.maps.Polyline[] = [];
    // Dark outer casing for crisp legibility over TrafficLayer and satellite imagery
    created.push(
      new google.maps.Polyline({
        path,
        map,
        strokeColor: '#070b12',
        strokeOpacity: 0.9,
        strokeWeight: 10,
        zIndex: 9,
      }),
    );

    const intervals = route.speedReadingIntervals;
    if (intervals && intervals.length > 0) {
      for (const iv of intervals) {
        const startIdx = Math.max(0, iv.startPolylinePointIndex ?? 0);
        const endIdx = Math.min(path.length - 1, iv.endPolylinePointIndex ?? path.length - 1);
        if (endIdx <= startIdx) continue;
        const segment = path.slice(startIdx, endIdx + 1);
        created.push(
          new google.maps.Polyline({
            path: segment,
            map,
            strokeColor: TRAFFIC_COLOR[iv.speed] ?? '#38bdf8',
            strokeOpacity: 0.96,
            strokeWeight: 6,
            zIndex: 11,
          }),
        );
      }
    } else {
      created.push(
        new google.maps.Polyline({
          path,
          map,
          strokeColor: '#38bdf8',
          strokeOpacity: 0.94,
          strokeWeight: 6,
          zIndex: 11,
        }),
      );
    }

    routePolylinesRef.current = created;

    if (route.viewport) {
      map.fitBounds(route.viewport, { top: 145, right: 76, bottom: 190, left: 60 });
    } else if (path.length >= 2) {
      const bounds = new google.maps.LatLngBounds();
      for (const p of path) bounds.extend(p);
      map.fitBounds(bounds, { top: 145, right: 76, bottom: 190, left: 60 });
    }

    return () => {
      for (const p of created) p.setMap(null);
      routePolylinesRef.current = [];
    };
  }, [map, geometryLib, route, onDecodedPath]);

  useEffect(() => {
    if (!map) return;
    for (const poly of corridorPolylinesRef.current) poly.setMap(null);
    corridorPolylinesRef.current = [];

    for (const z of cameraZones) {
      if (z.kind !== 'avg_camera') continue;
      const path =
        z.polylinePath && z.polylinePath.length >= 2
          ? z.polylinePath
          : [
              { lat: z.startLat, lng: z.startLng },
              { lat: z.endLat, lng: z.endLng },
            ];
      const isActive = activeSection?.zone.id === z.id;
      const color = isActive
        ? activeSection.status === 'fine_risk'
          ? '#ef4444'
          : activeSection.status === 'caution'
            ? '#facc15'
            : '#22c55e'
        : '#f59e0b';

      const line = new google.maps.Polyline({
        path,
        map,
        strokeColor: color,
        strokeOpacity: isActive ? 0.98 : 0.82,
        strokeWeight: isActive ? 9 : 6,
        zIndex: isActive ? 25 : 18,
      });
      corridorPolylinesRef.current.push(line);
    }

    return () => {
      for (const poly of corridorPolylinesRef.current) poly.setMap(null);
      corridorPolylinesRef.current = [];
    };
  }, [map, cameraZones, activeSection]);

  useEffect(() => {
    if (!map || !followVehicle) return;
    map.panTo(vehiclePosition);
  }, [map, followVehicle, vehiclePosition]);

  return null;
}

export function SlowyMap({
  center,
  vehiclePosition,
  headingDeg,
  mood,
  route,
  cameraZones,
  liveCameras,
  showTraffic,
  onToggleTraffic,
  showLiveCameras,
  onToggleLiveCameras,
  mapTheme,
  onCycleMapTheme,
  voiceEnabled,
  onToggleVoice,
  onRecenter,
  activeSection,
  followVehicle,
  onUserPan,
  onDecodedPath,
  pickMode,
  pickedStart,
  pickedEnd,
  onPickPoint,
  onStartCorridorFromCamera,
  currentUserId,
  units,
  onConfirmZone,
  onDeleteZone,
  onViewportCenterChange,
  camerasLoading = false,
}: SlowyMapProps) {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const mapId = import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID';
  const [authError, setAuthError] = useState<string | null>(null);
  const [selectedZone, setSelectedZone] = useState<CameraZone | null>(null);
  const [selectedLiveCam, setSelectedLiveCam] = useState<LiveIsraelCamera | null>(null);

  useEffect(() => {
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
      setAuthError(
        'Map authentication failed. Check the Maps API key restrictions and allowed referrers.',
      );
    };
    return () => {
      delete (window as unknown as { gm_authFailure?: () => void }).gm_authFailure;
    };
  }, []);

  const activeZones = useMemo(
    () =>
      cameraZones.filter(
        (z) =>
          Number.isFinite(z.startLat) &&
          Number.isFinite(z.startLng) &&
          Math.abs(z.startLat) <= 90 &&
          Math.abs(z.startLng) <= 180,
      ),
    [cameraZones],
  );

  if (!apiKey || authError) {
    return (
      <div className="map-error-fallback" role="alert">
        <h2>Interactive Map Unavailable</h2>
        <p>
          {authError ??
            'Google Maps client key is not configured. Set VITE_GOOGLE_MAPS_API_KEY to load the map.'}
        </p>
      </div>
    );
  }

  return (
    <div className={`map-shell ${pickMode !== 'none' ? 'map-picking' : ''}`}>
      <APIProvider apiKey={apiKey} language="en" region="IL">
        <GoogleMap
          key={mapTheme === 'light' ? 'light' : 'dark'}
          defaultCenter={center}
          defaultZoom={12}
          mapId={mapId}
          colorScheme={mapTheme === 'light' ? 'LIGHT' : 'DARK'}
          internalUsageAttributionIds={['gmp_git_agentskills_v1']}
          gestureHandling="greedy"
          disableDefaultUI
          zoomControl={false}
          clickableIcons={false}
          style={{ width: '100%', height: '100%' }}
        >
          <MapLayers
            route={route}
            cameraZones={activeZones}
            activeSection={activeSection}
            vehiclePosition={vehiclePosition}
            followVehicle={followVehicle}
            showTraffic={showTraffic}
            mapTheme={mapTheme}
            onDecodedPath={onDecodedPath}
            pickMode={pickMode}
            onPickPoint={onPickPoint}
            onUserPan={onUserPan}
            onViewportCenterChange={onViewportCenterChange}
          />

          {/* Driver vehicle puck */}
          <AdvancedMarker
            position={vehiclePosition}
            title="Slowy Vehicle Position"
            zIndex={42}
          >
            <div
              className="vehicle-puck"
              style={{
                borderColor: MOOD_COLOR[mood],
                boxShadow: `0 0 0 6px ${MOOD_COLOR[mood]}33, 0 8px 20px rgba(0,0,0,0.55)`,
                transform: `rotate(${headingDeg}deg)`,
              }}
            >
              <svg viewBox="0 0 32 32" width="22" height="22" aria-hidden="true">
                <path
                  d="M 16 3 L 26 26 L 16 21 L 6 26 Z"
                  fill={MOOD_COLOR[mood]}
                  stroke="#0f172a"
                  strokeWidth="2"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          </AdvancedMarker>

          {/* Route Destination Marker */}
          {route && (
            <AdvancedMarker position={route.destination} title={route.destinationLabel} zIndex={26}>
              <Pin background="#0ea5e9" borderColor="#0369a1" glyphColor="#ffffff" glyphText="D" />
            </AdvancedMarker>
          )}

          {/* Real Israel Speed / A3 Red-Light Cameras (OpenStreetMap) */}
          {showLiveCameras &&
            liveCameras.map((cam) => (
              <AdvancedMarker
                key={cam.id}
                position={{ lat: cam.lat, lng: cam.lng }}
                title={cam.title}
                onClick={() => {
                  setSelectedZone(null);
                  setSelectedLiveCam(cam);
                }}
                zIndex={19}
              >
                <div
                  className={`il-cam-pin subtype-${cam.cameraSubtype}`}
                  aria-label={cam.title}
                >
                  <span>
                    {cam.speedLimitKmh
                      ? cam.speedLimitKmh
                      : cam.cameraSubtype === 'red_light_speed'
                        ? 'A3'
                        : cam.cameraSubtype === 'avg_camera'
                          ? 'AVG'
                          : 'CAM'}
                  </span>
                </div>
              </AdvancedMarker>
            ))}

          {/* Community / Training Camera Zones & Hazards */}
          {activeZones.map((zone) => {
            const meta = ZONE_META[zone.kind];
            return (
              <div key={zone.id}>
                <AdvancedMarker
                  position={{ lat: zone.startLat, lng: zone.startLng }}
                  title={zone.title}
                  onClick={() => {
                    setSelectedLiveCam(null);
                    setSelectedZone(zone);
                  }}
                  zIndex={zone.isSimulated ? 28 : 22}
                >
                  <div className="zone-marker" style={{ background: meta.bg, borderColor: meta.border }}>
                    <span>{zone.kind === 'avg_camera' ? `${zone.speedLimitKmh}` : meta.glyph}</span>
                  </div>
                </AdvancedMarker>

                {zone.kind === 'avg_camera' && (
                  <AdvancedMarker
                    position={{ lat: zone.endLat, lng: zone.endLng }}
                    title={`${zone.title} (Exit Gantry)`}
                    onClick={() => {
                      setSelectedLiveCam(null);
                      setSelectedZone(zone);
                    }}
                    zIndex={21}
                  >
                    <div className="zone-exit-marker">
                      <span>EXIT</span>
                    </div>
                  </AdvancedMarker>
                )}
              </div>
            );
          })}

          {/* Picked points when creating a new report */}
          {pickedStart && (
            <AdvancedMarker position={pickedStart} title="Entry point" zIndex={50}>
              <Pin background="#22c55e" borderColor="#14532d" glyphColor="#052e16" glyphText="A" />
            </AdvancedMarker>
          )}
          {pickedEnd && (
            <AdvancedMarker position={pickedEnd} title="Exit point" zIndex={50}>
              <Pin background="#ef4444" borderColor="#7f1d1d" glyphColor="#ffffff" glyphText="B" />
            </AdvancedMarker>
          )}

          {/* InfoWindow for real Israel camera */}
          {selectedLiveCam && (
            <InfoWindow
              position={{ lat: selectedLiveCam.lat, lng: selectedLiveCam.lng }}
              onCloseClick={() => setSelectedLiveCam(null)}
            >
              <div className="zone-info-window">
                <h4>{selectedLiveCam.title}</h4>
                <p className="zone-info-sub">
                  {selectedLiveCam.cameraSubtype === 'red_light_speed'
                    ? 'Red-light & speed enforcement'
                    : selectedLiveCam.cameraSubtype === 'avg_camera'
                      ? 'Average-speed enforcement'
                      : 'Fixed speed camera'}
                  {selectedLiveCam.speedLimitKmh ? ` · Limit ${selectedLiveCam.speedLimitKmh} km/h` : ''}
                  {selectedLiveCam.direction ? ` · Dir ${selectedLiveCam.direction}°` : ''}
                </p>
                <p className="zone-info-meta">Source: {selectedLiveCam.source} live map data</p>
                <div className="zone-info-actions">
                  <button
                    type="button"
                    className="iw-btn iw-confirm"
                    onClick={() => {
                      onStartCorridorFromCamera(selectedLiveCam);
                      setSelectedLiveCam(null);
                    }}
                  >
                    Add Avg-Speed Corridor From Here
                  </button>
                </div>
              </div>
            </InfoWindow>
          )}

          {/* InfoWindow for selected community/training camera or hazard */}
          {selectedZone && (
            <InfoWindow
              position={{ lat: selectedZone.startLat, lng: selectedZone.startLng }}
              onCloseClick={() => setSelectedZone(null)}
            >
              <div className="zone-info-window">
                <h4>{selectedZone.title}</h4>
                <p className="zone-info-sub">
                  {ZONE_META[selectedZone.kind].label} · Limit {selectedZone.speedLimitKmh} km/h
                  {selectedZone.kind === 'avg_camera'
                    ? ` · ${formatDistance(selectedZone.corridorLengthMeters, units)}`
                    : ''}
                </p>
                <p className="zone-info-meta">
                  {selectedZone.isSimulated
                    ? 'Training corridor generated along your active route.'
                    : `Reported by ${selectedZone.reporterName} · ${selectedZone.confirmCount} confirmations`}
                </p>
                {!selectedZone.isSimulated && (
                  <div className="zone-info-actions">
                    {selectedZone.ownerId !== currentUserId && selectedZone.isPublic && (
                      <button
                        type="button"
                        className="iw-btn iw-confirm"
                        onClick={() => onConfirmZone(selectedZone.id)}
                      >
                        {currentUserId && selectedZone.confirmedBy.includes(currentUserId)
                          ? 'Remove confirm'
                          : 'Still here (+1)'}
                      </button>
                    )}
                    {selectedZone.ownerId === currentUserId && (
                      <button
                        type="button"
                        className="iw-btn iw-delete"
                        onClick={() => {
                          onDeleteZone(selectedZone.id);
                          setSelectedZone(null);
                        }}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )}
              </div>
            </InfoWindow>
          )}
        </GoogleMap>
      </APIProvider>

      {/* Modern Floating Right-Edge Map Layer Rail */}
      <div className="map-layer-rail" role="toolbar" aria-label="Map layers and controls">
        <button
          type="button"
          className={`layer-btn ${showTraffic ? 'active-green' : ''}`}
          onClick={onToggleTraffic}
          title={showTraffic ? 'Hide live traffic' : 'Show live traffic'}
          aria-pressed={showTraffic}
        >
          <Activity size={17} />
          <span>Traffic</span>
        </button>

        <button
          type="button"
          className={`layer-btn ${showLiveCameras ? 'active-amber' : ''}`}
          onClick={onToggleLiveCameras}
          title={showLiveCameras ? 'Hide Israel speed cameras' : 'Show Israel speed cameras'}
          aria-pressed={showLiveCameras}
        >
          <Camera size={17} />
          <span>{camerasLoading ? '…' : liveCameras.length}</span>
        </button>

        <button
          type="button"
          className="layer-btn"
          onClick={onCycleMapTheme}
          title={`Map style: ${mapTheme}`}
        >
          <Layers size={17} />
          <span>{mapTheme === 'dark' ? 'Dark' : mapTheme === 'satellite' ? 'Sat' : 'Day'}</span>
        </button>

        <button
          type="button"
          className={`layer-btn ${voiceEnabled ? 'active-sky' : ''}`}
          onClick={onToggleVoice}
          title={voiceEnabled ? 'Mute voice alerts' : 'Enable voice alerts'}
          aria-pressed={voiceEnabled}
        >
          {voiceEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
        </button>

        {!followVehicle && (
          <button
            type="button"
            className="layer-btn active-sky"
            onClick={onRecenter}
            title="Recenter on vehicle"
            aria-label="Recenter map"
          >
            <Crosshair size={17} />
          </button>
        )}
      </div>

      {pickMode !== 'none' && (
        <div className="map-pick-banner" role="status">
          Tap anywhere on the map to set the{' '}
          <strong>{pickMode === 'start' ? 'Entry gantry' : 'Exit gantry'}</strong> location.
        </div>
      )}
    </div>
  );
}
