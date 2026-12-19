# GoldenHour — Emergency Ambulance Dispatch & Hospital Readiness Prototype

> **SIMULATION DISCLAIMER:** GoldenHour is a technical simulation prototype and is **not** a real emergency medical dispatch service. Do not use this application for real medical emergencies—always call your local emergency number (e.g., 911, 112, 999).

GoldenHour is an end-to-end emergency ambulance dispatch and hospital readiness prototype built with an npm workspaces monorepo (`client/` and `server/`). It coordinates **Citizen Requesters** (authenticated or Guest SOS), **Ambulance Drivers**, **Hospital Readiness Coordinators**, and **Dispatch Admins** in real time using geospatial nearest-unit matching, atomic concurrency locking, durable database timeouts, live WebSocket tracking, and hospital bed capacity protection.

---

## Features and Functionality

- **Public Landing Page & Accessible Light/Dark Theme**: Light-first UI (`#f9fafb` / `#ffffff`) with a top-right light/dark toggle, Visakhapatnam (Vizag) live dispatch topology preview, prominent Guest SOS trigger, SVG countdown rings, Web Audio driver offer chime with mute toggle, icon + text + color `SeverityBadge`, and keyboard focus rings.
- **Role-Based Auth & Security**: `bcryptjs` password hashing, JWT tokens in `httpOnly` `SameSite=Lax` cookies (`gh_token`), public registration locked to `requester`, `helmet` security headers, credentialed `cors`, Zod v4 input validation, IP rate limiting on auth/SOS/Guest SOS routes, centralized error handling, and demo quick-fill logins disabled in production.
- **Zero-Config Dev Mode**: When `MONGODB_URI` is empty, the server automatically starts a single-node `MongoMemoryReplSet` and seeds Visakhapatnam demo hospitals, ambulances, users, and historical incidents—printing the generated demo password locally.
- **Atomic Nearest-Ambulance Dispatch & Priority Retry Queue**:
  - `$geoNear` (`2dsphere`) geospatial lookup + atomic `findOneAndUpdate` locking guarantees one ambulance can never be offered or assigned to two concurrent SOS requests.
  - Partial unique MongoDB indexes enforce one active incident per requester or guest key.
  - `NO_AMBULANCE` incidents automatically enter a restart-safe priority retry queue (`CRITICAL` first, then `HIGH`, then `MODERATE`, oldest first within priority, bounded by `MAX_DISPATCH_RETRIES`).
- **Durable 20-Second Offer & Pre-Alert Timers**: Both `offerExpiresAt` (ambulance offer) and `hospitalOfferExpiresAt` (hospital pre-alert) are persisted in MongoDB; an in-process sweeper runs on startup and every `1000ms` so timeouts survive server restarts.
- **Strict Dispatch State Machine**: `REQUESTED -> OFFERED -> ASSIGNED -> ARRIVED -> TRANSPORTING -> HANDED_OVER` (plus `CANCELLED` and `NO_AMBULANCE`, where queued `NO_AMBULANCE` retries transition `NO_AMBULANCE -> REQUESTED -> OFFERED` or `CANCELLED`). Invalid transitions return `409 Conflict`.
- **Explainable Hospital Ranking, Auto Pre-Alert & Bed Locking**:
  - On ambulance assignment, GoldenHour automatically pre-alerts the top-ranked suitable hospital, cascades to the next facility on decline or timeout, transitions to `NO_HOSPITAL` if none accept, supports driver override (releasing prior beds), and releases reserved beds on cancellation.
  - Atomic `$inc` updates guarded by `$gt: 0` prevent bed overbooking races; `GET /api/hospitals/ranked` exposes transparent `scoreBreakdown` and `scoreReasons` (distance, regular beds, ICU beds, specialty match, readiness).
- **Server-Side OSRM Road Routing with Distance Fallback**: Queries configurable `OSRM_URL` with an `AbortController` timeout (`2500ms`), coordinate-rounded TTL cache (`500` max entries, `30s` TTL), and minimum request interval throttling (`1100ms`), falling back seamlessly to labelled Haversine distance estimates.
- **Restricted Patient Pre-Arrival Details**: Optional `ageGroup`, `consciousness`, and `breathing` fields are exposed only to the requester/guest, assigned driver (never offered-but-unassigned drivers), requested/assigned hospital, and admin.
- **Guest SOS**: No-registration SOS flow using browser geolocation with interactive Leaflet map fallback, short-lived single-incident `httpOnly` cookie (`gh_guest_token`, `2h`), duplicate protection, and strict IP rate limiting (`5` requests / 10 min in non-test environments).
- **Admin Command Analytics & Guided Demo Mode**: MongoDB `$facet` aggregations (`statusCounts`, `emergencyTypeCounts`, stage response times, `0.01°` coordinate-binned hotspot map) plus an admin-only, non-production "Run Guided Demo" flow (`isDemo: true`) isolated from live fleet data.

