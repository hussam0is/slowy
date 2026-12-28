# Slowy

A Waze-style AI driving companion built for Israel and beyond, featuring an expressive AI co-pilot figure bot (**Slowy**) that shifts between **yellow**, **green**, and **red** based on live driving behavior, real-time **average-speed camera corridor tracking**, **live traffic**, **real Israel speed cameras**, and **dynamic street speed limits**.

## Features

- **Expressive Slowy AI Bot**: Smoothly transitions between Yellow (standby / caution / approaching camera), Green (smooth legal pace), and Red (speeding, harsh braking/acceleration, or average-speed camera fine risk). Tap Slowy for quick co-pilot Q&A and optional Web Speech voice coaching.
- **Average-Speed Camera Corridor HUD**: Tracks live section average speed, projected exit average, remaining distance, minimum legal exit time, and the exact recommended cruise speed (`≤ km/h` or `mph`) to exit fine-free.
- **Live Traffic**:
  - Real-time Google Maps `TrafficLayer` overlay (toggleable).
  - Routes API `TRAFFIC_AWARE_OPTIMAL` + `TRAFFIC_ON_POLYLINE` rendering route segments in blue (`NORMAL`), amber (`SLOW`), and crimson (`TRAFFIC_JAM`) with live traffic delay badge and manual refresh.
- **Israel Speed Cameras & Street Speed Limits**:
  - Server-side `/api/israel/cameras` pulls real fixed, A3 red-light & speed, and average-speed camera locations via OpenStreetMap Overpass API (with multi-mirror failover and 15-minute cell caching).
  - Server-side `/api/israel/road-limit` resolves street names (English & Hebrew) and posted `maxspeed` limits (with Israel statutory road-class fallback when untagged).
  - 500m upcoming camera proximity banner + one-tap **"Add Avg-Speed Corridor From Here"**.
  - Quick Israel route chips (`Tel Aviv → Jerusalem`, `Tel Aviv → Haifa`, `Herzliya → Ben Gurion`).
- **Dual Driving Modes**: Live GPS (`navigator.geolocation.watchPosition`, explicit revocable consent) and Test Drive Route Simulator with throttle slider, `Cruise Safe` / `Limit` / `Over +25` / `Hard Brake` presets, and training avg-speed corridor overlay.
- **Community Alerts & Trip History**: Report average-speed corridors, fixed cameras, police checkpoints, or road hazards, confirm peer alerts, and save private trip logs with 0–100 safety scores (Google Sign-In + Firestore with hardened security rules).
- **Modern Cockpit UI**: Obsidian glassmorphism layout, floating right-edge map layer rail (`Traffic`, `IL Cams`, `Dark / Sat / Day`, `Voice`, `Recenter`), and responsive mobile ergonomics.

## Zero-Cost Architecture

- **Frontend**: React 19 + Vite + TypeScript + `@vis.gl/react-google-maps`
- **Backend**: Express 5 (`server.js`) proxying Places API (New), Routes API, Geocoding API, and OpenStreetMap Overpass endpoints (no `Dockerfile` required on Cloud Run)
- **Persistence & Auth**: Firebase Auth (Google Sign-In) + Firestore Enterprise (`--free-tier-limited`)
- **Hosting**: Google Cloud Run Starter Tier (`--max=1 --no-cpu-boost`)

## Local Development

1. Copy `.env.example` to `.env` and fill in your Google Maps Platform Client and Server API keys (keep `.env` untracked).
2. Copy `firebase-applet-config.example.json` to `firebase-applet-config.json` and fill in your Firebase Web App config (keep `firebase-applet-config.json` untracked).
3. Install dependencies and run:

```bash
npm install
npm run server   # Express proxy on http://localhost:3001
npm run dev      # Vite dev server with /api proxy
```

4. Production build & start:

```bash
npm run typecheck
npm run build
npm start        # Serves dist/ and /api on $PORT (default 8080)
```

## Attributions

- Maps, autocomplete, routes, and live traffic powered by [Google Maps Platform](https://cloud.google.com/maps-platform/terms).
- Real-world street speed limits and camera locations include data from [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
- Live traffic uses Google Maps Platform (`TrafficLayer` and Routes API `TRAFFIC_ON_POLYLINE`); Waze does not offer a public zero-cost API.
