export type SlowyMood = 'yellow' | 'green' | 'red';
export type DriveMode = 'gps' | 'simulation';
export type SpeedUnits = 'kmh' | 'mph';
export type ZoneKind = 'avg_camera' | 'fixed_camera' | 'hazard' | 'police';
export type TrafficSpeedCategory = 'NORMAL' | 'SLOW' | 'TRAFFIC_JAM';
export type MapTheme = 'dark' | 'satellite' | 'light';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface SpeedReadingInterval {
  startPolylinePointIndex: number;
  endPolylinePointIndex: number;
  speed: TrafficSpeedCategory;
}

export interface LiveIsraelCamera {
  id: string;
  lat: number;
  lng: number;
  cameraSubtype: 'avg_camera' | 'red_light_speed' | 'fixed_camera';
  speedLimitKmh: number | null;
  direction: string | null;
  title: string;
  source: string;
}

export interface LiveRoadInfo {
  roadName: string;
  roadNameHe: string | null;
  roadRef: string | null;
  highwayClass: string;
  speedLimitKmh: number;
  isPostedMaxspeed: boolean;
  fetchedAt: number;
}

export interface UpcomingFixedCamera {
  camera: LiveIsraelCamera;
  distanceMeters: number;
  effectiveLimitKmh: number;
}

export interface CameraZone {
  id: string;
  ownerId: string;
  reporterName: string;
  kind: ZoneKind;
  title: string;
  speedLimitKmh: number;
  corridorLengthMeters: number;
  startLat: number;
  startLng: number;
  endLat: number;
  endLng: number;
  isPublic: boolean;
  confirmCount: number;
  confirmedBy: string[];
  createdAt?: number;
  isSimulated?: boolean;
  polylinePath?: LatLng[];
  startDistanceOnRoute?: number;
  endDistanceOnRoute?: number;
}

export interface RouteStep {
  instruction: string;
  maneuver?: string;
  distanceMeters: number;
  durationSeconds: number;
  startLocation?: LatLng;
  endLocation?: LatLng;
  endDistanceOnRoute?: number;
}

export interface ComputedRoute {
  originLabel: string;
  destinationLabel: string;
  origin: LatLng;
  destination: LatLng;
  distanceMeters: number;
  durationSeconds: number;
  staticDurationSeconds: number;
  trafficDelaySeconds: number;
  speedReadingIntervals: SpeedReadingInterval[];
  encodedPolyline: string;
  viewport?: {
    south: number;
    west: number;
    north: number;
    east: number;
  };
  steps: RouteStep[];
}

export interface ActiveSectionTelemetry {
  zone: CameraZone;
  phase: 'approaching' | 'inside';
  distanceToEntryMeters: number;
  progressMeters: number;
  remainingMeters: number;
  elapsedSeconds: number;
  minTotalSeconds: number;
  remainingMinSeconds: number;
  sectionAvgSpeedKmh: number;
  projectedExitAvgKmh: number;
  recommendedCruiseKmh: number;
  recoveryCritical: boolean;
  marginKmh: number;
  status: 'safe' | 'caution' | 'fine_risk';
}

export interface SlowyEvaluation {
  mood: SlowyMood;
  headline: string;
  subline: string;
  fineRisk: boolean;
}

export interface TripTelemetry {
  isDriving: boolean;
  currentSpeedKmh: number;
  recentAccelMps2: number;
  headingDeg: number;
  position: LatLng;
  distanceMeters: number;
  durationSeconds: number;
  tripAvgSpeedKmh: number;
  maxSpeedKmh: number;
  greenSec: number;
  yellowSec: number;
  redSec: number;
  harshEventsCount: number;
  cameraZonesPassed: number;
  cameraZonesClearedSafely: number;
  behaviorScore: number;
  dominantState: SlowyMood;
}

export interface TripRecord {
  id: string;
  ownerId: string;
  originLabel: string;
  destinationLabel: string;
  distanceMeters: number;
  durationSeconds: number;
  avgSpeedKmh: number;
  maxSpeedKmh: number;
  behaviorScore: number;
  dominantState: SlowyMood;
  cameraZonesPassed: number;
  cameraZonesClearedSafely: number;
  harshEventsCount: number;
  mode: DriveMode;
  createdAt: number;
}

export interface DriverSettings {
  uid: string;
  units: SpeedUnits;
  voiceEnabled: boolean;
  defaultSpeedLimitKmh: number;
  cameraToleranceKmh: number;
  updatedAt?: number;
}

export interface CoachMessage {
  id: string;
  role: 'slowy' | 'user';
  text: string;
  mood: SlowyMood;
  timestamp: number;
}

export interface PlaceSuggestion {
  placeId: string;
  text: string;
}

export interface SelectedPlace {
  placeId: string;
  name: string;
  address: string;
  location: LatLng;
}