---

## Technologies Used

- **Monorepo & Tooling**: Node.js LTS, npm workspaces (`client`, `server`), ES Modules (`"type": "module"`), `concurrently`, Vitest `^5.1.2`, Supertest `^7.0.0`, React Testing Library `^16.2.0`, `jsdom`, `playwright-core` `^1.66.0` (headless Chrome E2E).
- **Frontend (`client/`)**: React `^18.3.1`, Vite, React Router `^7.18.8`, Tailwind CSS `^3.4.17`, `lucide-react`, Leaflet `^1.9.4` + `react-leaflet` `^4.2.1` (OpenStreetMap), Recharts `^2.15.1`, `socket.io-client` `^4.8.1`.
- **Backend (`server/`)**: Express `^4.21.2`, Mongoose `^9.13.6`, `mongodb-memory-server` `^12.0.0`, Socket.IO `^4.8.1`, Zod `^4.6.7`, `jsonwebtoken`, `bcryptjs`, `cookie-parser`, `helmet`, `cors`, `express-rate-limit`.

---

## Application Architecture

```mermaid
flowchart LR
  subgraph Client["React + Vite Client (localhost:5173)"]
    Landing["Landing Page & Light/Dark Toggle"]
    Guest["Guest SOS (/guest-sos)"]
    ReqUI["Requester SOS UI (/requester)"]
    DrvUI["Driver Console + GPS Sim (/driver)"]
    HospUI["Hospital Readiness UI (/hospital)"]
    AdmUI["Admin Analytics + Demo Mode (/admin)"]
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
    Users[("users")]
    Ambs[("ambulances")]
    Hosps[("hospitals")]
    Incs[("incidents")]
    Events[("incidentEvents")]
  end

  Client <-->|"HTTP Cookies + REST"| AuthMW
  AuthMW --> RestAPI
  Client <-->|"WebSocket (Cookie Auth)"| SockIO
  RestAPI --> DispSvc
  RestAPI --> HospSvc
  DispSvc --> OsrmSvc
  DispSvc --> HospSvc
  DispSvc --> DB
  HospSvc --> DB
  DispSvc --> SockIO
  HospSvc --> SockIO
```

### Core Lifecycle State Machine

`REQUESTED -> OFFERED -> ASSIGNED -> ARRIVED -> TRANSPORTING -> HANDED_OVER` (with `CANCELLED` from active/queued states and `NO_AMBULANCE` when no unit accepts or is free, retrying back through `REQUESTED -> OFFERED`).

---

## Setup and Installation Instructions

### Prerequisites
- **Node.js LTS** (tested on v22.19.0) and **npm 10+**
- Optional: External MongoDB replica set URI (if omitted, `mongodb-memory-server` launches automatically)
- Optional: Google Chrome / Microsoft Edge installed locally for headless E2E tests (`npm run test:e2e`)

### Installation
```bash
git clone https://github.com/pnischal01/goldenhour.git
cd goldenhour
npm install
cp .env.example .env   # optional; defaults run out of the box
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

---

## Instructions to Run the Application

```bash
# 1. Start backend (with in-memory MongoDB + auto-seed) and Vite frontend concurrently
npm run dev

# 2. Run all server (40) and client (3) unit/integration tests
npm test

# 3. Run the full multi-role headless Chrome E2E simulation test
npm run test:e2e

# 4. Build the client production bundle
npm run build

