# GoldenHour — Emergency Ambulance Dispatch & Hospital Readiness Prototype

> **SIMULATION DISCLAIMER:** GoldenHour is a technical simulation prototype and is **not** a real emergency medical dispatch service. Do not use this application for real medical emergencies—always call your local emergency number (e.g., 911, 112, 999).

GoldenHour demonstrates an end-to-end real-time emergency dispatch platform connecting **Requesters** (authenticated or Guest SOS), **Ambulance Drivers**, **Hospital Readiness Coordinators**, and **Dispatch Admins** using Node.js, Express, MongoDB (`2dsphere` geospatial queries + atomic concurrency locks), Socket.IO, React, Leaflet/OpenStreetMap, and Recharts.

---

## Features

- **Role-Based Auth & Security**: `bcrypt` password hashing, JWT in `httpOnly` `SameSite=Lax` cookies, public registration locked to `requester` role, Helmet security headers, Zod v4 input validation, rate limiting on auth, SOS, and Guest SOS endpoints, centralized error handling, and demo quick-fill logins disabled in production.
- **Zero-Config Dev Mode**: When `MONGODB_URI` is empty, the server automatically starts a single-node `MongoMemoryReplSet` and seeds Visakhapatnam (Vizag) demo hospitals, ambulances, users, and historical incidents—printing the generated demo password locally.
- **Atomic Nearest-Ambulance Dispatch & Retry Queue**: `$geoNear` (`2dsphere`) search combined with atomic `findOneAndUpdate` locking prevents two concurrent SOS calls from claiming the same ambulance. Enforces one active incident per requester/guest via partial unique indexes. `NO_AMBULANCE` incidents enter a restart-safe priority retry queue (`CRITICAL` first, then oldest) up to `MAX_DISPATCH_RETRIES` when units become `AVAILABLE`.
- **Durable 20s Offer Expiry**: `offerExpiresAt` is persisted in MongoDB; an expiry sweeper runs on startup and every second to reassign expired offers or mark `NO_AMBULANCE` across server restarts.
- **Strict State Machine**: `REQUESTED -> OFFERED -> ASSIGNED -> ARRIVED -> TRANSPORTING -> HANDED_OVER` (plus `CANCELLED` and `NO_AMBULANCE`, where queued `NO_AMBULANCE` retries transition `NO_AMBULANCE -> REQUESTED -> OFFERED` or `CANCELLED`), rejecting invalid transitions with `409`.
- **Hospital Pre-Alert & Explainable Ranking**: On ambulance assignment, automatically pre-alerts the best-ranked suitable hospital with a persisted DB expiry (`hospitalOfferExpiresAt`), automatically advancing on decline or timeout, handling `NO_HOSPITAL`, supporting driver override (releasing prior reserved beds), and releasing reserved beds on cancellation. Hospital rankings return a transparent `scoreBreakdown` (distance, beds, ICU, specialty, readiness).
- **Server-Side OSRM Road Routing with Fallback**: Configurable `OSRM_URL` with request timeout, coordinate-rounded TTL cache, and usage-policy throttling; automatically falls back to labelled distance-based Haversine estimates on throttle, timeout, or error.
- **Restricted Patient Pre-Arrival Details**: Optional `ageGroup`, `consciousness`, and `breathing` fields visible strictly to the requester/guest, assigned driver (never offered-but-unassigned drivers), requested/assigned hospital, and admin.
- **Guest SOS**: No-registration SOS using browser geolocation with interactive map fallback, short-lived single-incident `httpOnly` token (`2h`), duplicate protection, and strict IP rate limiting.
- **Admin Guided Demo Mode**: Admin-only, disabled when `NODE_ENV=production`; one click runs a complete tagged (`isDemo: true`) scenario (SOS &rarr; ignored offer &rarr; reassignment &rarr; hospital acceptance &rarr; handover) without touching live fleet data.
- **Accessible Light/Dark UI**: Light-first theme with top-right dark mode toggle, prominent SOS trigger, mobile-first driver console with Web Audio alert chime + mute toggle and SVG countdown ring, icon + text + color severity badges, and keyboard focus styling.

