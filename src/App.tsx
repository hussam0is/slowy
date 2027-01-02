import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveSectionTelemetry,
  CameraZone,
  CoachMessage,
  ComputedRoute,
  DriveMode,
  LatLng,
  LiveIsraelCamera,
  LiveRoadInfo,
  MapTheme,
  SlowyMood,
  TripTelemetry,
  UpcomingFixedCamera,
} from './types/slowy';
import {
  bearingDegrees,
  computeCumulativeDistances,
  haversineMeters,
  interpolateAlongPolyline,
  projectPointOntoPolyline,
} from './engine/geo';
import {
  buildSimulatedCorridorOnRoute,
  computeBehaviorScore,
  evaluateSectionZone,
  evaluateSlowyMood,
  getDominantMood,
} from './engine/telemetry';
import { answerQuickAsk, speakSlowy, type QuickAskId } from './engine/slowyCoach';
import { getStandaloneUrl } from './firebase';
import { useSlowyStore } from './hooks/useSlowyStore';
import { SlowyMap } from './components/SlowyMap';
import { SearchNavPanel } from './components/SearchNavPanel';
import { AvgCameraHud } from './components/AvgCameraHud';
import { CockpitHud } from './components/CockpitHud';
import { ReportModal } from './components/ReportModal';
import { TripsDrawer } from './components/TripsDrawer';
import { SettingsModal } from './components/SettingsModal';

const DEFAULT_CENTER: LatLng = { lat: 32.0853, lng: 34.7818 };

function createInitialTelemetry(pos: LatLng): TripTelemetry {
  return {
    isDriving: false,
    currentSpeedKmh: 0,
    recentAccelMps2: 0,
    headingDeg: 0,
    position: pos,
    distanceMeters: 0,
    durationSeconds: 0,
    tripAvgSpeedKmh: 0,
    maxSpeedKmh: 0,
    greenSec: 0,
    yellowSec: 0,
    redSec: 0,
    harshEventsCount: 0,
    cameraZonesPassed: 0,
    cameraZonesClearedSafely: 0,
    behaviorScore: 100,
    dominantState: 'yellow',
  };
}

function cameraCellKey(lat: number, lng: number): string {
  const qLat = Math.round(lat / 0.08) * 0.08;
  const qLng = Math.round(lng / 0.08) * 0.08;
  return `${qLat.toFixed(2)},${qLng.toFixed(2)}`;
}

function angleDiffDeg(a: number, b: number): number {
  const diff = Math.abs(((a - b + 540) % 360) - 180);
  return diff;
}

