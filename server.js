import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile?.(path.join(__dirname, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

const app = express();
app.use(express.json({ limit: '16kb' }));

const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;
const OVERPASS_MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const CAMERA_CACHE_TTL_MS = 15 * 60 * 1000;
const ROAD_CACHE_TTL_MS = 20 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

const cameraCache = new Map();
const roadCache = new Map();

function getCache(map, key, ttlMs) {
  const entry = map.get(key);
  if (!entry) return { hit: false, value: null, stale: null };
  if (Date.now() - entry.at <= ttlMs) {
    // Refresh recency for LRU eviction
    map.delete(key);
    map.set(key, entry);
    return { hit: true, value: entry.value, stale: entry.value };
  }
  return { hit: false, value: null, stale: entry.value };
}

function setCache(map, key, value) {
  if (map.has(key)) map.delete(key);
  map.set(key, { at: Date.now(), value });
  while (map.size > MAX_CACHE_ENTRIES) {
    const oldest = map.keys().next().value;
    map.delete(oldest);
  }
}

async function fetchOverpass(query) {
  let lastErr = null;
  for (const url of OVERPASS_MIRRORS) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'SlowyApp/1.0',
        },
        body: new URLSearchParams({ data: query }).toString(),
        signal: AbortSignal.timeout(8500),
      });
      if (!resp.ok) {
        lastErr = new Error(`Overpass HTTP ${resp.status}`);
        continue;
      }
      const data = await resp.json();
      if (data && Array.isArray(data.elements)) {
        return data.elements;
      }
      lastErr = new Error('Invalid Overpass payload');
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('All Overpass mirrors unavailable');
}

function parseOsmMaxspeed(tags) {
  const raw = typeof tags?.maxspeed === 'string' ? tags.maxspeed.trim() : '';
  if (!raw) return null;
  const upper = raw.toUpperCase();
  if (upper === 'IL:URBAN') return 50;
  if (upper === 'IL:RURAL') return 80;
  if (upper === 'IL:MOTORWAY') return 110;
  const m = raw.match(/^(\d{2,3})(?:\s*(?:km\/h|kph|kmh))?$/i);
  if (m) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && n >= 10 && n <= 200) return n;
  }
  return null;
}

function inferIsraelLimit(tags) {
  const hw = String(tags?.highway || '');
  if (hw === 'motorway') return 110;
  if (hw === 'trunk') return 90;
  if (hw === 'motorway_link' || hw === 'trunk_link') return 70;
  if (hw === 'primary' || hw === 'secondary') {
    const urbanHint =
      tags?.lit === 'yes' || (typeof tags?.sidewalk === 'string' && tags.sidewalk !== 'no');
    return urbanHint ? 50 : 80;
  }
  if (hw === 'living_street') return 30;
  return 50;
}

const HIGHWAY_RANK = {
  motorway: 1,
  trunk: 2,
  primary: 3,
  secondary: 4,
  tertiary: 5,
  motorway_link: 6,
  trunk_link: 7,
  primary_link: 8,
  unclassified: 9,
  residential: 10,
  living_street: 11,
};

function approxDistMeters(lat1, lng1, lat2, lng2) {
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180));
  return Math.hypot(dLat, dLng);
}

const toLatLng = (coord) => {
  if (!coord || typeof coord !== 'object') return null;
  const latitude = Number(coord.latitude ?? coord.lat);
  const longitude = Number(coord.longitude ?? coord.lng);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  ) {
    return null;
  }
  return { latitude, longitude };
};

const toWaypoint = (w) => {
  if (typeof w === 'string' && w.trim().length > 0 && w.trim().length <= 300) {
    return { address: w.trim() };
  }
  if (!w || typeof w !== 'object') return null;
  const placeId = typeof w.placeId === 'string' ? w.placeId.replace(/^places\//, '') : '';
  if (PLACE_ID_RE.test(placeId)) {
    return { placeId };
  }
  const latLng = toLatLng(w);
  return latLng ? { location: { latLng } } : null;
};

async function forwardMaps(res, { url, fieldMask, body }) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Missing GOOGLE_MAPS_API_KEY on server.' });
  }
  try {
    const headers = {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-Maps-Solution-ID': 'gmp_git_agentskills_v1',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
    };
    const resp = await fetch(url, {
      method: body ? 'POST' : 'GET',
      headers,
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      const msg =
        data?.error?.message ||
        data?.error_message ||
        `Maps API request failed (${resp.status}).`;
      return res.status(resp.status).json({ error: msg });
    }
    return res.status(200).json(data);
  } catch {
    return res.status(502).json({ error: 'Failed to reach Google Maps API.' });
  }
}

app.get('/api/health', (_req, res) => {
  res.status(200).json({ ok: true });
});