---

## Setup & Running Locally

### Prerequisites
- Node.js LTS (tested on v22.19.0) & npm 10+
- Optional: external MongoDB replica set URI (if omitted, `mongodb-memory-server` runs automatically)

### Installation
```bash
npm install
cp .env.example .env   # optional; defaults work out of the box
```

### Environment Variables (`.env.example`)
| Variable | Default | Description |
|---|---|---|
| `PORT` | `4000` | Express / Socket.IO server port |
| `CLIENT_URL` | `http://localhost:5173` | Allowed CORS origin for client |
| `MONGODB_URI` | *(empty)* | MongoDB URI; leave empty for in-memory replica set |
| `JWT_SECRET` | *(ephemeral dev secret)* | Signing secret for JWT cookies (required in production) |
| `COOKIE_SECURE` | `false` | Set `true` behind HTTPS |
| `DEMO_PASSWORD` | *(random local password)* | Optional fixed password for seeded demo accounts |
| `OFFER_TIMEOUT_MS` | `20000` | Ambulance offer expiration window (ms) |
| `HOSPITAL_OFFER_TIMEOUT_MS` | `20000` | Hospital pre-alert expiration window (ms) |
| `MAX_DISPATCH_RETRIES` | `3` | Maximum retry attempts for queued `NO_AMBULANCE` incidents |
| `OSRM_URL` | `https://router.project-osrm.org` | OSRM routing server base URL (empty disables external routing) |
| `OSRM_TIMEOUT_MS` | `2500` | Timeout per OSRM HTTP request (ms) |
| `OSRM_MIN_INTERVAL_MS` | `1100` | Minimum interval between OSRM requests for throttling |
| `OSRM_CACHE_TTL_MS` | `30000` | Route cache TTL (ms) |
| `VITE_API_URL` | `http://localhost:4000` | Optional API base URL for Vite client |

### Commands
```bash
# Start server (with in-memory MongoDB + auto-seed) and Vite client concurrently
npm run dev

# Run all server and client unit/integration tests
npm test

# Run full multi-role headless Chrome E2E test
npm run test:e2e

# Build client production bundle
npm run build

# Run standalone seed script
npm run seed
```

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite Client (localhost:5173)"]
    Landing["Landing Page + Guest SOS"]
    ReqUI["Requester SOS UI"]
    DrvUI["Driver Console + GPS Sim"]
    HospUI["Hospital Readiness UI"]
    AdmUI["Admin Analytics + Demo Mode"]
  end

  subgraph Server["Node + Express + Socket.IO Server (localhost:4000)"]
    AuthMW["Cookie JWT / Guest Scope + Role Middleware"]
    RestAPI["REST API (/api/*)"]
    DispSvc["Atomic Dispatch, 20s Sweeper & Retry Queue"]
    HospSvc["Hospital Pre-Alert, Explainable Rank & Bed Lock"]
    OsrmSvc["OSRM Router (Cache + Throttle + Fallback)"]
    SockIO["Authenticated Socket.IO Rooms"]
  end

  subgraph DB["MongoDB (2dsphere + Partial Unique Indexes)"]
    Users[(users)]
    Ambs[(ambulances)]
    Hosps[(hospitals)]
    Incs[(incidents)]
    Events[(incidentEvents)]
  end

  Client <-->|"HTTP Cookies + REST"| AuthMW
  AuthMW --> RestAPI
  Client <-->|"WebSocket (Cookie Auth)"| SockIO
  RestAPI --> DispSvc
  RestAPI --> HospSvc
  DispSvc --> OsrmSvc
  DispSvc --> DB
  HospSvc --> DB
  DispSvc --> SockIO
  HospSvc --> SockIO