export default function App() {
  const store = useSlowyStore();
  const { settings } = store;

  const [mode, setMode] = useState<DriveMode>('simulation');
  const [route, setRoute] = useState<ComputedRoute | null>(null);
  const [decodedPath, setDecodedPath] = useState<LatLng[]>([]);
  const [viewportCenter, setViewportCenter] = useState<LatLng>(DEFAULT_CENTER);
  const [followVehicle, setFollowVehicle] = useState(true);

  const [showTraffic, setShowTraffic] = useState(true);
  const [showLiveCameras, setShowLiveCameras] = useState(true);
  const [mapTheme, setMapTheme] = useState<MapTheme>('dark');
  const [voiceEnabledLocal, setVoiceEnabledLocal] = useState(settings.voiceEnabled);

  const [liveCamerasMap, setLiveCamerasMap] = useState<Map<string, LiveIsraelCamera>>(
    () => new Map(),
  );
  const [camerasLoading, setCamerasLoading] = useState(false);
  const [liveRoadInfo, setLiveRoadInfo] = useState<LiveRoadInfo | null>(null);

  const [includeTrainingCorridor, setIncludeTrainingCorridor] = useState(true);
  const [simPlaying, setSimPlaying] = useState(false);
  const [simTargetSpeedKmh, setSimTargetSpeedKmh] = useState(80);
  const [simProgressMeters, setSimProgressMeters] = useState(0);

  const [gpsConsentGranted, setGpsConsentGranted] = useState(false);
  const [gpsActive, setGpsActive] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [currentGpsPosition, setCurrentGpsPosition] = useState<LatLng | null>(null);

  const [telemetry, setTelemetry] = useState<TripTelemetry>(() =>
    createInitialTelemetry(DEFAULT_CENTER),
  );
  const [activeSection, setActiveSection] = useState<ActiveSectionTelemetry | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportPrefill, setReportPrefill] = useState<{
    point: LatLng;
    title?: string;
    speedLimitKmh?: number;
  } | null>(null);
  const [tripsOpen, setTripsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingTrip, setSavingTrip] = useState(false);

  const [pickMode, setPickMode] = useState<'none' | 'start' | 'end'>('none');
  const [pickedStart, setPickedStart] = useState<LatLng | null>(null);
  const [pickedEnd, setPickedEnd] = useState<LatLng | null>(null);

  const [messages, setMessages] = useState<CoachMessage[]>([
    {
      id: 'welcome',
      role: 'slowy',
      mood: 'yellow',
      text: "Hey! I'm Slowy. Live traffic, Israel speed cameras, and street speed limits are active — I'll turn Green when you're smooth and safe, and Red if you speed or risk an average-speed fine.",
      timestamp: Date.now(),
    },
  ]);

  useEffect(() => {
    setVoiceEnabledLocal(settings.voiceEnabled);
  }, [settings.voiceEnabled]);

  const liveCameras = useMemo(
    () => Array.from(liveCamerasMap.values()),
    [liveCamerasMap],
  );

  const cumDist = useMemo(() => computeCumulativeDistances(decodedPath), [decodedPath]);
  const totalRouteMeters = cumDist.length > 0 ? cumDist[cumDist.length - 1] : 0;

  const trainingZone = useMemo<CameraZone | null>(() => {
    if (!includeTrainingCorridor || decodedPath.length < 2) return null;
    const baseLimit = liveRoadInfo?.speedLimitKmh ?? settings.defaultSpeedLimitKmh;
    return buildSimulatedCorridorOnRoute(decodedPath, baseLimit);
  }, [includeTrainingCorridor, decodedPath, liveRoadInfo?.speedLimitKmh, settings.defaultSpeedLimitKmh]);

  const allCameraZones = useMemo(() => {
    return trainingZone ? [trainingZone, ...store.cameraZones] : store.cameraZones;
  }, [trainingZone, store.cameraZones]);

  const fetchedCameraCellsRef = useRef<Set<string>>(new Set());
  const lastCameraPanRef = useRef<LatLng | null>(null);
  const lastRoadLookupRef = useRef<{ pos: LatLng; ts: number } | null>(null);
  const warnedLiveCamIdsRef = useRef<Set<string>>(new Set());

  const simProgressRef = useRef(0);
  const speedRef = useRef(0);
  const targetSpeedRef = useRef(simTargetSpeedKmh);
  const lastMoodRef = useRef<SlowyMood>('yellow');
  const activeZoneStateRef = useRef<{
    id: string;
    enteredAtTripSec: number;
    enteredDistMeters: number;
    entryTimeMs: number;
    lastAvgKmh: number;
  } | null>(null);
  const completedZoneIdsRef = useRef<Set<string>>(new Set());
  const lastHarshAtRef = useRef(0);
  const lastGpsSampleRef = useRef<{ pos: LatLng; ts: number; speedKmh: number } | null>(null);
  const tripViolationsRef = useRef(0);
  const tripClockRef = useRef(0);

  useEffect(() => {
    targetSpeedRef.current = simTargetSpeedKmh;
  }, [simTargetSpeedKmh]);

  const fetchIsraelCamerasAt = useCallback(async (pt: LatLng) => {
    const key = cameraCellKey(pt.lat, pt.lng);
    if (fetchedCameraCellsRef.current.has(key)) return;
    fetchedCameraCellsRef.current.add(key);
    lastCameraPanRef.current = pt;
    setCamerasLoading(true);
    try {
      const resp = await fetch(
        `/api/israel/cameras?lat=${encodeURIComponent(pt.lat.toFixed(5))}&lng=${encodeURIComponent(pt.lng.toFixed(5))}&span=0.18`,
      );
      if (!resp.ok) {
        fetchedCameraCellsRef.current.delete(key);
        return;
      }
      const data = await resp.json().catch(() => null);
      if (data?.degraded) {
        fetchedCameraCellsRef.current.delete(key);
      }
      const rows = Array.isArray(data?.cameras) ? (data.cameras as LiveIsraelCamera[]) : [];
      if (rows.length > 0) {
        setLiveCamerasMap((prev) => {
          const next = new Map(prev);
          for (const c of rows) next.set(c.id, c);
          return next;
        });
      }
    } catch {
      fetchedCameraCellsRef.current.delete(key);
    } finally {
      setCamerasLoading(false);
    }
  }, []);

  const fetchRoadLimitAt = useCallback(async (pt: LatLng, force = false) => {
    const prev = lastRoadLookupRef.current;
    const now = Date.now();
    if (!force && prev) {
      const moved = haversineMeters(prev.pos, pt);
      if (moved < 180 || now - prev.ts < 4000) return;
    }
    lastRoadLookupRef.current = { pos: pt, ts: now };
    try {
      const resp = await fetch(
        `/api/israel/road-limit?lat=${encodeURIComponent(pt.lat.toFixed(5))}&lng=${encodeURIComponent(pt.lng.toFixed(5))}`,
      );
      if (!resp.ok) return;
      const data = await resp.json().catch(() => null);
      if (data?.found && Number.isFinite(data.speedLimitKmh)) {
        setLiveRoadInfo({
          roadName: String(data.roadName || 'Road'),
          roadNameHe: data.roadNameHe ? String(data.roadNameHe) : null,
          roadRef: data.roadRef ? String(data.roadRef) : null,
          highwayClass: String(data.highwayClass || 'road'),
          speedLimitKmh: Number(data.speedLimitKmh),
          isPostedMaxspeed: Boolean(data.isPostedMaxspeed),
          fetchedAt: now,
        });
      }
    } catch {
      // Keep last known road speed limit silently.
    }
  }, []);

  // Initial Israel cameras & road limit lookup around default center
  useEffect(() => {
    void fetchIsraelCamerasAt(DEFAULT_CENTER);
    void fetchRoadLimitAt(DEFAULT_CENTER, true);
  }, [fetchIsraelCamerasAt, fetchRoadLimitAt]);

  // Fetch cameras when user pans > 5 km from last fetched cell (debounced 600ms)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const prev = lastCameraPanRef.current;
      if (!prev || haversineMeters(prev, viewportCenter) > 5000) {
        void fetchIsraelCamerasAt(viewportCenter);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [viewportCenter, fetchIsraelCamerasAt]);

  // Fetch live street speed limit when vehicle moves >= 180m (throttled >= 4s)
  useEffect(() => {
    void fetchRoadLimitAt(telemetry.position);
  }, [telemetry.position, fetchRoadLimitAt]);

  const handleDecodedPath = useCallback(
    (path: LatLng[]) => {
      setDecodedPath(path);
      if (path.length >= 2) {
        simProgressRef.current = 0;
        setSimProgressMeters(0);
        speedRef.current = 0;
        activeZoneStateRef.current = null;
        completedZoneIdsRef.current = new Set();
        warnedLiveCamIdsRef.current = new Set();
        tripViolationsRef.current = 0;
        tripClockRef.current = 0;
        setActiveSection(null);
        setTelemetry(createInitialTelemetry(path[0]));
        setFollowVehicle(true);

        // Fetch street speed limit at route start & real Israel cameras at up to 3 points along the route
        void fetchRoadLimitAt(path[0], true);
        const samples = [
          path[0],
          path[Math.floor(path.length * 0.5)],
          path[path.length - 1],
        ];
        for (const s of samples) {
          void fetchIsraelCamerasAt(s);
        }
      }
    },
    [fetchIsraelCamerasAt, fetchRoadLimitAt],
  );

  const handlePickPoint = useCallback(
    (point: LatLng) => {
      if (pickMode === 'start') {
        setPickedStart(point);
        setPickMode('none');
      } else if (pickMode === 'end') {
        setPickedEnd(point);
        setPickMode('none');
      }
    },
    [pickMode],
  );

  const handleStartCorridorFromCamera = useCallback((cam: LiveIsraelCamera) => {
    setPickedStart({ lat: cam.lat, lng: cam.lng });
    setPickedEnd(null);
    setReportPrefill({
      point: { lat: cam.lat, lng: cam.lng },
      title: cam.title,
      speedLimitKmh: cam.speedLimitKmh ?? undefined,
    });
    setReportOpen(true);
  }, []);

  // Detect approaching real fixed/red-light/avg Israel cameras within 500m (when not inside an avg-speed corridor)
  const upcomingCamera = useMemo<UpcomingFixedCamera | null>(() => {
    if (activeSection?.phase === 'inside' || liveCameras.length === 0) return null;
    let best: UpcomingFixedCamera | null = null;
    let bestScore = Infinity;

    for (const cam of liveCameras) {
      const dist = haversineMeters(telemetry.position, { lat: cam.lat, lng: cam.lng });
      if (dist > 500) continue;

      const brg = bearingDegrees(telemetry.position, { lat: cam.lat, lng: cam.lng });
      const ahead =
        telemetry.currentSpeedKmh < 5 || angleDiffDeg(brg, telemetry.headingDeg) <= 95;
      if (!ahead && dist > 140) continue;

      const score = dist + (ahead ? 0 : 250);
      if (score < bestScore) {
        bestScore = score;
        best = {
          camera: cam,
          distanceMeters: dist,
          effectiveLimitKmh:
            cam.speedLimitKmh ?? liveRoadInfo?.speedLimitKmh ?? settings.defaultSpeedLimitKmh,
        };
      }
    }
    return best;
  }, [
    activeSection?.phase,
    liveCameras,
    telemetry.position,
    telemetry.headingDeg,
    telemetry.currentSpeedKmh,
    liveRoadInfo?.speedLimitKmh,
    settings.defaultSpeedLimitKmh,
  ]);

  // Exact activeLimitKmh priority:
  // 1) Active avg-speed camera zone limit
  // 2) Nearby fixed camera explicit limit (within 350m)
  // 3) Live OSM street speed limit
  // 4) User's fallback default
  const { activeLimitKmh, limitSourceLabel } = useMemo(() => {
    if (activeSection?.zone.speedLimitKmh) {
      return { activeLimitKmh: activeSection.zone.speedLimitKmh, limitSourceLabel: 'Camera zone' };
    }
    if (
      upcomingCamera &&
      upcomingCamera.distanceMeters <= 350 &&
      upcomingCamera.camera.speedLimitKmh
    ) {
      return {
        activeLimitKmh: upcomingCamera.camera.speedLimitKmh,
        limitSourceLabel: 'Camera limit',
      };
    }
    if (liveRoadInfo) {
      return {
        activeLimitKmh: liveRoadInfo.speedLimitKmh,
        limitSourceLabel: liveRoadInfo.isPostedMaxspeed ? 'Posted sign' : 'IL road limit',
      };
    }
    return {
      activeLimitKmh: settings.defaultSpeedLimitKmh,
      limitSourceLabel: 'Default',
    };
  }, [activeSection, upcomingCamera, liveRoadInfo, settings.defaultSpeedLimitKmh]);

  const approachingZone =
    activeSection?.phase === 'approaching' ? activeSection.zone : null;

  const evaluation = useMemo(
    () =>
      evaluateSlowyMood({
        currentSpeedKmh: telemetry.currentSpeedKmh,
        activeLimitKmh,
        sectionTelemetry: activeSection,
        approachingZone,
        recentAccelMps2: telemetry.recentAccelMps2,
        isDriving: telemetry.isDriving,
        toleranceKmh: settings.cameraToleranceKmh,
      }),
    [
      telemetry.currentSpeedKmh,
      telemetry.recentAccelMps2,
      telemetry.isDriving,
      activeLimitKmh,
      activeSection,
      approachingZone,
      settings.cameraToleranceKmh,
    ],
  );

  // Calm one-time voice warning when approaching a real Israel camera
  useEffect(() => {
    if (!upcomingCamera || !telemetry.isDriving) return;
    if (warnedLiveCamIdsRef.current.has(upcomingCamera.camera.id)) return;
    warnedLiveCamIdsRef.current.add(upcomingCamera.camera.id);
    const kindWord =
      upcomingCamera.camera.cameraSubtype === 'red_light_speed'
        ? 'Red-light and speed camera'
        : upcomingCamera.camera.cameraSubtype === 'avg_camera'
          ? 'Average-speed camera'
          : 'Speed camera';
    speakSlowy(
      `${kindWord} ahead in ${Math.round(upcomingCamera.distanceMeters)} meters. Limit ${upcomingCamera.effectiveLimitKmh}.`,
      voiceEnabledLocal,
    );
  }, [upcomingCamera, telemetry.isDriving, voiceEnabledLocal]);

  // Voice & coaching feed on mood transitions
  useEffect(() => {
    if (evaluation.mood === lastMoodRef.current) return;
    lastMoodRef.current = evaluation.mood;
    if (telemetry.isDriving && evaluation.mood === 'red') {
      speakSlowy(`${evaluation.headline}. ${evaluation.subline}`, voiceEnabledLocal);
      setMessages((prev) => [
        ...prev.slice(-18),
        {
          id: `m-${Date.now()}`,
          role: 'slowy',
          mood: 'red',
          text: `${evaluation.headline} — ${evaluation.subline}`,
          timestamp: Date.now(),
        },
      ]);
    }
  }, [evaluation.mood, evaluation.headline, evaluation.subline, telemetry.isDriving, voiceEnabledLocal]);

  const evaluateCorridors = useCallback(
    (
      pos: LatLng,
      speedKmh: number,
      distAlongRoute: number,
      tripDistanceMeters: number,
      elapsedTripSec: number,
      isSim: boolean,
    ) => {
      let bestSection: ActiveSectionTelemetry | null = null;
      let passedDelta = 0;
      let clearedDelta = 0;

      for (const zone of allCameraZones) {
        if (zone.kind !== 'avg_camera') continue;

        if (isSim && zone.isSimulated && zone.startDistanceOnRoute != null && zone.endDistanceOnRoute != null) {
          const s = zone.startDistanceOnRoute;
          const e = zone.endDistanceOnRoute;
          if (distAlongRoute >= s - 800 && distAlongRoute < s) {
            bestSection = evaluateSectionZone(
              zone,
              0,
              0,
              speedKmh,
              settings.cameraToleranceKmh,
              'approaching',
              s - distAlongRoute,
            );
          } else if (distAlongRoute >= s && distAlongRoute <= e) {
            if (activeZoneStateRef.current?.id !== zone.id) {
              activeZoneStateRef.current = {
                id: zone.id,
                enteredAtTripSec: elapsedTripSec,
                enteredDistMeters: distAlongRoute,
                entryTimeMs: Date.now(),
                lastAvgKmh: speedKmh,
              };
            }
            const progress = distAlongRoute - s;
            const zoneElapsed = Math.max(0.5, elapsedTripSec - activeZoneStateRef.current.enteredAtTripSec);
            const sec = evaluateSectionZone(
              zone,
              progress,
              zoneElapsed,
              speedKmh,
              settings.cameraToleranceKmh,
              'inside',
            );
            activeZoneStateRef.current.lastAvgKmh = sec.sectionAvgSpeedKmh;
            bestSection = sec;
          } else if (distAlongRoute > e && activeZoneStateRef.current?.id === zone.id) {
            if (!completedZoneIdsRef.current.has(zone.id)) {
              completedZoneIdsRef.current.add(zone.id);
              passedDelta += 1;
              if (activeZoneStateRef.current.lastAvgKmh <= zone.speedLimitKmh + settings.cameraToleranceKmh) {
                clearedDelta += 1;
              } else {
                tripViolationsRef.current += 1;
              }
            }
            activeZoneStateRef.current = null;
          }
          continue;
        }

        // Real / community camera zone proximity check
        const startPt = { lat: zone.startLat, lng: zone.startLng };
        const endPt = { lat: zone.endLat, lng: zone.endLng };
        const dStart = haversineMeters(pos, startPt);
        const dEnd = haversineMeters(pos, endPt);
        const corridorLen = Math.max(zone.corridorLengthMeters, 200);

        if (activeZoneStateRef.current?.id === zone.id) {
          const progress = Math.min(corridorLen, Math.max(0, tripDistanceMeters - activeZoneStateRef.current.enteredDistMeters));
          const zoneElapsed = Math.max(0.5, elapsedTripSec - activeZoneStateRef.current.enteredAtTripSec);
          if (dEnd < 90 || progress >= corridorLen) {
            if (!completedZoneIdsRef.current.has(zone.id)) {
              completedZoneIdsRef.current.add(zone.id);
              passedDelta += 1;
              if (activeZoneStateRef.current.lastAvgKmh <= zone.speedLimitKmh + settings.cameraToleranceKmh) {
                clearedDelta += 1;
              } else {
                tripViolationsRef.current += 1;
              }
            }
            activeZoneStateRef.current = null;
          } else {
            const sec = evaluateSectionZone(
              zone,
              progress,
              zoneElapsed,
              speedKmh,
              settings.cameraToleranceKmh,
              'inside',
            );
            activeZoneStateRef.current.lastAvgKmh = sec.sectionAvgSpeedKmh;
            bestSection = sec;
          }
        } else if (dStart < 75 && !completedZoneIdsRef.current.has(zone.id)) {
          activeZoneStateRef.current = {
            id: zone.id,
            enteredAtTripSec: elapsedTripSec,
            enteredDistMeters: tripDistanceMeters,
            entryTimeMs: Date.now(),
            lastAvgKmh: speedKmh,
          };
          bestSection = evaluateSectionZone(
            zone,
            0,
            0.5,
            speedKmh,
            settings.cameraToleranceKmh,
            'inside',
          );
        } else if (!bestSection && dStart < 800 && !completedZoneIdsRef.current.has(zone.id)) {
          bestSection = evaluateSectionZone(
            zone,
            0,
            0,
            speedKmh,
            settings.cameraToleranceKmh,
            'approaching',
            dStart,
          );
        }
      }

      setActiveSection(bestSection);
      return { bestSection, passedDelta, clearedDelta };
    },
    [allCameraZones, settings.cameraToleranceKmh],
  );

  // Simulation tick loop (250ms interval)
  useEffect(() => {
    if (mode !== 'simulation' || !simPlaying || decodedPath.length < 2) return;
    const DT = 0.25;
    const id = window.setInterval(() => {
      const prevSpeed = speedRef.current;
      const target = targetSpeedRef.current;
      const diff = target - prevSpeed;
      const maxStepKmh = diff > 0 ? 12 * DT : 24 * DT;
      const nextSpeed = Math.max(
        0,
        prevSpeed + Math.sign(diff) * Math.min(Math.abs(diff), maxStepKmh),
      );
      const accelMps2 = (nextSpeed - prevSpeed) / 3.6 / DT;
      speedRef.current = nextSpeed;

      const stepMeters = (nextSpeed / 3.6) * DT;
      const nextDist = Math.min(totalRouteMeters, simProgressRef.current + stepMeters);
      simProgressRef.current = nextDist;
      setSimProgressMeters(nextDist);
      tripClockRef.current += DT;

      const interp = interpolateAlongPolyline(decodedPath, cumDist, nextDist);
      const { bestSection, passedDelta, clearedDelta } = evaluateCorridors(
        interp.point,
        nextSpeed,
        nextDist,
        nextDist,
        tripClockRef.current,
        true,
      );

      const harshNow =
        (accelMps2 < -3.5 || accelMps2 > 3.2) && Date.now() - lastHarshAtRef.current > 2500;
      if (harshNow) lastHarshAtRef.current = Date.now();

      const liveLimit =
        bestSection?.zone.speedLimitKmh ??
        liveRoadInfo?.speedLimitKmh ??
        settings.defaultSpeedLimitKmh;
      const liveEval = evaluateSlowyMood({
        currentSpeedKmh: nextSpeed,
        activeLimitKmh: liveLimit,
        sectionTelemetry: bestSection,
        approachingZone: bestSection?.phase === 'approaching' ? bestSection.zone : null,
        recentAccelMps2: accelMps2,
        isDriving: true,
        toleranceKmh: settings.cameraToleranceKmh,
      });

      setTelemetry((prev) => {
        const dur = prev.durationSeconds + DT;
        const greenSec = prev.greenSec + (liveEval.mood === 'green' ? DT : 0);
        const yellowSec = prev.yellowSec + (liveEval.mood === 'yellow' ? DT : 0);
        const redSec = prev.redSec + (liveEval.mood === 'red' ? DT : 0);
        const harshEventsCount = prev.harshEventsCount + (harshNow ? 1 : 0);
        const cameraZonesPassed = prev.cameraZonesPassed + passedDelta;
        const cameraZonesClearedSafely = prev.cameraZonesClearedSafely + clearedDelta;

        return {
          isDriving: nextDist < totalRouteMeters,
          currentSpeedKmh: nextSpeed,
          recentAccelMps2: accelMps2,
          headingDeg: interp.headingDeg,
          position: interp.point,
          distanceMeters: nextDist,
          durationSeconds: dur,
          tripAvgSpeedKmh: dur > 0 ? (nextDist / dur) * 3.6 : 0,
          maxSpeedKmh: Math.max(prev.maxSpeedKmh, nextSpeed),
          greenSec,
          yellowSec,
          redSec,
          harshEventsCount,
          cameraZonesPassed,
          cameraZonesClearedSafely,
          behaviorScore: computeBehaviorScore({
            greenSec,
            yellowSec,
            redSec,
            harshEvents: harshEventsCount,
            zonesClearedSafely: cameraZonesClearedSafely,
            zonesViolated: tripViolationsRef.current,
          }),
          dominantState: getDominantMood(greenSec, yellowSec, redSec),
        };
      });

      if (nextDist >= totalRouteMeters) {
        setSimPlaying(false);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [
    mode,
    simPlaying,
    decodedPath,
    cumDist,
    totalRouteMeters,
    evaluateCorridors,
    liveRoadInfo?.speedLimitKmh,
    settings.defaultSpeedLimitKmh,
    settings.cameraToleranceKmh,
  ]);

  // Real GPS geolocation watchPosition (only after explicit consent)
  useEffect(() => {
    if (!gpsActive || !gpsConsentGranted) return;
    if (!('geolocation' in navigator)) {
      setGpsError('Geolocation is not supported in this browser.');
      setGpsActive(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        const point: LatLng = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setCurrentGpsPosition(point);
        void fetchIsraelCamerasAt(point);
        void fetchRoadLimitAt(point);

        const ts = pos.timestamp || Date.now();
        const prevSample = lastGpsSampleRef.current;

        let stepDist = 0;
        let dt = 1;
        let speedKmh =
          pos.coords.speed !== null && Number.isFinite(pos.coords.speed)
            ? Math.max(0, pos.coords.speed * 3.6)
            : 0;

        if (prevSample) {
          stepDist = haversineMeters(prevSample.pos, point);
          dt = Math.max(0.5, (ts - prevSample.ts) / 1000);
          if (pos.coords.speed === null && stepDist > 1) {
            speedKmh = (stepDist / dt) * 3.6;
          }
        }
        const accelMps2 = prevSample ? (speedKmh - prevSample.speedKmh) / 3.6 / dt : 0;
        lastGpsSampleRef.current = { pos: point, ts, speedKmh };
        tripClockRef.current += prevSample ? dt : 0;

        const along =
          decodedPath.length >= 2
            ? projectPointOntoPolyline(point, decodedPath, cumDist).distanceAlongMeters
            : 0;

        setTelemetry((prev) => {
          const nextTotalDist = prev.distanceMeters + (stepDist < 500 ? stepDist : 0);
          const { bestSection, passedDelta, clearedDelta } = evaluateCorridors(
            point,
            speedKmh,
            along,
            nextTotalDist,
            tripClockRef.current,
            false,
          );
          const harshNow =
            (accelMps2 < -3.5 || accelMps2 > 3.2) && Date.now() - lastHarshAtRef.current > 2500;
          if (harshNow) lastHarshAtRef.current = Date.now();

          const liveLimit =
            bestSection?.zone.speedLimitKmh ??
            liveRoadInfo?.speedLimitKmh ??
            settings.defaultSpeedLimitKmh;
          const liveEval = evaluateSlowyMood({
            currentSpeedKmh: speedKmh,
            activeLimitKmh: liveLimit,
            sectionTelemetry: bestSection,
            approachingZone: bestSection?.phase === 'approaching' ? bestSection.zone : null,
            recentAccelMps2: accelMps2,
            isDriving: speedKmh >= 5,
            toleranceKmh: settings.cameraToleranceKmh,
          });

          const dur = prev.durationSeconds + (prevSample ? dt : 0);
          const greenSec = prev.greenSec + (liveEval.mood === 'green' ? dt : 0);
          const yellowSec = prev.yellowSec + (liveEval.mood === 'yellow' ? dt : 0);
          const redSec = prev.redSec + (liveEval.mood === 'red' ? dt : 0);
          const harshEventsCount = prev.harshEventsCount + (harshNow ? 1 : 0);
          const cameraZonesPassed = prev.cameraZonesPassed + passedDelta;
          const cameraZonesClearedSafely = prev.cameraZonesClearedSafely + clearedDelta;

          return {
            isDriving: speedKmh >= 5,
            currentSpeedKmh: speedKmh,
            recentAccelMps2: accelMps2,
            headingDeg: Number.isFinite(pos.coords.heading) ? Number(pos.coords.heading) : prev.headingDeg,
            position: point,
            distanceMeters: nextTotalDist,
            durationSeconds: dur,
            tripAvgSpeedKmh: dur > 0 ? (nextTotalDist / dur) * 3.6 : 0,
            maxSpeedKmh: Math.max(prev.maxSpeedKmh, speedKmh),
            greenSec,
            yellowSec,
            redSec,
            harshEventsCount,
            cameraZonesPassed,
            cameraZonesClearedSafely,
            behaviorScore: computeBehaviorScore({
              greenSec,
              yellowSec,
              redSec,
              harshEvents: harshEventsCount,
              zonesClearedSafely: cameraZonesClearedSafely,
              zonesViolated: tripViolationsRef.current,
            }),
            dominantState: getDominantMood(greenSec, yellowSec, redSec),
          };
        });
      },
      (err) => {
        setGpsError(err.message || 'Location permission denied.');
        setGpsActive(false);
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 },
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [
    gpsActive,
    gpsConsentGranted,
    decodedPath,
    cumDist,
    evaluateCorridors,
    fetchIsraelCamerasAt,
    fetchRoadLimitAt,
    liveRoadInfo?.speedLimitKmh,
    settings.defaultSpeedLimitKmh,
    settings.cameraToleranceKmh,
  ]);

  const handleRequestGps = () => {
    setGpsConsentGranted(true);
    setGpsError(null);
    setGpsActive(true);
    setMode('gps');
  };

  const handleStopGps = () => {
    setGpsActive(false);
  };

  const handleRevokeGpsConsent = () => {
    setGpsActive(false);
    setGpsConsentGranted(false);
    lastGpsSampleRef.current = null;
  };

  const handleResetSim = () => {
    setSimPlaying(false);
    simProgressRef.current = 0;
    setSimProgressMeters(0);
    speedRef.current = 0;
    activeZoneStateRef.current = null;
    completedZoneIdsRef.current = new Set();
    warnedLiveCamIdsRef.current = new Set();
    tripViolationsRef.current = 0;
    tripClockRef.current = 0;
    setActiveSection(null);
    setTelemetry(createInitialTelemetry(decodedPath[0] ?? DEFAULT_CENTER));
    setFollowVehicle(true);
  };

  const handleHarshBrakePulse = () => {
    const nextSpeed = Math.max(0, speedRef.current - 35);
    speedRef.current = nextSpeed;
    setSimTargetSpeedKmh(Math.round(nextSpeed));
    setTelemetry((prev) => {
      const harshEventsCount = prev.harshEventsCount + 1;
      return {
        ...prev,
        currentSpeedKmh: nextSpeed,
        recentAccelMps2: -5.2,
        harshEventsCount,
        behaviorScore: computeBehaviorScore({
          greenSec: prev.greenSec,
          yellowSec: prev.yellowSec,
          redSec: prev.redSec + 1,
          harshEvents: harshEventsCount,
          zonesClearedSafely: prev.cameraZonesClearedSafely,
          zonesViolated: tripViolationsRef.current,
        }),
      };
    });
  };

  const handleQuickAsk = (id: QuickAskId) => {
    const reply = answerQuickAsk(id, {
      evaluation,
      telemetry,
      section: activeSection,
      units: settings.units,
      activeLimitKmh,
    });
    const labels: Record<QuickAskId, string> = {
      why_color: `Why are you ${evaluation.mood}?`,
      beat_camera: 'How do I stay safe in this avg-speed zone?',
      stats: 'Show my driving stats',
      how_works: 'How do avg-speed cameras work?',
    };
    setMessages((prev) => [
      ...prev.slice(-16),
      {
        id: `u-${Date.now()}`,
        role: 'user',
        mood: evaluation.mood,
        text: labels[id],
        timestamp: Date.now(),
      },
      {
        id: `s-${Date.now() + 1}`,
        role: 'slowy',
        mood: evaluation.mood,
        text: reply,
        timestamp: Date.now() + 1,
      },
    ]);
    speakSlowy(reply, voiceEnabledLocal, true);
  };

  const handleSaveTrip = async () => {
    setSavingTrip(true);
    try {
      const ok = await store.saveTrip({
        originLabel: route?.originLabel || 'Current Area',
        destinationLabel: route?.destinationLabel || 'Open Drive',
        distanceMeters: telemetry.distanceMeters,
        durationSeconds: telemetry.durationSeconds,
        avgSpeedKmh: telemetry.tripAvgSpeedKmh,
        maxSpeedKmh: telemetry.maxSpeedKmh,
        behaviorScore: telemetry.behaviorScore,
        dominantState: telemetry.dominantState,
        cameraZonesPassed: telemetry.cameraZonesPassed,
        cameraZonesClearedSafely: telemetry.cameraZonesClearedSafely,
        harshEventsCount: telemetry.harshEventsCount,
        mode,
      });
      if (ok) {
        setTripsOpen(true);
      }
    } finally {
      setSavingTrip(false);
    }
  };

  const handleCycleMapTheme = () => {
    setMapTheme((prev) => (prev === 'dark' ? 'satellite' : prev === 'satellite' ? 'light' : 'dark'));
  };

  const activeStep = useMemo(() => {
    if (!route?.steps.length) return null;
    let accum = 0;
    for (const s of route.steps) {
      accum += s.distanceMeters;
      if (simProgressMeters <= accum) return s;
    }
    return route.steps[route.steps.length - 1];
  }, [route, simProgressMeters]);

  const remainingRouteMeters =
    mode === 'simulation' && totalRouteMeters > 0
      ? Math.max(0, totalRouteMeters - simProgressMeters)
      : route?.distanceMeters ?? 0;

  const standaloneUrl = getStandaloneUrl();

  return (
    <main className="slowy-app">
      <h1 className="sr-only">Slowy — AI Driving Companion, Live Traffic, and Israel Speed Camera Guardian</h1>

      <SlowyMap
        center={DEFAULT_CENTER}
        vehiclePosition={telemetry.position}
        headingDeg={telemetry.headingDeg}
        mood={evaluation.mood}
        route={route}
        cameraZones={allCameraZones}
        liveCameras={liveCameras}
        showTraffic={showTraffic}
        onToggleTraffic={() => setShowTraffic((v) => !v)}
        showLiveCameras={showLiveCameras}
        onToggleLiveCameras={() => setShowLiveCameras((v) => !v)}
        mapTheme={mapTheme}
        onCycleMapTheme={handleCycleMapTheme}
        voiceEnabled={voiceEnabledLocal}
        onToggleVoice={() => setVoiceEnabledLocal((v) => !v)}
        onRecenter={() => setFollowVehicle(true)}
        activeSection={activeSection}
        followVehicle={followVehicle}
        onUserPan={() => setFollowVehicle(false)}
        onDecodedPath={handleDecodedPath}
        pickMode={pickMode}
        pickedStart={pickedStart}
        pickedEnd={pickedEnd}
        onPickPoint={handlePickPoint}
        onStartCorridorFromCamera={handleStartCorridorFromCamera}
        currentUserId={store.user?.uid ?? null}
        units={settings.units}
        onConfirmZone={store.toggleConfirmZone}
        onDeleteZone={store.deleteCameraZone}
        onViewportCenterChange={setViewportCenter}
        camerasLoading={camerasLoading}
      />

      <SearchNavPanel
        mode={mode}
        onModeChange={(next) => {
          setMode(next);
          if (next === 'gps') setSimPlaying(false);
          if (next === 'simulation') setGpsActive(false);
        }}
        route={route}
        onRouteComputed={setRoute}
        activeStep={activeStep}
        remainingRouteMeters={remainingRouteMeters}
        viewportCenter={viewportCenter}
        units={settings.units}
        gpsConsentGranted={gpsConsentGranted}
        onRequestGps={handleRequestGps}
        gpsError={gpsError}
        currentGpsPosition={currentGpsPosition}
        searchOpen={searchOpen}
        onSetSearchOpen={setSearchOpen}
        onOpenTrips={() => setTripsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {activeSection && <AvgCameraHud telemetry={activeSection} units={settings.units} />}

      {store.storeError && (
        <div className="toast-error" role="alert">
          <span>{store.storeError}</span>
          <button type="button" onClick={store.clearStoreError}>Dismiss</button>
        </div>
      )}

      <CockpitHud
        mode={mode}
        onModeChange={(next) => {
          setMode(next);
          if (next === 'gps') setSimPlaying(false);
          if (next === 'simulation') setGpsActive(false);
        }}
        route={route}
        remainingRouteMeters={remainingRouteMeters}
        telemetry={telemetry}
        evaluation={evaluation}
        activeLimitKmh={activeLimitKmh}
        limitSourceLabel={limitSourceLabel}
        liveRoadInfo={liveRoadInfo}
        upcomingCamera={upcomingCamera}
        units={settings.units}
        inCameraZone={activeSection?.phase === 'inside'}
        sheetExpanded={sheetExpanded}
        onToggleSheet={() => setSheetExpanded((v) => !v)}
        simPlaying={simPlaying}
        onToggleSimPlay={() => setSimPlaying((v) => !v)}
        onResetSim={handleResetSim}
        simTargetSpeedKmh={simTargetSpeedKmh}
        onSimSpeedChange={setSimTargetSpeedKmh}
        onHarshBrakePulse={handleHarshBrakePulse}
        includeTrainingCorridor={includeTrainingCorridor}
        onToggleTrainingCorridor={setIncludeTrainingCorridor}
        gpsActive={gpsActive}
        onRequestGps={handleRequestGps}
        onStopGps={handleStopGps}
        chatOpen={chatOpen}
        onToggleChat={() => setChatOpen((v) => !v)}
        messages={messages}
        onQuickAsk={handleQuickAsk}
        onOpenReport={() => {
          setReportPrefill(null);
          setReportOpen(true);
        }}
        onOpenTrips={() => setTripsOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onSaveTrip={handleSaveTrip}
        savingTrip={savingTrip}
      />

      <ReportModal
        open={reportOpen}
        onClose={() => {
          setReportOpen(false);
          setReportPrefill(null);
        }}
        defaultPoint={telemetry.position}
        prefillStart={reportPrefill}
        pickMode={pickMode}
        onSetPickMode={setPickMode}
        pickedStart={pickedStart}
        pickedEnd={pickedEnd}
        onClearPicked={() => {
          setPickedStart(null);
          setPickedEnd(null);
          setReportPrefill(null);
        }}
        onSubmit={store.reportCameraZone}
        authError={store.authError}
        showOpenInBrowser={store.showOpenInBrowser}
        standaloneUrl={standaloneUrl}
      />

      <TripsDrawer
        open={tripsOpen}
        onClose={() => setTripsOpen(false)}
        user={store.user}
        trips={store.trips}
        units={settings.units}
        onSignIn={store.signIn}
        onSignOut={store.signOut}
        onDeleteTrip={store.deleteTrip}
        authError={store.authError}
        showOpenInBrowser={store.showOpenInBrowser}
        standaloneUrl={standaloneUrl}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onSave={store.saveSettings}
        gpsConsentGranted={gpsConsentGranted}
        onRevokeGpsConsent={handleRevokeGpsConsent}
        authError={store.authError}
        showOpenInBrowser={store.showOpenInBrowser}
        standaloneUrl={standaloneUrl}
      />
    </main>
  );
}
