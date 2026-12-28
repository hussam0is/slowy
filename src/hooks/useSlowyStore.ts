import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
} from '../firebase';
import type {
  CameraZone,
  DriverSettings,
  TripRecord,
  ZoneKind,
} from '../types/slowy';

export const DEFAULT_SETTINGS: DriverSettings = {
  uid: '',
  units: 'kmh',
  voiceEnabled: true,
  defaultSpeedLimitKmh: 90,
  cameraToleranceKmh: 5,
};

function toMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: unknown }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return typeof val === 'number' ? val : 0;
}

export function useSlowyStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showOpenInBrowser, setShowOpenInBrowser] = useState(false);

  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [cameraZones, setCameraZones] = useState<CameraZone[]>([]);
  const [settings, setSettings] = useState<DriverSettings>(DEFAULT_SETTINGS);
  const [storeError, setStoreError] = useState<string | null>(null);

  useEffect(() => {
    let unsubTrips: Unsubscribe | null = null;
    let unsubPublicZones: Unsubscribe | null = null;
    let unsubOwnZones: Unsubscribe | null = null;
    let unsubSettings: Unsubscribe | null = null;

    let publicZoneMap = new Map<string, CameraZone>();
    let ownZoneMap = new Map<string, CameraZone>();

    const emitMergedZones = () => {
      const merged = new Map<string, CameraZone>();
      for (const [id, z] of publicZoneMap) merged.set(id, z);
      for (const [id, z] of ownZoneMap) merged.set(id, z);
      const list = Array.from(merged.values()).sort(
        (a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0),
      );
      setCameraZones(list);
    };

    const cleanupListeners = () => {
      unsubTrips?.();
      unsubPublicZones?.();
      unsubOwnZones?.();
      unsubSettings?.();
      unsubTrips = null;
      unsubPublicZones = null;
      unsubOwnZones = null;
      unsubSettings = null;
      publicZoneMap = new Map();
      ownZoneMap = new Map();
    };

    const unsubAuth = onAuthStateChanged(auth, (currentUser) => {
      cleanupListeners();
      setUser(currentUser);
      setAuthLoading(false);

      if (!currentUser) {
        setTrips([]);
        setCameraZones([]);
        setSettings(DEFAULT_SETTINGS);
        return;
      }

      const tripsQuery = query(
        collection(db, 'trips'),
        where('ownerId', '==', currentUser.uid),
      );
      unsubTrips = onSnapshot(
        tripsQuery,
        (snap) => {
          const rows: TripRecord[] = snap.docs
            .map((d) => {
              const data = d.data();
              return {
                id: d.id,
                ownerId: String(data.ownerId ?? ''),
                originLabel: String(data.originLabel ?? ''),
                destinationLabel: String(data.destinationLabel ?? ''),
                distanceMeters: Number(data.distanceMeters ?? 0),
                durationSeconds: Number(data.durationSeconds ?? 0),
                avgSpeedKmh: Number(data.avgSpeedKmh ?? 0),
                maxSpeedKmh: Number(data.maxSpeedKmh ?? 0),
                behaviorScore: Number(data.behaviorScore ?? 100),
                dominantState: (data.dominantState as TripRecord['dominantState']) || 'yellow',
                cameraZonesPassed: Number(data.cameraZonesPassed ?? 0),
                cameraZonesClearedSafely: Number(data.cameraZonesClearedSafely ?? 0),
                harshEventsCount: Number(data.harshEventsCount ?? 0),
                mode: (data.mode as TripRecord['mode']) || 'simulation',
                createdAt: toMillis(data.createdAt),
              };
            })
            .sort((a, b) => b.createdAt - a.createdAt);
          setTrips(rows);
        },
        (err) => {
          setStoreError('Unable to load saved trips.');
          handleFirestoreError(err, OperationType.LIST, 'trips');
        },
      );

      const parseZoneDoc = (id: string, data: Record<string, unknown>): CameraZone => ({
        id,
        ownerId: String(data.ownerId ?? ''),
        reporterName: String(data.reporterName ?? 'Driver'),
        kind: (data.kind as ZoneKind) || 'avg_camera',
        title: String(data.title ?? 'Camera Zone'),
        speedLimitKmh: Number(data.speedLimitKmh ?? 90),
        corridorLengthMeters: Number(data.corridorLengthMeters ?? 0),
        startLat: Number(data.startLat ?? 0),
        startLng: Number(data.startLng ?? 0),
        endLat: Number(data.endLat ?? 0),
        endLng: Number(data.endLng ?? 0),
        isPublic: Boolean(data.isPublic),
        confirmCount: Number(data.confirmCount ?? 0),
        confirmedBy: Array.isArray(data.confirmedBy)
          ? data.confirmedBy.map((x) => String(x))
          : [],
        createdAt: toMillis(data.createdAt),
      });

      const pubZonesQuery = query(
        collection(db, 'camera_zones'),
        where('isPublic', '==', true),
      );
      unsubPublicZones = onSnapshot(
        pubZonesQuery,
        (snap) => {
          publicZoneMap = new Map();
          for (const d of snap.docs) {
            publicZoneMap.set(d.id, parseZoneDoc(d.id, d.data()));
          }
          emitMergedZones();
        },
        (err) => {
          setStoreError('Unable to load community camera alerts.');
          handleFirestoreError(err, OperationType.LIST, 'camera_zones');
        },
      );

      const ownZonesQuery = query(
        collection(db, 'camera_zones'),
        where('ownerId', '==', currentUser.uid),
      );
      unsubOwnZones = onSnapshot(
        ownZonesQuery,
        (snap) => {
          ownZoneMap = new Map();
          for (const d of snap.docs) {
            ownZoneMap.set(d.id, parseZoneDoc(d.id, d.data()));
          }
          emitMergedZones();
        },
        (err) => {
          setStoreError('Unable to load your camera reports.');
          handleFirestoreError(err, OperationType.LIST, 'camera_zones');
        },
      );

      unsubSettings = onSnapshot(
        doc(db, 'driver_settings', currentUser.uid),
        (snap) => {
          if (!snap.exists()) {
            setSettings({ ...DEFAULT_SETTINGS, uid: currentUser.uid });
            return;
          }
          const data = snap.data();
          setSettings({
            uid: currentUser.uid,
            units: data.units === 'mph' ? 'mph' : 'kmh',
            voiceEnabled: Boolean(data.voiceEnabled),
            defaultSpeedLimitKmh: Number(data.defaultSpeedLimitKmh ?? 90),
            cameraToleranceKmh: Number(data.cameraToleranceKmh ?? 5),
            updatedAt: toMillis(data.updatedAt),
          });
        },
        (err) => {
          setStoreError('Unable to load driver preferences.');
          handleFirestoreError(
            err,
            OperationType.GET,
            `driver_settings/${currentUser.uid}`,
          );
        },
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const ensureSignedIn = useCallback(async (): Promise<User | null> => {
    setAuthError(null);
    setShowOpenInBrowser(false);
    if (auth.currentUser) return auth.currentUser;
    const res = await signInWithGoogle();
    if (!res.user) {
      if (res.error) setAuthError(res.error);
      if (res.showOpenInBrowser) setShowOpenInBrowser(true);
      return null;
    }
    return res.user;
  }, []);

  const signIn = useCallback(async () => {
    await ensureSignedIn();
  }, [ensureSignedIn]);

  const signOut = useCallback(async () => {
    setAuthError(null);
    setShowOpenInBrowser(false);
    await signOutUser();
  }, []);

  const saveTrip = useCallback(
    async (trip: Omit<TripRecord, 'id' | 'ownerId' | 'createdAt'>): Promise<boolean> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return false;
      const maxSpeedKmh = Math.min(400, Math.max(0, Number(trip.maxSpeedKmh.toFixed(1))));
      const avgSpeedKmh = Math.min(
        maxSpeedKmh,
        Math.min(350, Math.max(0, Number(trip.avgSpeedKmh.toFixed(1)))),
      );
      const cameraZonesPassed = Math.min(500, Math.max(0, Math.round(trip.cameraZonesPassed)));
      const cameraZonesClearedSafely = Math.min(
        cameraZonesPassed,
        Math.min(500, Math.max(0, Math.round(trip.cameraZonesClearedSafely))),
      );
      const payload = {
        ownerId: u.uid,
        originLabel: trip.originLabel.trim().slice(0, 200) || 'Start',
        destinationLabel: trip.destinationLabel.trim().slice(0, 200) || 'Destination',
        distanceMeters: Math.min(5000000, Math.max(0, Math.round(trip.distanceMeters))),
        durationSeconds: Math.min(604800, Math.max(0, Math.round(trip.durationSeconds))),
        avgSpeedKmh,
        maxSpeedKmh,
        behaviorScore: Math.min(100, Math.max(0, Math.round(trip.behaviorScore))),
        dominantState: trip.dominantState,
        cameraZonesPassed,
        cameraZonesClearedSafely,
        harshEventsCount: Math.min(1000, Math.max(0, Math.round(trip.harshEventsCount))),
        mode: trip.mode,
        createdAt: serverTimestamp(),
      };
      try {
        await addDoc(collection(db, 'trips'), payload);
        return true;
      } catch (err) {
        setStoreError('Could not save trip. Please check your connection and try again.');
        handleFirestoreError(err, OperationType.CREATE, 'trips');
      }
    },
    [ensureSignedIn],
  );

  const deleteTrip = useCallback(
    async (tripId: string): Promise<void> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return;
      try {
        await deleteDoc(doc(db, 'trips', tripId));
      } catch (err) {
        setStoreError('Could not delete trip.');
        handleFirestoreError(err, OperationType.DELETE, `trips/${tripId}`);
      }
    },
    [ensureSignedIn],
  );

  const reportCameraZone = useCallback(
    async (input: {
      kind: ZoneKind;
      title: string;
      speedLimitKmh: number;
      corridorLengthMeters: number;
      startLat: number;
      startLng: number;
      endLat: number;
      endLng: number;
      isPublic: boolean;
    }): Promise<boolean> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return false;
      const corridorLengthMeters =
        input.kind === 'avg_camera'
          ? Math.min(50000, Math.max(100, Math.round(input.corridorLengthMeters)))
          : 0;
      const payload = {
        ownerId: u.uid,
        reporterName: 'Slowy Driver',
        kind: input.kind,
        title: input.title.trim().slice(0, 120) || 'Reported Alert',
        speedLimitKmh: Math.min(200, Math.max(10, Math.round(input.speedLimitKmh))),
        corridorLengthMeters,
        startLat: Math.min(90, Math.max(-90, Number(input.startLat.toFixed(6)))),
        startLng: Math.min(180, Math.max(-180, Number(input.startLng.toFixed(6)))),
        endLat: Math.min(90, Math.max(-90, Number(input.endLat.toFixed(6)))),
        endLng: Math.min(180, Math.max(-180, Number(input.endLng.toFixed(6)))),
        isPublic: Boolean(input.isPublic),
        confirmCount: 0,
        confirmedBy: [],
        createdAt: serverTimestamp(),
      };
      try {
        await addDoc(collection(db, 'camera_zones'), payload);
        return true;
      } catch (err) {
        setStoreError('Could not save road alert.');
        handleFirestoreError(err, OperationType.CREATE, 'camera_zones');
      }
    },
    [ensureSignedIn],
  );

  const toggleConfirmZone = useCallback(
    async (zoneId: string): Promise<void> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return;
      const ref = doc(db, 'camera_zones', zoneId);
      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const data = snap.data();
          if (data.ownerId === u.uid || !data.isPublic) return;
          const existingList = Array.isArray(data.confirmedBy)
            ? data.confirmedBy.map((x: unknown) => String(x))
            : [];
          const hasConfirmed = existingList.includes(u.uid);
          const nextList = hasConfirmed
            ? existingList.filter((id: string) => id !== u.uid)
            : [...existingList, u.uid];
          if (nextList.length > 200) return;
          const nextCount = hasConfirmed
            ? Math.max(0, Number(data.confirmCount ?? 0) - 1)
            : Number(data.confirmCount ?? 0) + 1;
          tx.update(ref, {
            confirmedBy: nextList,
            confirmCount: nextCount,
          });
        });
      } catch (err) {
        setStoreError('Could not update confirmation.');
        handleFirestoreError(err, OperationType.UPDATE, `camera_zones/${zoneId}`);
      }
    },
    [ensureSignedIn],
  );

  const deleteCameraZone = useCallback(
    async (zoneId: string): Promise<void> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return;
      try {
        await deleteDoc(doc(db, 'camera_zones', zoneId));
      } catch (err) {
        setStoreError('Could not delete camera alert.');
        handleFirestoreError(err, OperationType.DELETE, `camera_zones/${zoneId}`);
      }
    },
    [ensureSignedIn],
  );

  const saveSettings = useCallback(
    async (
      next: Omit<DriverSettings, 'uid' | 'updatedAt'>,
    ): Promise<boolean> => {
      setStoreError(null);
      const u = await ensureSignedIn();
      if (!u) return false;
      const payload = {
        uid: u.uid,
        units: next.units === 'mph' ? 'mph' : 'kmh',
        voiceEnabled: Boolean(next.voiceEnabled),
        defaultSpeedLimitKmh: Math.min(
          160,
          Math.max(20, Math.round(next.defaultSpeedLimitKmh)),
        ),
        cameraToleranceKmh: Math.min(
          15,
          Math.max(0, Math.round(next.cameraToleranceKmh)),
        ),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(doc(db, 'driver_settings', u.uid), payload);
        return true;
      } catch (err) {
        setStoreError('Could not save preferences.');
        handleFirestoreError(err, OperationType.WRITE, `driver_settings/${u.uid}`);
      }
    },
    [ensureSignedIn],
  );

  return {
    user,
    authLoading,
    authError,
    showOpenInBrowser,
    storeError,
    clearStoreError: () => setStoreError(null),
    trips,
    cameraZones,
    settings,
    signIn,
    signOut,
    saveTrip,
    deleteTrip,
    reportCameraZone,
    toggleConfirmZone,
    deleteCameraZone,
    saveSettings,
  };
}