```

---

## API Reference

### REST Endpoints
| Method | Endpoint | Auth / Role | Description |
|---|---|---|---|
| `GET` | `/api/health` | Public | Health check, `demoModeEnabled`, & simulation notice |
| `POST` | `/api/auth/register` | Public | Register citizen (`requester` role forced) |
| `POST` | `/api/auth/login` | Public | Authenticate & set `httpOnly` cookie |
| `POST` | `/api/auth/logout` | Public | Clear auth cookie |
| `GET` | `/api/auth/me` | Authenticated | Return current user profile |
| `POST` | `/api/guest/sos` | Public (rate-limited) | Create Guest SOS with scoped `gh_guest_token` cookie |
| `GET` | `/api/guest/sos/active` | Guest token | Fetch caller's single active Guest SOS |
| `POST` | `/api/incidents` | `requester` | Create SOS & offer nearest available ambulance |
| `GET` | `/api/incidents/active` | Authenticated | Fetch active incident(s) for current role |
| `GET` | `/api/incidents/:id` | Authorized / Guest scope | Fetch sanitized incident, route/ETA & event timeline |
| `POST` | `/api/incidents/:id/accept` | `driver` | Accept offer & auto pre-alert best hospital |
| `POST` | `/api/incidents/:id/decline` | `driver` | Decline offer & reassign to next ambulance |
| `PATCH` | `/api/incidents/:id/status` | `driver`/`requester`/`admin`/`guest` | Transition status (`ARRIVED`, `TRANSPORTING`, `HANDED_OVER`, `CANCELLED`) |
| `POST` | `/api/incidents/:id/hospital-request` | `driver`/`admin` | Request or override hospital (releases prior bed if accepted) |
| `POST` | `/api/incidents/:id/hospital-respond` | `hospital` | Accept (atomic bed lock) or decline & auto-try next hospital |
| `GET` | `/api/ambulances/me` | `driver` | Get driver's assigned ambulance |
| `PATCH` | `/api/ambulances/location` | `driver` | Update GPS coordinates & broadcast route/ETA |
| `PATCH` | `/api/ambulances/status` | `driver` | Toggle `AVAILABLE` / `OFFLINE` (triggers retry queue if `AVAILABLE`) |
| `GET` | `/api/hospitals` | Authenticated | List non-demo hospitals |
| `GET` | `/api/hospitals/ranked` | Authenticated | Rank hospitals with explainable `scoreBreakdown` |
| `GET` | `/api/hospitals/me` | `hospital` | Get coordinator's hospital & inbound requests |
| `PATCH` | `/api/hospitals/:id/capacity` | `hospital`/`admin` | Update free/total beds, ICU beds & accepting status |
| `GET` | `/api/admin/analytics` | `admin` | Aggregation metrics: status counts, response times, hotspots |
| `GET` | `/api/admin/incidents` | `admin` | Paginated & filterable list of all incidents |
| `GET` | `/api/admin/fleet` | `admin` | List all non-demo ambulances & hospitals |
| `POST` | `/api/admin/demo/run` | `admin` (non-prod) | Execute tagged (`isDemo: true`) guided demo scenario |

### Socket.IO Events
- Client &rarr; Server: `incident:join`, `incident:leave`, `sync:active`, `driver:location`
- Server &rarr; Client: `incident:sync`, `incident:updated`, `incident:location`, `driver:offer`, `hospital:request`, `admin:update`

---

## Limitations

- **Simulation Only**: No real telephony, SMS, CAD integration, or emergency services dispatch.
- **Routing & Tiles**: Public OSRM and OpenStreetMap raster tiles require internet access and are throttled/cached per OSRM usage policy; offline or throttled calls fall back to straight-line Haversine estimates.
- **Single-Node Sweeper**: Expiry and retry sweepers run in-process; multi-instance deployments should coordinate sweepers with a distributed lock (atomic MongoDB updates already prevent duplicate mutations).
- **In-Memory Dev Database**: When `MONGODB_URI` is empty, data lives in `MongoMemoryReplSet` and resets on process restart.