# 5. Seed standalone database (when pointing to external MONGODB_URI)
npm run seed
```

Once `npm run dev` starts, open **http://localhost:5173/**. In dev mode, the server prints the generated demo account password (or uses `DEMO_PASSWORD` from `.env`) for the seeded accounts:
- **Admin**: `admin@goldenhour.demo`
- **Requesters**: `requester@goldenhour.demo`, `requester2@goldenhour.demo`
- **Drivers**: `driver1@goldenhour.demo` – `driver4@goldenhour.demo`
- **Hospitals**: `hospital1@goldenhour.demo` – `hospital4@goldenhour.demo`

---

## Screenshots & Short Demonstration

### Screenshots
1. **Landing Page (Light Theme & Live Vizag Topology Preview)**
   ![GoldenHour Landing Page](./docs/screenshots/landing-page.png)

2. **Citizen SOS Console (Offered State, 20s Reassignment Ring & Dispatch Timeline)**
   ![Citizen SOS Console](./docs/screenshots/requester-sos.png)

3. **Driver Console (Active Dispatch, Route ETA & Explainable Hospital Ranking)**
   ![Driver Console](./docs/screenshots/driver-console.png)

4. **Hospital Readiness Console (Bed Capacity Controls & Inbound Pre-Alert Countdown)**
   ![Hospital Readiness Console](./docs/screenshots/hospital-readiness.png)

5. **Admin Command & Analytics Dashboard (Aggregated Charts, Incident Table & Hotspot Map)**
   ![Admin Analytics Dashboard](./docs/screenshots/admin-dashboard.png)

### Short End-to-End Walkthrough
1. Start the app with `npm run dev` and open `http://localhost:5173/` (or try **Emergency Guest SOS** without signing in).
2. Log in as **Requester** (`requester@goldenhour.demo`) and submit a `CRITICAL` `CARDIAC` SOS request.
3. Open a second browser/incognito window as the offered **Driver** (`driver1@goldenhour.demo`) and click **Accept** within the 20s window (or let it expire to observe automatic reassignment). Accepting triggers an automatic hospital pre-alert.
4. Open another session as **Hospital Coordinator** (`hospital1@goldenhour.demo`) to **Accept & Reserve Bed** on the inbound request (watching `Free ICU Beds` decrement atomically from `5` to `4`).
5. In the **Driver** window, run the GPS simulator, click **Mark Arrived at Scene**, **Start Transport to Hospital**, and **Complete Hospital Handover**.
6. Log in as **Admin** (`admin@goldenhour.demo`) to inspect the aggregated response times, status counts, hotspot map, event audit timeline, or click **Run Guided Demo** to replay an automated simulation scenario.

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
- **Client -> Server**: `incident:join`, `incident:leave`, `sync:active`, `driver:location`
- **Server -> Client**: `incident:sync`, `incident:updated`, `incident:location`, `driver:offer`, `hospital:request`, `admin:update`

---

## AI Development Experience (Antigravity & Code0)

- **Antigravity Usage**: See [AI_USAGE.md](./AI_USAGE.md) for the full breakdown of how **Antigravity** (Google DeepMind) scaffolded the monorepo, implemented atomic dispatch/hospital locking, OSRM routing, Socket.IO tracking, Guest SOS, Admin analytics, UI polish, Vitest/Supertest/Playwright E2E tests, and documentation.
- **Code0 Usage & Review** *(Author-reported review scope)*:
  - **How Code0 was used**: Used Code0 to review concurrency safety, authorization/field-visibility boundaries, rate limiting, and routing fallback logic across core backend services and routes.
  - **5 Specific Tasks Using Code0**:
    1. Reviewed atomic ambulance locking and timeout recovery in `server/src/services/dispatchService.js`.
    2. Audited hospital pre-alert cascades and atomic bed reservations in `server/src/services/hospitalService.js`.
    3. Checked role and field visibility controls (`sanitizeIncidentForUser`) in `server/src/utils/authorization.js`.
    4. Reviewed Guest SOS token scoping and IP rate limits in `server/src/routes/guest.js`.
    5. Reviewed OSRM caching, throttling, and distance-based fallback behavior in `server/src/services/routingService.js`.

---

## Verification & Limitations

- **Test & Build Status**: See [TEST_REPORT.md](./TEST_REPORT.md) (`40` server Vitest tests across `10` files, `3` client Vitest tests, Vite production build, full headless Chrome E2E flow, and `0` `npm audit` vulnerabilities).
- **Simulation Only**: No real telephony, SMS, CAD integration, or emergency services dispatch.
- **Routing & Map Tiles**: Public OSRM and OpenStreetMap raster tiles require internet access and obey usage-policy throttling/caching; offline or throttled calls fall back to straight-line Haversine estimates.
- **Single-Node Sweeper**: Expiry and retry sweepers run in-process; multi-instance deployments should coordinate sweepers with a distributed lock (atomic MongoDB updates already prevent duplicate mutations).
- **In-Memory Dev Database**: When `MONGODB_URI` is empty, data lives in `MongoMemoryReplSet` and resets on restart.