app.get('/api/israel/cameras', async (req, res) => {
  const lat = Number(req.query?.lat);
  const lng = Number(req.query?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const rawSpan = Number(req.query?.span);
  const span = Number.isFinite(rawSpan) ? Math.min(0.22, Math.max(0.06, rawSpan)) : 0.18;

  const qLat = Math.round(lat / 0.08) * 0.08;
  const qLng = Math.round(lng / 0.08) * 0.08;
  const cacheKey = `${qLat.toFixed(2)},${qLng.toFixed(2)},${span.toFixed(2)}`;
  const cached = getCache(cameraCache, cacheKey, CAMERA_CACHE_TTL_MS);
  if (cached.hit) {
    return res.status(200).json({
      cameras: cached.value,
      cached: true,
      source: 'OpenStreetMap',
      fetchedAt: Date.now(),
    });
  }

  const south = Math.max(-90, qLat - span / 2);
  const north = Math.min(90, qLat + span / 2);
  const west = Math.max(-180, qLng - span / 2);
  const east = Math.min(180, qLng + span / 2);
  const ql = `[out:json][timeout:8];node["highway"="speed_camera"](${south.toFixed(4)},${west.toFixed(4)},${north.toFixed(4)},${east.toFixed(4)});out body;`;

  try {
    const elements = await fetchOverpass(ql);
    const cameras = elements
      .filter((el) => el.type === 'node' && Number.isFinite(el.lat) && Number.isFinite(el.lon))
      .map((el) => {
        const tags = el.tags || {};
        const cameraSubtype =
          tags.enforcement === 'average_speed' || tags['camera:type'] === 'average_speed'
            ? 'avg_camera'
            : tags.enforcement === 'traffic_signals'
              ? 'red_light_speed'
              : 'fixed_camera';
        const speedLimitKmh = parseOsmMaxspeed(tags);
        const title =
          tags['name:en'] ||
          tags.name ||
          tags.ref ||
          (cameraSubtype === 'red_light_speed'
            ? 'A3 Red-Light & Speed Camera'
            : cameraSubtype === 'avg_camera'
              ? 'Avg-Speed Camera'
              : 'Israel Speed Camera');
        return {
          id: `osm-${el.id}`,
          lat: el.lat,
          lng: el.lon,
          cameraSubtype,
          speedLimitKmh,
          direction: typeof tags.direction === 'string' ? tags.direction : null,
          title,
          source: 'OpenStreetMap',
        };
      });
    setCache(cameraCache, cacheKey, cameras);
    return res.status(200).json({
      cameras,
      cached: false,
      source: 'OpenStreetMap',
      fetchedAt: Date.now(),
    });
  } catch {
    return res.status(200).json({
      cameras: cached.stale || [],
      cached: Boolean(cached.stale),
      degraded: true,
      error: 'Camera feed temporarily busy',
      source: 'OpenStreetMap',
      fetchedAt: Date.now(),
    });
  }
});

app.get('/api/israel/road-limit', async (req, res) => {
  const lat = Number(req.query?.lat);
  const lng = Number(req.query?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const cached = getCache(roadCache, cacheKey, ROAD_CACHE_TTL_MS);
  if (cached.hit) {
    return res.status(200).json({ ...cached.value, cached: true });
  }

  const ql = `[out:json][timeout:7];way(around:45,${lat.toFixed(5)},${lng.toFixed(5)})["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|living_street|motorway_link|trunk_link|primary_link)$"];out tags center 10;`;

  try {
    const elements = await fetchOverpass(ql);
    const ways = elements.filter((el) => el.type === 'way' && el.tags);
    if (ways.length === 0) {
      const empty = { found: false, source: 'OpenStreetMap' };
      setCache(roadCache, cacheKey, empty);
      return res.status(200).json({ ...empty, cached: false });
    }

    ways.sort((a, b) => {
      const dA = a.center ? approxDistMeters(lat, lng, a.center.lat, a.center.lon) : 1000;
      const dB = b.center ? approxDistMeters(lat, lng, b.center.lat, b.center.lon) : 1000;
      const hasMaxA = parseOsmMaxspeed(a.tags) !== null ? 0 : 1;
      const hasMaxB = parseOsmMaxspeed(b.tags) !== null ? 0 : 1;
      const rankA = HIGHWAY_RANK[a.tags.highway] ?? 99;
      const rankB = HIGHWAY_RANK[b.tags.highway] ?? 99;
      // Favor close segments, with explicit maxspeed and higher road class as tie-breakers
      if (Math.abs(dA - dB) > 22) return dA - dB;
      if (hasMaxA !== hasMaxB) return hasMaxA - hasMaxB;
      if (rankA !== rankB) return rankA - rankB;
      return dA - dB;
    });

    const best = ways[0];
    const tags = best.tags;
    const postedLimit = parseOsmMaxspeed(tags);
    const speedLimitKmh = postedLimit ?? inferIsraelLimit(tags);
    const roadRef = typeof tags.ref === 'string' ? tags.ref : null;
    const roadNameHe = typeof tags['name:he'] === 'string' ? tags['name:he'] : typeof tags.name === 'string' ? tags.name : null;
    const roadName =
      tags['name:en'] ||
      roadNameHe ||
      (roadRef ? `Route ${roadRef}` : String(tags.highway || 'Road').replace(/_/g, ' '));

    const payload = {
      found: true,
      roadName,
      roadNameHe: roadNameHe && roadNameHe !== roadName ? roadNameHe : null,
      roadRef,
      highwayClass: String(tags.highway || 'road'),
      speedLimitKmh,
      isPostedMaxspeed: postedLimit !== null,
      source: 'OpenStreetMap',
      fetchedAt: Date.now(),
    };
    setCache(roadCache, cacheKey, payload);
    return res.status(200).json({ ...payload, cached: false });
  } catch {
    if (cached.stale) {
      return res.status(200).json({ ...cached.stale, cached: true, degraded: true });
    }
    return res.status(200).json({
      found: false,
      degraded: true,
      error: 'Road speed feed temporarily busy',
      source: 'OpenStreetMap',
    });
  }
});

app.post('/api/places/autocomplete', (req, res) => {
  const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
  if (input.length < 2 || input.length > 200) {
    return res.status(400).json({ error: 'input (2-200 chars) is required.' });
  }
  const sessionToken =
    typeof req.body?.sessionToken === 'string' && req.body.sessionToken.length <= 128
      ? req.body.sessionToken
      : undefined;
  const center = toLatLng(req.body?.center);
  return forwardMaps(res, {
    url: 'https://places.googleapis.com/v1/places:autocomplete',
    fieldMask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
    body: {
      input,
      ...(sessionToken ? { sessionToken } : {}),
      ...(center ? { locationBias: { circle: { center, radius: 50000 } } } : {}),
    },
  });
});

app.get('/api/places/:placeId', (req, res) => {
  const placeId = String(req.params.placeId || '').replace(/^places\//, '');
  if (!PLACE_ID_RE.test(placeId)) {
    return res.status(400).json({ error: 'Invalid placeId.' });
  }
  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  if (typeof req.query.sessionToken === 'string' && req.query.sessionToken.length <= 128) {
    u.searchParams.set('sessionToken', req.query.sessionToken);
  }
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'id,displayName,formattedAddress,location,viewport',
  });
});

app.post('/api/places/search', (req, res) => {
  const textQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!textQuery || textQuery.length > 200) {
    return res.status(400).json({ error: 'query (1-200 chars) is required.' });
  }
  const radius = Math.min(Math.max(Number(req.body?.radiusMeters) || 5000, 1), 50000);
  const center = toLatLng(req.body?.center);
  return forwardMaps(res, {
    url: 'https://places.googleapis.com/v1/places:searchText',
    fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location',
    body: {
      textQuery,
      pageSize: 10,
      ...(center ? { locationBias: { circle: { center, radius } } } : {}),
    },
  });
});

app.post('/api/routes', (req, res) => {
  const origin = toWaypoint(req.body?.origin);
  const destination = toWaypoint(req.body?.destination);
  if (!origin || !destination) {
    return res.status(400).json({ error: 'Valid origin and destination are required.' });
  }
  return forwardMaps(res, {
    url: 'https://routes.googleapis.com/directions/v2:computeRoutes',
    fieldMask: [
      'routes.distanceMeters',
      'routes.duration',
      'routes.staticDuration',
      'routes.polyline.encodedPolyline',
      'routes.viewport',
      'routes.travelAdvisory.speedReadingIntervals',
      'routes.legs.steps.navigationInstruction',
      'routes.legs.steps.distanceMeters',
      'routes.legs.steps.staticDuration',
      'routes.legs.steps.startLocation',
      'routes.legs.steps.endLocation',
    ].join(','),
    body: {
      origin,
      destination,
      travelMode: 'DRIVE',
      routingPreference: 'TRAFFIC_AWARE_OPTIMAL',
      extraComputations: ['TRAFFIC_ON_POLYLINE'],
      computeAlternativeRoutes: false,
      languageCode: 'en-US',
      units: 'METRIC',
    },
  });
});

app.get('/api/geocode', (req, res) => {
  const address = typeof req.query?.address === 'string' ? req.query.address.trim() : '';
  if (!address || address.length > 300) {
    return res.status(400).json({ error: 'address (1-300 chars) is required.' });
  }
  const u = new URL('https://geocode.googleapis.com/v4/geocode/address');
  u.searchParams.set('address.addressLines', address);
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'results.placeId,results.formattedAddress,results.location,results.viewport',
  });
});

app.get('/api/reverse-geocode', (req, res) => {
  const lat = Number(req.query?.lat);
  const lng = Number(req.query?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required.' });
  }
  const u = new URL(`https://geocode.googleapis.com/v4/geocode/location/${lat},${lng}`);
  return forwardMaps(res, {
    url: u.toString(),
    fieldMask: 'results.placeId,results.formattedAddress,results.location',
  });
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(distDir, 'index.html'), (err) => {
    if (err) next();
  });
});

const portArg = process.argv.find((a) => a.startsWith('--port='))?.split('=')[1];
const port = Number(process.env.PORT || portArg) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => console.log(`Slowy listening on http://localhost:${port}`));
